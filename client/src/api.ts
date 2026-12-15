export interface Details { place: string; activity: string; note: string }
export interface Slot { id: number; start: number; end: number; by: "admin" | "guest" | "busy" | "gbusy"; accepted: boolean; declined: boolean; comment: string | null; place: string | null; activity: string | null; note: string | null }
export interface EventData {
  id: string; title: string; location: string | null; organizerName: string;
  guestName: string | null; finalizedSlotId: number | null; slots: Slot[];
}
export interface Auth { token?: string | null; pid?: string | null }

// Both values are public by design: the database only lets them call the checked functions in supabase/schema.sql.
const URL_ = import.meta.env.VITE_SUPABASE_URL;
const KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;

async function rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  if (!URL_ || !KEY) throw new Error("Chưa cấu hình Supabase (thiếu VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY)");
  const headers: Record<string, string> = { "Content-Type": "application/json", apikey: KEY };
  if (KEY.startsWith("eyJ")) headers.Authorization = `Bearer ${KEY}`; // legacy JWT anon key
  const res = await fetch(`${URL_.replace(/\/+$/, "")}/rest/v1/rpc/${fn}`, { method: "POST", headers, body: JSON.stringify(args) });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.message ?? `Lỗi ${res.status}`);
  return data as T;
}

/** The password functions report failures in the body, so the database can count them. */
async function guarded<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const r = await rpc<T & { error?: string }>(fn, args);
  if (r.error) throw new Error(r.error);
  return r;
}

const who = (a: Auth) => ({ p_token: a.token ?? null, p_pid: a.pid ?? null });

export const api = {
  createEvent: (b: { title: string; location: string; organizerName: string; adminKey: string }) =>
    guarded<{ id: string; organizerToken: string }>("create_event", {
      p_title: b.title, p_location: b.location, p_organizer_name: b.organizerName, p_admin_key: b.adminKey.trim(),
    }),
  adminLogin: (password: string) =>
    guarded<{ id: string | null; organizerToken: string | null }>("admin_login", { p_password: password.trim() }),
  current: () => rpc<{ id: string | null }>("current_event"),
  getEvent: (id: string) => rpc<EventData>("get_event", { p_id: id }),
  join: (id: string, name: string, answer: "coa" | "khum") =>
    guarded<{ participantId: string }>("join_event", { p_id: id, p_name: name, p_answer: answer }),
  checkGuest: (id: string, pid: string) => rpc<{ valid: boolean }>("check_guest", { p_id: id, p_pid: pid }),
  addSlot: (id: string, start: number, end: number, a: Auth) =>
    rpc("add_slot", { p_id: id, p_start: start, p_end: end, ...who(a) }),
  addBusy: (id: string, start: number, end: number, a: Auth) =>
    rpc("add_busy", { p_id: id, p_start: start, p_end: end, ...who(a) }),
  setDetails: (id: string, sid: number, d: Details, a: Auth) =>
    rpc("set_slot_details", { p_id: id, p_sid: sid, p_place: d.place, p_activity: d.activity, p_note: d.note, p_token: a.token }),
  updateSlot: (id: string, sid: number, start: number, end: number, a: Auth) =>
    rpc("update_slot", { p_id: id, p_sid: sid, p_start: start, p_end: end, ...who(a) }),
  deleteSlot: (id: string, sid: number, a: Auth) => rpc("delete_slot", { p_id: id, p_sid: sid, ...who(a) }),
  respond: (id: string, sid: number, status: "accepted" | "declined" | "pending", a: Auth) =>
    rpc("respond_slot", { p_id: id, p_sid: sid, p_status: status, ...who(a) }),
  comment: (id: string, sid: number, text: string, a: Auth) =>
    rpc("comment_slot", { p_id: id, p_sid: sid, p_comment: text, ...who(a) }),
  resetGuest: (id: string, a: Auth) => rpc("reset_guest", { p_id: id, p_token: a.token ?? null }),
  finalize: (id: string, slotId: number | null, a: Auth) => rpc("finalize_slot", { p_id: id, p_sid: slotId, ...who(a) }),
};
