import { useState } from "react";
import { api } from "../api";

export default function AdminLogin({ onDone }: { onDone: () => void }) {
  const [password, setPassword] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr(""); setBusy(true);
    try {
      const r = await api.adminLogin(password);
      if (r.id && r.organizerToken) localStorage.setItem(`admin:${r.id}`, r.organizerToken);
      onDone();
    } catch (x) { setErr((x as Error).message); }
    setBusy(false);
  }

  return (
    <form className="card" onSubmit={submit}>
      <h1>Trang quản trị</h1>
      <label>Mật khẩu<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required autoFocus autoComplete="current-password" /></label>
      {err && <p className="error" role="alert">{err}</p>}
      <button className="primary" disabled={busy}>Đăng nhập</button>
    </form>
  );
}
