import { useEffect, useRef, useState } from "react";
import type { Details } from "../api";

interface Props {
  /** "respond": organizer's slot (Cóa / Khum, then a message); "own": a slot the guest proposed */
  variant: "respond" | "own" | "admin";
  /** admin variant: what the organizer can do */
  info?: string;
  onFinalize?: () => void;
  from: string;
  day: string;
  time: string;
  status: "pending" | "accepted" | "declined";
  comment?: string | null;
  /** what the organizer planned (shown to everyone; only the organizer edits it) */
  details?: Partial<Record<keyof Details, string | null>>;
  onSaveDetails?: (d: Details) => Promise<void>;
  onYes: () => void;
  onNo: () => void;
  onComment?: (text: string) => Promise<void>;
  onDelete?: () => void;
  onClose: () => void;
}

export default function SlotDialog({ variant, from, day, time, status, comment, onYes, onNo, onComment, onDelete, onClose, info, onFinalize, details, onSaveDetails }: Props) {
  const [confirmNo, setConfirmNo] = useState(false);
  const [changing, setChanging] = useState(false); // answered, but wants to answer again
  const [text, setText] = useState(comment ?? "");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [dt, setDt] = useState<Details>({ place: details?.place ?? "", activity: details?.activity ?? "", note: details?.note ?? "" });
  const [dtMsg, setDtMsg] = useState("");
  const first = useRef<HTMLButtonElement>(null);
  const asking = status === "pending" || changing;

  useEffect(() => { first.current?.focus(); }, [confirmNo, asking]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const answer = (yes: boolean) => {
    setConfirmNo(false); setChanging(false); setSent(false);
    (yes ? onYes : onNo)();
  };
  async function send(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErr("");
    try { await onComment!(text); setSent(true); } catch (x) { setErr((x as Error).message); }
    setBusy(false);
  }

  async function saveDetails(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErr(""); setDtMsg("");
    try { await onSaveDetails!(dt); setDtMsg("Đã lưu ✓"); } catch (x) { setErr((x as Error).message); }
    setBusy(false);
  }
  const facts = details && (details.place || details.activity || details.note) && (
    <dl className="facts">
      {details.activity && <><dt>🎈 Hoạt động</dt><dd>{details.activity}</dd></>}
      {details.place && <><dt>📍 Địa điểm</dt><dd>{details.place}</dd></>}
      {details.note && <><dt>📝 Ghi chú</dt><dd>{details.note}</dd></>}
    </dl>
  );

  return (
    <div className="backdrop" onClick={onClose}>
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="dlg-title" onClick={(e) => e.stopPropagation()}>
        <div className="eyebrow">{variant === "admin" ? "Khung giờ" : variant === "own" ? info ? "Giờ chị bận" : "Khung giờ chị đề xuất" : `Khung giờ ${from} đề xuất`}</div>
        <h2 id="dlg-title">{day}</h2>
        <div className="dlg-time">{time}</div>
        {variant === "admin" ? (
          <>
            <p>{info}</p>
            {onSaveDetails ? (
              <form className="comment details" onSubmit={saveDetails}>
                <label>🎈 Hoạt động<input value={dt.activity} maxLength={200} placeholder="Ăn tối, xem phim, cà phê…" onChange={(e) => { setDt({ ...dt, activity: e.target.value }); setDtMsg(""); }} /></label>
                <label>📍 Địa điểm<input value={dt.place} maxLength={200} placeholder="Tên quán / địa chỉ" onChange={(e) => { setDt({ ...dt, place: e.target.value }); setDtMsg(""); }} /></label>
                <label>📝 Ghi chú<textarea rows={2} value={dt.note} maxLength={500} onChange={(e) => { setDt({ ...dt, note: e.target.value }); setDtMsg(""); }} /></label>
                {err && <p className="error" role="alert">{err}</p>}
                {dtMsg && <p className="ok" role="status">{dtMsg}</p>}
                <button className="primary" disabled={busy}>Lưu chi tiết</button>
              </form>
            ) : facts}
            {comment && <blockquote className="said">{comment}</blockquote>}
            <div className="actions">
              {onFinalize && <button className="primary" onClick={onFinalize}>Chốt khung giờ này</button>}
              {onDelete && <button onClick={onDelete}>Xoá</button>}
              <button ref={first} onClick={onClose}>Đóng</button>
            </div>
          </>
        ) : variant === "own" ? (
          <>
            <p>{info ?? `Đây là giờ chị rảnh. ${from} sẽ xem và chốt một khung giờ phù hợp.`}</p>
            <div className="actions">
              <button ref={first} className="primary" onClick={onClose}>Đóng</button>
              <button onClick={onDelete}>Xoá khung giờ này</button>
            </div>
          </>
        ) : confirmNo ? (
          <div className="mini" role="alertdialog" aria-label="Xác nhận từ chối">
            <p>Chị chắc là khum đi hả?</p>
            <div className="actions">
              <button ref={first} onClick={() => answer(false)}>Khum thiệt</button>
              <button className="primary" onClick={() => answer(true)}>Khum thể từ chối</button>
            </div>
          </div>
        ) : asking ? (
          <>
            {facts}
            <p>Chị đi được khung giờ này không?</p>
            <div className="actions">
              <button ref={first} className="primary" onClick={() => answer(true)}>Cóa</button>
              <button onClick={() => setConfirmNo(true)}>Khum</button>
            </div>
          </>
        ) : (
          <>
            {facts}
            <p className="muted">
              {status === "accepted" ? "Chị đã đồng ý khung giờ này." : "Chị đã từ chối khung giờ này."}{" "}
              <button type="button" className="link" onClick={() => setChanging(true)}>Đổi câu trả lời</button>
            </p>
            <form className="comment" onSubmit={send}>
              <label>Lời nhắn cho {from} (không bắt buộc)
                <textarea value={text} onChange={(e) => { setText(e.target.value); setSent(false); }} maxLength={500} rows={3} />
              </label>
              {err && <p className="error" role="alert">{err}</p>}
              {sent && <p className="ok" role="status">Đã gửi lời nhắn ✓</p>}
              <div className="actions">
                <button className="primary" disabled={busy || text.trim() === (comment ?? "")}>Gửi lời nhắn</button>
                <button ref={first} type="button" onClick={onClose}>Đóng</button>
              </div>
            </form>
          </>
        )}
      </div>
    </div>
  );
}
