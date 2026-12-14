import express from "express";
import { nanoid } from "nanoid";
import type { Db } from "./db.js";
import { buildIcs } from "./lib/ics.js";
import { overlapsWorkHours } from "./lib/blocked.js";

const STEP = 15 * 60_000;
const MIN_LEN = 30 * 60_000;
const MAX_LEN = 12 * 3600_000;
const MAX_SLOTS_PER_AUTHOR = 100;

type Role = "admin" | "guest";
const bad = (res: express.Response, msg: string, code = 400) => { res.status(code).json({ error: msg }); };

export function createApp(db: Db, opts: { adminKey?: string } = {}) {
  const app = express();
  app.use(express.json({ limit: "20kb" }));

  const getEvent = (id: string) => db.prepare("SELECT * FROM events WHERE id=?").get(id) as any;
  const guestOf = (eventId: string) => db.prepare("SELECT * FROM guests WHERE event_id=?").get(eventId) as any;
  const slotOf = (eventId: string, sid: number) =>
    db.prepare("SELECT * FROM slots WHERE id=? AND event_id=?").get(sid, eventId) as any;
  const roleOf = (req: express.Request, ev: any): Role | null => {
    if (req.get("x-organizer-token") === ev.organizer_token) return "admin";
    const pid = req.get("x-participant-id");
    const g = guestOf(ev.id);
    return pid && g && g.id === pid ? "guest" : null;
  };
  /** Loads the event and the caller's role, or sends the error response. */
  const ctx = (req: express.Request, res: express.Response, needRole: boolean) => {
    const ev = getEvent(req.params.id);
    if (!ev) { bad(res, "Không tìm thấy buổi hẹn", 404); return null; }
    const role = roleOf(req, ev);
    if (needRole && !role) { bad(res, "Bạn chưa tham gia buổi hẹn này", 403); return null; }
    return { ev, role: role! };
  };

  app.post("/api/events", (req, res) => {
    const b = req.body ?? {};
    // On a public server only the owner (who knows ADMIN_KEY) may create events, so strangers can't replace the invitation.
    if (opts.adminKey && b.adminKey !== opts.adminKey) return bad(res, "Sai mã quản trị", 403);
    const title = String(b.title ?? "").trim().slice(0, 100);
    const organizerName = String(b.organizerName ?? "").trim().slice(0, 40);
    if (!title) return bad(res, "Thiếu tên buổi hẹn");
    if (!organizerName) return bad(res, "Thiếu tên của bạn");
    const id = nanoid(10), organizerToken = nanoid(24);
    db.prepare("INSERT INTO events(id,title,location,organizer_name,organizer_token,created_at) VALUES(?,?,?,?,?,?)")
      .run(id, title, String(b.location ?? "").trim().slice(0, 200) || null, organizerName, organizerToken, Date.now());
    res.status(201).json({ id, organizerToken });
  });

  // The invitation link is just "/", which shows the most recently created event.
  app.get("/api/current", (_req, res) => {
    const e = db.prepare("SELECT id FROM events ORDER BY created_at DESC, rowid DESC LIMIT 1").get() as any;
    res.json({ id: e?.id ?? null });
  });

  app.get("/api/events/:id", (req, res) => {
    const c = ctx(req, res, false); if (!c) return;
    const { ev } = c;
    const g = guestOf(ev.id);
    const slots = (db.prepare("SELECT id,start_ms,end_ms,author,accepted,declined FROM slots WHERE event_id=? ORDER BY start_ms").all(ev.id) as any[])
      .map((s) => ({ id: s.id, start: s.start_ms, end: s.end_ms, by: s.author, accepted: !!s.accepted, declined: !!s.declined }));
    res.json({
      id: ev.id, title: ev.title, location: ev.location, organizerName: ev.organizer_name,
      guestName: g?.name ?? null, finalizedSlotId: ev.finalized_slot_id, slots,
    });
  });

  app.post("/api/events/:id/join", (req, res) => {
    const c = ctx(req, res, false); if (!c) return;
    if (req.get("x-organizer-token") === c.ev.organizer_token) return bad(res, "Bạn là người tạo buổi hẹn này");
    const name = String(req.body?.name ?? "").trim().slice(0, 40);
    if (!name) return bad(res, "Thiếu tên");
    if (guestOf(c.ev.id)) return bad(res, "Buổi hẹn đã có người tham gia", 409);
    const id = nanoid(12);
    db.prepare("INSERT INTO guests(id,event_id,name,created_at) VALUES(?,?,?,?)").run(id, c.ev.id, name, Date.now());
    res.status(201).json({ participantId: id });
  });

  /** Shared by create and resize. Sends the error response and returns false when the range is not allowed. */
  const checkRange = (res: express.Response, eventId: string, role: Role, start: unknown, end: unknown, selfId = -1): start is number => {
    if (!Number.isInteger(start) || !Number.isInteger(end) || (start as number) % STEP || (end as number) % STEP) { bad(res, "Khung giờ không hợp lệ"); return false; }
    const s = start as number, e = end as number;
    if (e - s < MIN_LEN || e - s > MAX_LEN) { bad(res, "Khung giờ phải dài từ 30 phút đến 12 giờ"); return false; }
    if (overlapsWorkHours(s, e)) { bad(res, "Giờ làm việc (T2–T6, 9:00–18:00) đã bị khoá"); return false; }
    const clash = db.prepare("SELECT 1 FROM slots WHERE event_id=? AND author=? AND id<>? AND start_ms<? AND end_ms>?").get(eventId, role, selfId, e, s);
    if (clash) { bad(res, "Trùng với khung giờ bạn đã tạo"); return false; }
    return true;
  };

  app.post("/api/events/:id/slots", (req, res) => {
    const c = ctx(req, res, true); if (!c) return;
    const { ev, role } = c;
    if (ev.finalized_slot_id != null) return bad(res, "Đã chốt giờ, hãy huỷ chốt để sửa", 409);
    const { start, end } = req.body ?? {};
    if (!checkRange(res, ev.id, role, start, end)) return;
    const n = (db.prepare("SELECT COUNT(*) c FROM slots WHERE event_id=? AND author=?").get(ev.id, role) as any).c;
    if (n >= MAX_SLOTS_PER_AUTHOR) return bad(res, "Đã đạt giới hạn số khung giờ");
    const r = db.prepare("INSERT INTO slots(event_id,start_ms,end_ms,author,created_at) VALUES(?,?,?,?,?)").run(ev.id, start, end, role, Date.now());
    res.status(201).json({ id: Number(r.lastInsertRowid) });
  });

  // Resize / move: only the author. The other side's answer no longer applies to a different time, so it resets.
  app.put("/api/events/:id/slots/:sid", (req, res) => {
    const c = ctx(req, res, true); if (!c) return;
    if (c.ev.finalized_slot_id != null) return bad(res, "Đã chốt giờ, hãy huỷ chốt để sửa", 409);
    const s = slotOf(c.ev.id, Number(req.params.sid));
    if (!s) return bad(res, "Không tìm thấy khung giờ", 404);
    if (s.author !== c.role) return bad(res, "Chỉ người tạo khung giờ mới sửa được", 403);
    const { start, end } = req.body ?? {};
    if (!checkRange(res, c.ev.id, c.role, start, end, s.id)) return;
    db.prepare("UPDATE slots SET start_ms=?, end_ms=?, accepted=0, declined=0 WHERE id=?").run(start, end, s.id);
    res.json({ ok: true });
  });

  app.delete("/api/events/:id/slots/:sid", (req, res) => {
    const c = ctx(req, res, true); if (!c) return;
    if (c.ev.finalized_slot_id != null) return bad(res, "Đã chốt giờ, hãy huỷ chốt để sửa", 409);
    const s = slotOf(c.ev.id, Number(req.params.sid));
    if (!s) return bad(res, "Không tìm thấy khung giờ", 404);
    if (s.author !== c.role) return bad(res, "Chỉ người tạo khung giờ mới xoá được", 403);
    db.prepare("DELETE FROM slots WHERE id=?").run(s.id);
    res.json({ ok: true });
  });

  app.put("/api/events/:id/slots/:sid/accept", (req, res) => {
    const c = ctx(req, res, true); if (!c) return;
    if (c.role !== "guest") return bad(res, "Chỉ người được mời mới đồng ý khung giờ", 403);
    if (c.ev.finalized_slot_id != null) return bad(res, "Đã chốt giờ", 409);
    const s = slotOf(c.ev.id, Number(req.params.sid));
    if (!s || s.author !== "admin") return bad(res, "Không tìm thấy khung giờ", 404);
    const st = req.body?.status;
    if (st !== "accepted" && st !== "declined" && st !== "pending") return bad(res, "Trạng thái không hợp lệ");
    db.prepare("UPDATE slots SET accepted=?, declined=? WHERE id=?").run(st === "accepted" ? 1 : 0, st === "declined" ? 1 : 0, s.id);
    res.json({ ok: true });
  });

  app.post("/api/events/:id/finalize", (req, res) => {
    const c = ctx(req, res, true); if (!c) return;
    if (c.role !== "admin") return bad(res, "Chỉ người tạo mới chốt được giờ", 403);
    const sid = req.body?.slotId;
    if (sid === null) {
      db.prepare("UPDATE events SET finalized_slot_id=NULL WHERE id=?").run(c.ev.id);
      return void res.json({ ok: true });
    }
    const s = Number.isInteger(sid) ? slotOf(c.ev.id, sid) : null;
    if (!s) return bad(res, "Không tìm thấy khung giờ", 404);
    if (s.author === "admin" && !s.accepted) return bad(res, "Bạn ấy chưa đồng ý khung giờ này");
    db.prepare("UPDATE events SET finalized_slot_id=? WHERE id=?").run(s.id, c.ev.id);
    res.json({ ok: true });
  });

  app.get("/api/events/:id/event.ics", (req, res) => {
    const c = ctx(req, res, false); if (!c) return;
    const s = c.ev.finalized_slot_id != null ? slotOf(c.ev.id, c.ev.finalized_slot_id) : null;
    if (!s) return bad(res, "Buổi hẹn chưa được chốt giờ", 404);
    res.type("text/calendar").send(buildIcs({
      id: c.ev.id, title: c.ev.title, location: c.ev.location, start: s.start_ms,
      durationMin: (s.end_ms - s.start_ms) / 60_000,
    }));
  });

  return app;
}
