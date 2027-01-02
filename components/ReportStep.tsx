"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { saveReport } from "@/app/(app)/clients/plan-actions";

const MARK = "\nالخطوة القادمة:\n";

export default function ReportStep({ clientId, text, internal, initialNote, saved, ended, whatsapp }: { clientId: string; text: string; internal: string; initialNote: string; saved: string; ended: boolean; whatsapp: string }) {
  const router = useRouter();
  const [note, setNote] = useState(initialNote);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const [mode, setMode] = useState<"client" | "internal">("client");
  const withNote = (t: string) => (note.trim() ? `${t}\n${MARK}${note.trim()}` : t);
  const full = withNote(mode === "client" ? text : internal);
  const copy = async () => {
    try { await navigator.clipboard.writeText(full); setMsg({ ok: true, text: "Copied" }); }
    catch { setMsg({ ok: false, text: "Copy was blocked: select the text and copy it" }); }
  };
  const save = () => start(async () => { const r = await saveReport({ clientId, note, body: withNote(internal) }); setMsg({ ok: r.ok, text: r.message }); if (r.ok) router.refresh(); });
  return (
    <div className="panel">
      <div className="hrow"><h3>Report</h3><div style={{ display: "flex", gap: 5 }}><button className={`btab ${mode === "client" ? "on" : ""}`} onClick={() => setMode("client")}>For the client</button><button className={`btab ${mode === "internal" ? "on" : ""}`} onClick={() => setMode("internal")}>For you</button></div>{saved && <span className="chip ok">Saved {saved}</span>}</div>
      <label className="f" style={{ margin: "8px 0 12px" }}>Next step or note<textarea rows={2} dir="auto" value={note} onChange={(e) => setNote(e.target.value)} /></label>
      <div className="rep" dir="rtl">{full}</div>
      <div className="acts" style={{ justifyContent: "flex-start", marginTop: 12, flexWrap: "wrap" }}>
        <button className="btn pri" onClick={copy}>Copy</button>
        {whatsapp && <a className="btn" href={`https://wa.me/${whatsapp}?text=${encodeURIComponent(full)}`} target="_blank" rel="noreferrer">Open in WhatsApp</a>}
        <button className="btn" onClick={save} disabled={pending}>{pending ? "…" : saved ? "Update saved report" : ended ? "Save and close period" : "Save"}</button>
        {msg && <span className={`msg ${msg.ok ? "" : "err"}`} style={{ margin: "auto 0" }}>{msg.text}</span>}
      </div>
    </div>
  );
}
