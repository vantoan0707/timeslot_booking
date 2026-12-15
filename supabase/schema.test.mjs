// Runs schema.sql in an in-process Postgres and exercises it as the "anon" role (what the browser uses).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

const schema = readFileSync(new URL("./schema.sql", import.meta.url), "utf8");
const H = 3600_000;
let t0 = Math.ceil(Date.now() / (24 * H)) * 24 * H - 7 * H; // Vietnam midnight
while (new Date(t0 + 7 * H).getUTCDay() !== 6) t0 += 24 * H;
t0 += 10 * H; // Saturday 10:00; +48h is Monday 10:00

async function setup() {
  const db = new PGlite();
  await db.exec("create role anon; create role authenticated;");
  await db.exec(schema);
  await db.exec(schema); // re-running must be safe
  const key = (await db.query("select value from app_config where key='admin_key'")).rows[0].value;
  await db.exec("insert into app_config values ('guest_answer', 'coa')");
  await db.exec("set role anon");
  const rpc = async (fn, ...args) =>
    (await db.query(`select ${fn}(${args.map((_, i) => "$" + (i + 1)).join(",")}) r`, args)).rows[0].r;
  return { db, rpc, key };
}

test("browser role cannot touch tables or internal functions", async () => {
  const { db } = await setup();
  for (const sql of ["select * from events", "select * from app_config", "delete from slots",
    "select lock_event('x')", "select check_range('x','admin',0,1,null)"]) {
    await assert.rejects(db.query(sql), /permission denied/, sql);
  }
});

test("admin login: wrong password gives nothing, and guessing gets locked out", async () => {
  const { db, rpc, key } = await setup();
  await rpc("create_event", "t", "", "An", key);
  for (let i = 0; i < 10; i++) {
    const r = await rpc("admin_login", "guess" + i);
    assert.equal(r.organizerToken, undefined);
    assert.match(r.error, /Sai mật khẩu/);
  }
  assert.match((await rpc("admin_login", key)).error, /quá nhiều lần/);
  await assert.rejects(db.query("select check_password('x')"), /permission denied/);
  await db.exec("reset role; update login_failures set at = at - interval '16 minutes'; set role anon");
  assert.ok((await rpc("admin_login", key)).organizerToken);
});

test("guest must answer the question; a wrong answer means waiting, without locking the admin", async () => {
  const { db, rpc, key } = await setup();
  const { id } = await rpc("create_event", "t", "", "An", key);
  await assert.rejects(db.query("select join_event($1, 'x')", [id]), /does not exist/); // old no-question version is gone
  for (const bad of ["khum", null]) {
    const r = await rpc("join_event", id, "Mai Linh", bad);
    assert.ok(r.error && !r.participantId);
  }
  assert.match((await rpc("join_event", id, "Mai Linh", "coa")).error, /đợi 5 phút/);
  assert.equal((await rpc("get_event", id)).guestName, null);
  assert.ok((await rpc("admin_login", key)).organizerToken);
  await db.exec("reset role; update login_failures set at = at - interval '6 minutes'; set role anon");
  assert.ok((await rpc("join_event", id, "Mai Linh", "coa")).participantId);
});

test("create, propose, respond, resize, finalize", async () => {
  const { rpc, key } = await setup();
  assert.equal((await rpc("current_event")).id, null);
  assert.match((await rpc("create_event", "t", "", "An", "wrong")).error, /Sai mật khẩu/);
  assert.match((await rpc("create_event", "t", "", "An", null)).error, /Sai mật khẩu/);
  assert.equal((await rpc("current_event")).id, null);
  const { id, organizerToken: tok } = await rpc("create_event", "Đi chơi", "", "An", key);
  assert.equal((await rpc("current_event")).id, id);
  assert.deepEqual(await rpc("admin_login", key), { id, organizerToken: tok });
  const { participantId: pid } = await rpc("join_event", id, "Mai Linh", "coa");
  assert.equal((await rpc("join_event", id, "Mai Linh", "coa")).participantId, pid, "another device gets the same guest");

  await assert.rejects(rpc("add_slot", id, t0, t0 + H, null, null), /chưa tham gia/);
  await assert.rejects(rpc("add_slot", id, t0, t0 + H, "nope", "nope"), /chưa tham gia/);
  await assert.rejects(rpc("add_slot", id, t0 + 1, t0 + H, tok, null), /không hợp lệ/);
  await assert.rejects(rpc("add_slot", id, t0, t0 + H / 4, tok, null), /30 phút/);
  await assert.rejects(rpc("add_slot", id, t0 + 48 * H, t0 + 49 * H, tok, null), /làm việc/);
  await assert.rejects(rpc("add_slot", id, t0 + 127 * H, t0 + 129 * H, tok, null), /làm việc/); // Fri 17–19
  await rpc("add_slot", id, t0 + 128 * H, t0 + 130 * H, tok, null); // Fri 18–20 is fine

  const s1 = (await rpc("add_slot", id, t0, t0 + 2 * H, tok, null)).id;
  await assert.rejects(rpc("add_slot", id, t0 + H, t0 + 3 * H, tok, null), /Trùng/);
  await assert.rejects(rpc("finalize_slot", id, s1, tok, null), /chưa đồng ý/);
  await assert.rejects(rpc("respond_slot", id, s1, "accepted", tok, null), /người được mời/);
  await assert.rejects(rpc("comment_slot", id, s1, "hi", null, pid), /trả lời khung giờ này trước/);
  await rpc("respond_slot", id, s1, "declined", null, pid);
  await assert.rejects(rpc("comment_slot", id, s1, "hi", tok, null), /người được mời/);
  await assert.rejects(rpc("comment_slot", id, s1, "x".repeat(501), null, pid), /500/);
  await rpc("comment_slot", id, s1, "  Hôm đó chị bận rồi  ", null, pid);
  let ev = await rpc("get_event", id);
  assert.equal(ev.slots[0].comment, "Hôm đó chị bận rồi");
  assert.equal(ev.guestName, "Mai Linh");
  assert.deepEqual([ev.slots[0].declined, ev.slots[0].accepted, ev.slots[0].start], [true, false, t0]);
  assert.ok(!JSON.stringify(ev).includes(tok) && !JSON.stringify(ev).includes(pid), "secrets must not leak");

  await assert.rejects(rpc("update_slot", id, s1, t0, t0 + 3 * H, null, pid), /mới sửa/);
  await rpc("update_slot", id, s1, t0, t0 + 3 * H, tok, null);
  ev = await rpc("get_event", id);
  assert.deepEqual([ev.slots[0].declined, ev.slots[0].end, ev.slots[0].comment], [false, t0 + 3 * H, null]);

  const g1 = (await rpc("add_slot", id, t0 + 24 * H, t0 + 26 * H, null, pid)).id;
  await assert.rejects(rpc("delete_slot", id, s1, null, pid), /mới xoá/);
  await assert.rejects(rpc("finalize_slot", id, g1, null, pid), /người tạo/);
  await rpc("finalize_slot", id, g1, tok, null);
  await assert.rejects(rpc("add_slot", id, t0 + 144 * H, t0 + 145 * H, tok, null), /Đã chốt/);
  assert.equal((await rpc("get_event", id)).finalizedSlotId, g1);
  await rpc("finalize_slot", id, null, tok, null);
  await rpc("delete_slot", id, g1, null, pid);
  assert.equal((await rpc("get_event", id)).slots.length, 2);

  // reset: the guest's answers and slots go, the organizer's proposals stay
  await rpc("add_slot", id, t0 + 24 * H, t0 + 26 * H, null, pid);
  await rpc("respond_slot", id, s1, "accepted", null, pid);
  await rpc("comment_slot", id, s1, "test", null, pid);
  await rpc("finalize_slot", id, s1, tok, null);
  await assert.rejects(rpc("reset_guest", id, pid), /người tạo/);
  await assert.rejects(rpc("reset_guest", id, null), /người tạo/);
  assert.equal((await rpc("check_guest", id, pid)).valid, true);
  await rpc("reset_guest", id, tok);
  assert.equal((await rpc("check_guest", id, pid)).valid, false);
  ev = await rpc("get_event", id);
  assert.deepEqual([ev.guestName, ev.finalizedSlotId], [null, null]);
  assert.deepEqual(ev.slots.map((s) => [s.by, s.accepted, s.comment]), [["admin", false, null], ["admin", false, null]]);

  // busy time: only the organizer sets it; nobody can propose over it
  const bz = (await rpc("add_busy", id, t0 + 30 * H, t0 + 32 * H, tok, null)).id;
  await assert.rejects(rpc("add_busy", id, t0 + 30 * H, t0 + 32 * H, null, null), /tham gia|người tạo/);
  await assert.rejects(rpc("add_busy", id, t0 + 31 * H, t0 + 33 * H, tok, null), /Trùng/);
  await assert.rejects(rpc("add_slot", id, t0 + 31 * H, t0 + 33 * H, tok, null), /bận/);
  await rpc("join_event", id, "Mai Linh", "coa");
  const pid2 = (await rpc("join_event", id, "Mai Linh", "coa")).participantId;
  await assert.rejects(rpc("add_slot", id, t0 + 31 * H, t0 + 33 * H, null, pid2), /bận/);
  await assert.rejects(rpc("add_busy", id, t0, t0 + H, tok, null), /xoá nó/);
  await assert.rejects(rpc("delete_slot", id, bz, null, pid2), /mới xoá/);
  await assert.rejects(rpc("finalize_slot", id, bz, tok, null), /giờ bận/);
  await rpc("update_slot", id, bz, t0 + 30 * H, t0 + 31 * H, tok, null);
  await rpc("delete_slot", id, bz, tok, null);

  // the guest's own busy time: blocks proposals, only she can remove it, a reset clears it
  const gb = (await rpc("add_busy", id, t0 + 34 * H, t0 + 36 * H, null, pid2)).id;
  await assert.rejects(rpc("add_slot", id, t0 + 35 * H, t0 + 37 * H, null, pid2), /bận/);
  await assert.rejects(rpc("add_busy", id, t0 + 35 * H, t0 + 37 * H, null, pid2), /Trùng/);
  await assert.rejects(rpc("delete_slot", id, gb, tok, null), /mới xoá/);
  await assert.rejects(rpc("finalize_slot", id, gb, tok, null), /giờ bận/);
  await rpc("reset_guest", id, tok);
  assert.ok(!(await rpc("get_event", id)).slots.some((x) => x.by === "gbusy"));

  // details: organizer only, on its own proposals
  const ds = (await rpc("get_event", id)).slots.find((x) => x.by === "admin").id;
  await rpc("set_slot_details", id, ds, " Quán A ", "Ăn tối", "Mang ô", tok);
  const sd = (await rpc("get_event", id)).slots.find((x) => x.id === ds);
  assert.deepEqual([sd.place, sd.activity, sd.note], ["Quán A", "Ăn tối", "Mang ô"]);
  const pid3 = (await rpc("join_event", id, "Mai Linh", "coa")).participantId;
  await assert.rejects(rpc("set_slot_details", id, ds, "x", "y", "z", pid3), /tham gia|người tạo/);
  await rpc("set_slot_details", id, ds, "", "", "", tok);
  assert.equal((await rpc("get_event", id)).slots.find((x) => x.id === ds).place, null);
});
