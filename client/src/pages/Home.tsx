import { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import AdminLogin from "./AdminLogin";
import CreateEvent from "./CreateEvent";
import EventPage from "./EventPage";

/** "/" is the invitation (latest event); "/admin" manages it, or creates the first one. */
export default function Home({ admin = false }: { admin?: boolean }) {
  const [id, setId] = useState<string | null | undefined>(undefined);
  const [, setLogins] = useState(0); // re-render after logging in
  const [err, setErr] = useState("");
  const load = useCallback(() => { api.current().then((r) => setId(r.id)).catch((x: Error) => setErr(x.message)); }, []);
  useEffect(load, [load]);

  if (err) return <div className="card error">{err}</div>;
  if (id === undefined) return <div className="card">Đang tải…</div>;
  if (id === null) {
    return admin ? <CreateEvent onCreated={load} /> : <div className="card">Chưa có lời mời nào. Bạn quay lại sau nhé.</div>;
  }
  if (admin && !localStorage.getItem(`admin:${id}`)) return <AdminLogin onDone={() => { setLogins((n) => n + 1); load(); }} />;
  return <EventPage key={id} eventId={id} mode={admin ? "admin" : undefined} />;
}
