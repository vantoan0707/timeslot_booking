import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { api, type EventData } from "../api";
import { downloadIcs } from "../ics";
import SlotDialog from "../components/SlotDialog";
import WeekCalendar, { type CalItem } from "../components/WeekCalendar";
import { fmtSlot, startOfWeek } from "../time";

const GUEST_NAME = "Mai Linh"; // the one invited person
const GUEST = "chị Mai Linh";

/** eventId given (from "/" or "/admin") or taken from the legacy /e/:id URL. */
export default function EventPage({ eventId, mode }: { eventId?: string; mode?: "admin" }) {
  const params = useParams();
  const id = eventId ?? params.id ?? "";
  const [token] = useState(() => localStorage.getItem(`admin:${id}`)); // set by the password login
  const [pid, setPid] = useState(() => localStorage.getItem(`pid:${id}`));
  const [ev, setEv] = useState<EventData | null>(null);
  const [err, setErr] = useState("");
  const [notice, setNotice] = useState("");
  const [week, setWeek] = useState(() => startOfWeek(new Date()));
  const [sel, setSel] = useState<number | null>(null);
  const [copied, setCopied] = useState("");
  const [busyMode, setBusyMode] = useState(false); // drag marks busy time instead of proposing / free time
  const weekInit = useRef(false);
  const auth = useMemo(() => ({ token, pid }), [token, pid]);

  const load = useCallback(async () => {
    try {
      const d = await api.getEvent(id);
      setEv(d);
      if (!weekInit.current) {
        weekInit.current = true;
        const first = d.slots.find((s) => s.end > Date.now()) ?? d.slots[0];
        if (first) setWeek(startOfWeek(new Date(first.start)));
      }
    } catch (x) { setErr((x as Error).message); }
  }, [id]);
  useEffect(() => { load(); const t = setInterval(load, 10_000); return () => clearInterval(t); }, [load]);

  // A stored guest id stops working after the organizer resets: forget it so the question is asked again.
  const hasGuest = !!ev?.guestName;
  useEffect(() => {
    if (token || !pid) return;
    api.checkGuest(id, pid).then((r) => {
      if (!r.valid) { localStorage.removeItem(`pid:${id}`); setPid(null); }
    }).catch(() => {});
  }, [id, token, pid, hasGuest]);

  if (err) return <div className="card error">{err}</div>;
  if (!ev) return <div className="card">Đang tải…</div>;

  const role: "admin" | "guest" | null = token ? "admin" : pid && ev.guestName ? "guest" : null;
  const locked = ev.finalizedSlotId != null;
  const other = role === "admin" ? GUEST : ev.organizerName;

  async function run(fn: () => Promise<unknown>) {
    setNotice("");
    try { await fn(); await load(); } catch (x) { setNotice((x as Error).message); }
  }
  async function join(answer: "coa" | "khum") {
    setNotice("");
    try {
      const r = await api.join(id, GUEST_NAME, answer);
      localStorage.setItem(`pid:${id}`, r.participantId);
      setPid(r.participantId);
      load();
    } catch (x) { setNotice((x as Error).message); }
  }
  const copy = async (what: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopied(what); setTimeout(() => setCopied(""), 2000);
  };

  const items: CalItem[] = ev.slots.map((s) => {
    const final = s.id === ev.finalizedSlotId;
    if (s.by === "gbusy") return { id: s.id, start: s.start, end: s.end, mine: role === "guest", kind: "gbusy", label: role === "guest" ? "Mình bận" : "Chị Mai Linh bận" };
    if (s.by === "busy") return { id: s.id, start: s.start, end: s.end, mine: role === "admin", kind: "busy", label: "Bận" };
    if (s.by === "admin") return { id: s.id, start: s.start, end: s.end, mine: role === "admin", kind: final ? "final" : s.declined ? "declined" : s.accepted ? "accepted" : "admin", label: (s.activity ? s.activity + " · " : "") + (final ? "Đã chốt" : s.declined ? "Bị từ chối ✕" : s.accepted ? "Đã đồng ý ✓" : "Đề xuất") + (s.comment ? " · có lời nhắn" : "") };
    return { id: s.id, start: s.start, end: s.end, mine: role === "guest", kind: final ? "final" : "guest", label: final ? "Đã chốt" : role === "guest" ? "Mình rảnh" : "Chị Mai Linh rảnh" };
  });
  const picked = ev.slots.find((s) => s.id === sel);
  const finalSlot = ev.slots.find((s) => s.id === ev.finalizedSlotId);
  const fin = finalSlot ? fmtSlot(finalSlot.start, finalSlot.end) : null;
  const guestLink = `${location.origin}/`;

  return (
    <div className="page">
      <header className="hero">
        <div className="eyebrow">{ev.title}{ev.location ? ` · ${ev.location}` : ""}</div>
        <h1>{role === "admin" ? "Bạn có thể đi vào lúc nào?" : "Hơm nào rảnh mình đi chơi nhaaaaaaa"}</h1>
        <div className="pills">
          <span className="pill">{ev.organizerName}{role === "admin" ? " (bạn, người tạo)" : " · người tạo"}</span>
          {ev.guestName
            ? <span className="pill">{GUEST}{role === "guest" ? " (bạn)" : ""}</span>
            : <span className="pill dashed">Đang chờ {GUEST} vào xem</span>}
        </div>
      </header>

      {role === "admin" && !ev.guestName && (
        <div className="panel">
          <b>Gửi link này cho {GUEST}</b>
          <div className="share">
            <input readOnly value={guestLink} onFocus={(e) => e.target.select()} aria-label="Link mời" />
            <button onClick={() => copy("guest", guestLink)}>{copied === "guest" ? "Đã chép ✓" : "Sao chép link"}</button>
          </div>
        </div>
      )}

      {fin && (
        <section className="feature done">
          <div>
            <span className="tag">Đã chốt</span>
            <div className="day">{fin.day}</div>
            <div className="time">{fin.time}</div>
          </div>
          <div className="actions">
            <button className="light" onClick={() => downloadIcs({ id, title: ev.title, location: ev.location, start: finalSlot!.start, end: finalSlot!.end })}>Thêm vào lịch (.ics)</button>
            {role === "admin" && <button className="ghost light" onClick={() => run(() => api.finalize(id, null, auth))}>Huỷ chốt</button>}
          </div>
        </section>
      )}

      {!role ? (
          <div className="card invite">
            <h2 style={{ margin: 0 }}>Chào {GUEST}</h2>
            <Invite from={ev.organizerName} />
            <div className="quiz">
              <b>Chị Linh có ăn mỡ hành không?</b>
              <div className="actions">
                <button type="button" className="primary" onClick={() => join("coa")}>Cóa</button>
                <button type="button" onClick={() => join("khum")}>Khumm</button>
              </div>
            </div>
            {notice && <p className="error" role="alert">{notice}</p>}
          </div>
      ) : (
        <>
        {role === "guest" && <section className="panel invite-box"><div className="eyebrow">Lời nhắn từ {ev.organizerName}</div><Invite from={ev.organizerName} /></section>}
        <section className="panel">
          <h2 className="cal-title">{locked ? "Đã chốt giờ" : role === "admin" ? "Đề xuất giờ của bạn" : "Chị chọn giờ nào tiện nhé"}</h2>
          {locked ? (
            <p className="muted" style={{ fontSize: 14 }}>Huỷ chốt nếu muốn chỉnh lại các khung giờ.</p>
          ) : (
            <div className="steps">
              {(role === "admin"
                ? ["Kéo thả trên lịch để thêm khung giờ bạn có thể đi.", `${GUEST[0].toUpperCase() + GUEST.slice(1)} sẽ chọn một khung giờ hoặc đề xuất lại.`]
                : ["Nhấp vào khung giờ màu cam, rồi trả lời Cóa hoặc Khum.", `Chưa khung nào hợp? Kéo thả trên lịch để cho ${ev.organizerName} biết giờ chị rảnh.`]
              ).map((t, i) => (
                <div className="step" key={i}><span className="num">{i + 1}</span><span>{t}</span></div>
              ))}
            </div>
          )}
          <div className="legend">
            <span><i className="k admin" />Đề xuất của {role === "admin" ? "bạn" : ev.organizerName}</span>
            <span><i className="k accepted" />Đã đồng ý</span>
            <span><i className="k declined" />Bị từ chối</span>
            {ev.slots.some((x) => x.by === "busy") && <span><i className="k busy" />Giờ {role === "admin" ? "bạn" : ev.organizerName} bận</span>}
            {ev.slots.some((x) => x.by === "gbusy") && <span><i className="k gbusy" />Giờ {role === "guest" ? "bạn" : GUEST} bận</span>}
            <span><i className="k closed" />Giờ làm việc (T2–T6, 9:00–18:00), không đặt được</span>
            <span><i className="k guest" />Giờ {role === "guest" ? "bạn" : other} rảnh</span>
          </div>
          {role && !locked && (
            <div className="modes" role="group" aria-label="Kiểu khung giờ khi kéo">
              <button className={busyMode ? "" : "primary"} onClick={() => setBusyMode(false)}>{role === "admin" ? "Kéo để đề xuất giờ" : "Kéo để báo giờ rảnh"}</button>
              <button className={busyMode ? "primary" : ""} onClick={() => setBusyMode(true)}>{role === "admin" ? "Kéo để đánh dấu giờ bận" : "Kéo để báo giờ bận"}</button>
            </div>
          )}
          {notice && <p className="error" role="alert">{notice}</p>}
          {picked && !locked && role === "admin" && (
            <SlotDialog
              key={picked.id}
              variant="admin"
              from={ev.organizerName}
              day={fmtSlot(picked.start, picked.end).day}
              time={fmtSlot(picked.start, picked.end).time}
              status={picked.declined ? "declined" : picked.accepted ? "accepted" : "pending"}
              info={picked.by === "gbusy" ? `${GUEST} bận vào giờ này.` : picked.by === "busy" ? "Giờ này bạn bận, chị Linh sẽ không đề xuất được vào đây." : picked.by === "guest" ? `${GUEST} rảnh vào giờ này.` : picked.declined ? `${GUEST} đã từ chối khung giờ này.` : picked.accepted ? `${GUEST} đã đồng ý khung giờ này.` : `Bạn đề xuất, ${GUEST} chưa trả lời.`}
              comment={picked.comment}
              details={picked.by === "admin" ? picked : undefined}
              onSaveDetails={picked.by === "admin" ? async (d) => { await api.setDetails(id, picked.id, d, auth); await load(); } : undefined}
              onYes={() => {}} onNo={() => {}}
              onClose={() => setSel(null)}
              onFinalize={picked.by === "guest" || (picked.by === "admin" && picked.accepted) ? () => { setSel(null); run(() => api.finalize(id, picked.id, auth)); } : undefined}
              onDelete={picked.by === "admin" || picked.by === "busy" ? () => { setSel(null); run(() => api.deleteSlot(id, picked.id, auth)); } : undefined}
            />
          )}
          {picked && !locked && role === "guest" && (
            <SlotDialog
              key={picked.id}
              variant={picked.by === "admin" ? "respond" : "own"}
              details={picked.by === "admin" ? picked : undefined}
              info={picked.by === "gbusy" ? `Giờ này chị bận nên ${ev.organizerName} sẽ không đề xuất vào đây.` : undefined}
              from={ev.organizerName}
              onDelete={() => { setSel(null); run(() => api.deleteSlot(id, picked.id, auth)); }}
              day={fmtSlot(picked.start, picked.end).day}
              time={fmtSlot(picked.start, picked.end).time}
              status={picked.declined ? "declined" : picked.accepted ? "accepted" : "pending"}
              onClose={() => setSel(null)}
              comment={picked.comment}
              onYes={() => run(() => api.respond(id, picked.id, "accepted", auth))}
              onNo={() => run(() => api.respond(id, picked.id, "declined", auth))}
              onComment={async (text) => { await api.comment(id, picked.id, text, auth); await load(); }}
            />
          )}
          {role === "admin" && ev.slots.some((s) => s.comment) && (
            <div className="notes">
              <b>Lời nhắn từ {GUEST}</b>
              {ev.slots.filter((s) => s.comment).map((s) => (
                <blockquote key={s.id}>
                  <p>{s.comment}</p>
                  <span className="muted">{fmtSlot(s.start, s.end).day} · {fmtSlot(s.start, s.end).time} · {s.declined ? "đã từ chối" : "đã đồng ý"}</span>
                </blockquote>
              ))}
            </div>
          )}
          <WeekCalendar
            weekStart={week} onWeek={setWeek} items={items} selectedId={sel} onSelect={(i) => setSel(i != null && role !== "admin" && ev.slots.find((x) => x.id === i)?.by === "busy" ? null : i)}
            onCreate={locked ? undefined : (s, e) => run(() => busyMode ? api.addBusy(id, s, e, auth) : api.addSlot(id, s, e, auth))}
            onResize={locked ? undefined : (sid, s, e) => run(() => api.updateSlot(id, sid, s, e, auth))}
          />
        </section>
        </>
      )}
      {mode === "admin" && (
        <div className="actions">
          <button onClick={() => {
            if (confirm(`Xoá mọi câu trả lời, lời nhắn và khung giờ của ${GUEST}? Khung giờ bạn đề xuất vẫn giữ lại.`)) {
              setSel(null);
              run(() => api.resetGuest(id, auth));
            }
          }}>Đặt lại người được mời</button>
          <button onClick={() => { localStorage.removeItem(`admin:${id}`); location.reload(); }}>Đăng xuất</button>
        </div>
      )}
    </div>
  );
}

function Invite({ from }: { from: string }) {
  return (
    <>
      <p>{from} muốn mời chị đi chơi cùng. Để có thể hiểu nhau hơn sau những giờ đi mần trên công ty, mình dành một buổi thật thoải mái, không bàn công việc nhé. Có thể là ăn tối, cũng có thể là đi chơi cùng nhau nha.</p>
      <p>Chị xem các khung giờ {from} đề xuất và chọn giúp em một giờ chị tiện. Nếu chưa khung nào hợp, chị cứ kéo trên lịch để cho em biết giờ chị rảnh.</p>
    </>
  );
}
