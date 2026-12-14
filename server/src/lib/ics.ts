const fmt = (ms: number) => new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const esc = (s: string) => s.replace(/([,;\\])/g, "\\$1").replace(/\n/g, "\\n");

export function buildIcs(e: { id: string; title: string; location?: string | null; start: number; durationMin: number }) {
  return [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//TimeSlot Booking//VI", "BEGIN:VEVENT",
    `UID:${e.id}@timeslot-booking`,
    `DTSTAMP:${fmt(Date.now())}`,
    `DTSTART:${fmt(e.start)}`,
    `DTEND:${fmt(e.start + e.durationMin * 60_000)}`,
    `SUMMARY:${esc(e.title)}`,
    ...(e.location ? [`LOCATION:${esc(e.location)}`] : []),
    "END:VEVENT", "END:VCALENDAR",
  ].join("\r\n");
}
