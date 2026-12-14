import { useEffect, useRef, useState } from "react";

interface Props {
  /** "respond": organizer's slot (Cóa / Khum, then a message); "own": a slot the guest proposed */
  variant: "respond" | "own";
  from: string;
  day: string;
  time: string;
  status: "pending" | "accepted" | "declined";
  comment?: string | null;
  onYes: () => void;
  onNo: () => void;
  onComment?: (text: string) => Promise<void>;
  onDelete?: () => void;
  onClose: () => void;
}

export default function SlotDialog({ variant, from, day, time, status, comment, onYes, onNo, onComment, onDelete, onClose }: Props) {
  const [confirmNo, setConfirmNo] = useState(false);
  const [changing, setChanging] = useState(false); // answered, but wants to answer again
  const [text, setText] = useState(comment ?? "");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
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

  return (
    <div className="backdrop" onClick={onClose}>
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="dlg-title" onClick={(e) => e.stopPropagation()}>
        <div className="eyebrow">{variant === "own" ? "Khung giờ chị đề xuất" : `Khung giờ ${from} đề xuất`}</div>
        <h2 id="dlg-title">{day}</h2>
        <div className="dlg-time">{time}</div>
        {variant === "own" ? (
          <>
            <p>Đây là giờ chị rảnh. {from} sẽ xem và chốt một khung giờ phù hợp.</p>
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
            <p>Chị đi được khung giờ này không?</p>
            <div className="actions">
              <button ref={first} className="primary" onClick={() => answer(true)}>Cóa</button>
              <button onClick={() => setConfirmNo(true)}>Khum</button>
            </div>
          </>
        ) : (
          <>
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
