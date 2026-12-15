import { useEffect, useRef, useState } from "react";
import { SHORT_DAY, addDays, hhmm, sameDay, startOfWeek } from "../time";

export type CalKind = "admin" | "accepted" | "declined" | "guest" | "final" | "busy" | "gbusy";
export interface CalItem { id: number; start: number; end: number; kind: CalKind; label: string; /** created by the current user: its ends can be dragged */ mine?: boolean }

const H0 = 8, H1 = 24, PX_HOUR = 40;
const PPM = PX_HOUR / 60;
const BS = 9 * 60, BE = 18 * 60; // working hours Mon–Fri are closed
const isWorkDay = (d: Date) => d.getDay() >= 1 && d.getDay() <= 5;
const snap = (m: number) => Math.floor(m / 30) * 30;
const mm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const atMinute = (d: Date, min: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, min).getTime();

interface Props {
  weekStart: Date;
  onWeek: (d: Date) => void;
  items: CalItem[];
  selectedId: number | null;
  onSelect: (id: number | null) => void;
  /** present = the user can drag on empty space to create a slot */
  onCreate?: (start: number, end: number) => void;
  /** present = the user can drag the top/bottom edge of their own slots */
  onResize?: (id: number, start: number, end: number) => void;
}

export default function WeekCalendar({ weekStart, onWeek, items, selectedId, onSelect, onCreate, onResize }: Props) {
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const [draft, setDraft] = useState<{ day: number; a: number; b: number; y0: number; moved: boolean } | null>(null);
  const today = new Date();

  // --- touch: a swipe scrolls the calendar; press and hold, then drag, creates a slot ---
  const scroller = useRef<HTMLDivElement>(null);
  const hold = useRef<{ timer: number; x: number; y: number } | null>(null);
  const touchDrag = useRef(false);
  useEffect(() => {
    const el = scroller.current;
    const stopScroll = (e: TouchEvent) => { if (touchDrag.current) e.preventDefault(); };
    el?.addEventListener("touchmove", stopScroll, { passive: false }); // must be registered before the touch starts
    return () => el?.removeEventListener("touchmove", stopScroll);
  }, []);
  const endTouch = () => {
    if (hold.current) clearTimeout(hold.current.timer);
    hold.current = null;
    touchDrag.current = false;
  };

  // --- resizing a slot by its top / bottom edge ---
  const [rs, setRs] = useState<{ id: number; s: number; e: number } | null>(null);
  const rsRef = useRef<{ id: number; edge: "top" | "bottom"; s0: number; e0: number; s: number; e: number; top: number; day: Date } | null>(null);
  const suppressClick = useRef(false);
  const gripDown = (it: CalItem, edge: "top" | "bottom", day: Date, s0: number, e0: number) => (ev: React.PointerEvent<HTMLElement>) => {
    ev.stopPropagation(); ev.preventDefault();
    ev.currentTarget.setPointerCapture(ev.pointerId);
    const col = ev.currentTarget.closest(".col") as HTMLElement;
    rsRef.current = { id: it.id, edge, s0, e0, s: s0, e: e0, top: col.getBoundingClientRect().top, day };
    setRs({ id: it.id, s: s0, e: e0 });
  };
  const gripMove = (ev: React.PointerEvent<HTMLElement>) => {
    const r = rsRef.current; if (!r) return;
    const m = Math.round((H0 * 60 + (ev.clientY - r.top) / PPM) / 30) * 30;
    let s = r.s0, e = r.e0;
    if (r.edge === "top") s = Math.max(H0 * 60, Math.min(m, r.e0 - 30)); else e = Math.min(H1 * 60, Math.max(m, r.s0 + 30));
    if (isWorkDay(r.day)) { // stay out of the closed working hours
      if (r.e0 <= BS) e = Math.min(e, BS); else if (r.s0 >= BE) s = Math.max(s, BE);
    }
    r.s = s; r.e = e;
    setRs({ id: r.id, s, e });
  };
  const gripUp = (commit: boolean) => () => {
    const r = rsRef.current; rsRef.current = null; setRs(null);
    suppressClick.current = true; setTimeout(() => { suppressClick.current = false; }, 0); // the browser still sends a click
    if (commit && r && (r.s !== r.s0 || r.e !== r.e0)) onResize?.(r.id, atMinute(r.day, r.s), atMinute(r.day, r.e));
  };

  const minuteAt = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const m = snap(H0 * 60 + (e.clientY - r.top) / PPM);
    return Math.min(H1 * 60 - 30, Math.max(H0 * 60, m));
  };
  /** [from, to) minutes of a drag, kept out of the closed working hours */
  const range = (day: number, a: number, b: number): [number, number] => {
    const lo = Math.min(a, b);
    let hi = Math.max(a, b) + 30;
    if (isWorkDay(days[day]) && lo < BS) hi = Math.min(hi, BS);
    return [lo, hi];
  };
  const down = (day: number) => (e: React.PointerEvent<HTMLDivElement>) => {
    if (!onCreate || e.button !== 0) return; // left button / touch only
    const m = minuteAt(e);
    if (isWorkDay(days[day]) && m >= BS && m < BE) return;
    const el = e.currentTarget, { pointerId, clientX: x, clientY: y } = e;
    const start = () => {
      el.setPointerCapture(pointerId);
      setDraft({ day, a: m, b: m, y0: y, moved: false });
      onSelect(null);
    };
    if (e.pointerType !== "touch") return start();
    endTouch();
    hold.current = { x, y, timer: window.setTimeout(() => { touchDrag.current = true; navigator.vibrate?.(20); start(); }, 350) };
  };
  const move = (e: React.PointerEvent<HTMLDivElement>) => {
    const h = hold.current;
    if (h && !touchDrag.current && Math.hypot(e.clientX - h.x, e.clientY - h.y) > 8) endTouch(); // it is a swipe
    if (!draft) return;
    let b = minuteAt(e);
    if (isWorkDay(days[draft.day])) b = draft.a < BS ? Math.min(b, BS - 30) : Math.max(b, BE);
    setDraft({ ...draft, b, moved: draft.moved || Math.abs(e.clientY - draft.y0) > 6 });
  };
  const up = () => {
    endTouch();
    if (!draft || !onCreate) return setDraft(null);
    const { a, b, day, moved } = draft;
    setDraft(null);
    if (!moved) return; // a plain click creates nothing: dragging is required
    const [lo, hi] = range(day, a, b);
    onCreate(atMinute(days[day], lo), atMinute(days[day], hi));
  };

  const last = days[6];
  const label = `${days[0].getDate()}/${days[0].getMonth() + 1} – ${last.getDate()}/${last.getMonth() + 1}/${last.getFullYear()}`;

  return (
    <div className="cal">
      <div className="cal-nav">
        <button className="ghost" onClick={() => onWeek(addDays(weekStart, -7))} aria-label="Tuần trước">‹</button>
        <button className="ghost" onClick={() => onWeek(startOfWeek(new Date()))}>Hôm nay</button>
        <button className="ghost" onClick={() => onWeek(addDays(weekStart, 7))} aria-label="Tuần sau">›</button>
        <b>{label}</b>
      </div>
      {onCreate && <p className="touch-hint">Vuốt để xem cả tuần. Nhấn giữ rồi kéo để tạo khung giờ.</p>}
      <div className="cal-scroll" ref={scroller}>
        <div className="cal-in">
          <div className="cal-head">
            <span />
            {days.map((d) => (
              <div key={+d} className={`dh${sameDay(d, today) ? " today" : ""}`}>
                <span>{SHORT_DAY[d.getDay()]}</span><b>{d.getDate()}</b>
              </div>
            ))}
          </div>
          <div className="cal-body">
            <div className="axis">
              {Array.from({ length: H1 - H0 }, (_, i) => <span key={i} style={{ top: i * PX_HOUR }}>{i === 0 ? "" : `${H0 + i}:00`}</span>)}
            </div>
            {days.map((d, i) => (
              <div
                key={+d}
                className={`col${onCreate ? " edit" : ""}`}
                onPointerDown={down(i)} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { endTouch(); setDraft(null); }}
                onContextMenu={(e) => e.preventDefault()}
              >
                {isWorkDay(d) && (
                  <div className="work" style={{ top: (BS - H0 * 60) * PPM, height: (BE - BS) * PPM }} onPointerDown={(ev) => ev.stopPropagation()}>
                    <span>Giờ làm việc</span>
                  </div>
                )}
                {items.filter((it) => sameDay(new Date(it.start), d)).map((it) => {
                  const s = new Date(it.start), e = new Date(it.end);
                  const sm0 = s.getHours() * 60 + s.getMinutes(), dur0 = (it.end - it.start) / 60_000;
                  const ov = rs?.id === it.id ? rs : null;
                  const sm = ov ? ov.s : sm0, dur = ov ? ov.e - ov.s : dur0;
                  const grips = !!(onResize && it.mine);
                  return (
                    <button
                      key={it.id} type="button"
                      className={`blk ${it.kind}${selectedId === it.id ? " sel" : ""}${ov ? " resizing" : ""}`}
                      style={{ top: (sm - H0 * 60) * PPM, height: Math.max(dur * PPM - 2, 20) }}
                      onPointerDown={(ev) => ev.stopPropagation()}
                      onClick={() => { if (!suppressClick.current) onSelect(selectedId === it.id ? null : it.id); }}
                    >
                      {grips && <span className="grip top" aria-hidden="true" onPointerDown={gripDown(it, "top", d, sm0, sm0 + dur0)} onPointerMove={gripMove} onPointerUp={gripUp(true)} onPointerCancel={gripUp(false)} />}
                      <b>{ov ? `${mm(ov.s)}–${mm(ov.e)}` : `${hhmm(s)}–${hhmm(e)}`}</b><span>{it.label}</span>
                      {grips && <span className="grip bottom" aria-hidden="true" onPointerDown={gripDown(it, "bottom", d, sm0, sm0 + dur0)} onPointerMove={gripMove} onPointerUp={gripUp(true)} onPointerCancel={gripUp(false)} />}
                    </button>
                  );
                })}
                {draft?.day === i && draft.moved && (() => {
                  const [lo, hi] = range(i, draft.a, draft.b);
                  return <div className="blk draft" style={{ top: (lo - H0 * 60) * PPM, height: (hi - lo) * PPM - 2 }} />;
                })()}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
