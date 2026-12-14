const LONG_DAY = ["Chủ Nhật", "Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy"];
export const SHORT_DAY = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];
const pad = (n: number) => String(n).padStart(2, "0");

export const hhmm = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

/** Monday 00:00 (local) of the week containing d. */
export function startOfWeek(d: Date) {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return x;
}
export function addDays(d: Date, n: number) {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}
export const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();

export function fmtSlot(start: number, end: number) {
  const s = new Date(start), e = new Date(end);
  return { day: `${LONG_DAY[s.getDay()]} ${s.getDate()}/${s.getMonth() + 1}`, time: `${hhmm(s)} – ${hhmm(e)}` };
}
