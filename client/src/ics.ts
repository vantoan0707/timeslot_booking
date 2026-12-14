const fmt = (ms: number) => new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const esc = (s: string) => s.replace(/([,;\\])/g, "\\$1").replace(/\r?\n/g, "\\n");

export function downloadIcs(e: { id: string; title: string; location: string | null; start: number; end: number }) {
  const text = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//TimeSlot Booking//VI", "BEGIN:VEVENT",
    `UID:${e.id}@timeslot-booking`, `DTSTAMP:${fmt(Date.now())}`, `DTSTART:${fmt(e.start)}`, `DTEND:${fmt(e.end)}`,
    `SUMMARY:${esc(e.title)}`, ...(e.location ? [`LOCATION:${esc(e.location)}`] : []),
    "END:VEVENT", "END:VCALENDAR",
  ].join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "text/calendar" }));
  a.download = "hen-di-choi.ics";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
