import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api";

export default function CreateEvent({ onCreated }: { onCreated?: () => void }) {
  const nav = useNavigate();
  const [title, setTitle] = useState("Ăn tối cùng nhau");
  const [location, setLocation] = useState("");
  const [me, setMe] = useState(() => localStorage.getItem("myName") ?? "");
  const [key, setKey] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr(""); setBusy(true);
    try {
      const r = await api.createEvent({ title, location, organizerName: me, adminKey: key });
      localStorage.setItem("myName", me);
      localStorage.setItem(`admin:${r.id}`, r.organizerToken);
      if (onCreated) onCreated(); else nav("/admin");
    } catch (x) { setErr((x as Error).message); setBusy(false); }
  }

  return (
    <form className="card" onSubmit={submit}>
      <h1>Rủ bạn đi ăn tối</h1>
      <p className="muted">Bạn tạo buổi hẹn, rồi đề xuất các khung giờ trên lịch. Bạn của bạn sẽ chọn một khung giờ, hoặc đề xuất giờ họ rảnh.</p>
      <label>Tên của bạn<input value={me} onChange={(e) => setMe(e.target.value)} maxLength={40} required /></label>
      <label>Tên buổi hẹn<input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={100} required /></label>
      <label>Địa điểm (tuỳ chọn)<input value={location} onChange={(e) => setLocation(e.target.value)} maxLength={200} /></label>
      <label>Mật khẩu quản trị<input type="password" value={key} onChange={(e) => setKey(e.target.value)} required autoComplete="current-password" /></label>
      {err && <p className="error">{err}</p>}
      <button className="primary" disabled={busy}>Tạo buổi hẹn</button>
    </form>
  );
}
