// Working hours (Mon–Fri 09:00–18:00, Vietnam time, UTC+7 with no DST) are closed for proposals.
const H = 3600_000, DAY = 24 * H, VN = 7 * H;

export function overlapsWorkHours(start: number, end: number): boolean {
  for (let day = Math.floor((start + VN) / DAY); day <= Math.floor((end - 1 + VN) / DAY); day++) {
    const dow = new Date(day * DAY).getUTCDay(); // weekday of that Vietnam-local date
    if (dow < 1 || dow > 5) continue;
    const from = day * DAY - VN + 9 * H, to = day * DAY - VN + 18 * H;
    if (start < to && end > from) return true;
  }
  return false;
}
