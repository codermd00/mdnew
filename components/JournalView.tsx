"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { saveJournalNote, writeNoteNow } from "@/app/(app)/tasks/journal-actions";

export type JCampaign = {
  id: string; name: string; type: string; label: string; running: boolean;
};

export type JEvent = { t: string; k: "plan" | "done" | "late" | "point" | "review"; note: string };

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WD = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const addDays = (s: string, n: number) => new Date(Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) + n * 864e5).toISOString().slice(0, 10);
const money = (n: number) => "$" + n.toLocaleString("en-US", { maximumFractionDigits: 2 });
const num = (n: number) => Math.round(n).toLocaleString("en-US");
const shiftMonth = (m: string, d: number) => { const t = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7) - 1 + d, 1)); return t.toISOString().slice(0, 7); };

export default function JournalView({ clientId, clientName, month, today, gridStart, gridEnd, campaigns, daily, notes: initialNotes, ai: initialAi, initialOpen, events, hasPlan }: {
  events: Record<string, JEvent[]>; hasPlan: boolean;
  ai: Record<string, string>;
  initialOpen?: string;
  clientId: string; clientName: string; month: string; today: string; gridStart: string; gridEnd: string;
  campaigns: JCampaign[]; daily: Record<string, Record<string, [number, number]>>; notes: Record<string, Record<string, string>>;
}) {
  const router = useRouter();
  const [notes, setNotes] = useState(initialNotes);
  const [ai, setAi] = useState(initialAi);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<string | null>(initialOpen || null);

  const days = useMemo(() => {
    const out: string[] = [];
    for (let d = gridStart; d <= gridEnd; d = addDays(d, 1)) out.push(d);
    return out;
  }, [gridStart, gridEnd]);
  const go = (m: string) => router.push(`/tasks?client=${clientId}&month=${m}`);

  async function writeAi(day: string) {
    setBusy(true);
    const r = await writeNoteNow(clientId);
    setBusy(false);
    if (r.ok) setAi((a) => ({ ...a, [day]: r.text })); else alert(r.text);
  }

  async function save(day: string, campId: string, body: string) {
    if ((notes[day]?.[campId] || "") === body.trim()) return;
    setNotes((n) => {
      const d = { ...(n[day] || {}) };
      if (body.trim()) d[campId] = body.trim(); else delete d[campId];
      return { ...n, [day]: d };
    });
    await saveJournalNote({ clientId, campaignId: campId, day, body });
  }

  // campaigns shown for a day: those that spent that day, the running ones from today on, and any that already has a note
  const listFor = (day: string) => campaigns.filter((k) => (daily[k.id]?.[day]?.[0] || 0) > 0 || (day >= today && k.running) || !!notes[day]?.[k.id]);

  const sel = open;
  const dt = sel ? new Date(sel + "T00:00:00Z") : null;
  return (
    <>
      <div className="topbar" style={{ marginBottom: 12 }}>
        <div><div className="h1" style={{ fontSize: 20 }}>{MONTHS[+month.slice(5, 7) - 1]} {month.slice(0, 4)}</div><div className="sub">{clientName}</div></div>
        <div style={{ display: "flex", gap: 6 }}>
          <button className="btn" onClick={() => go(shiftMonth(month, -1))}>‹</button>
          <button className="btn" onClick={() => go(today.slice(0, 7))}>Today</button>
          <button className="btn" onClick={() => go(shiftMonth(month, 1))}>›</button>
        </div>
      </div>

      {!hasPlan && <div className="fnd warn" style={{ marginBottom: 12 }}><b>No plan for this period</b><div className="c"><Link href={`/clients/${clientId}`} style={{ color: "var(--blue2)", fontWeight: 600 }}>Enter the plan</Link> to see its fixed points and review days here.</div></div>}
      <div className="jr-wd">{WD.map((w) => <span key={w}>{w}</span>)}</div>
      <div className="jr-grid">
        {days.map((d) => {
          const n = Object.keys(notes[d] || {}).filter((x) => x !== "").length; // the monthly general note is not counted
          return (
            <button key={d} className={`jr-day ${d.slice(0, 7) !== month ? "out" : ""} ${d === today ? "today" : ""}`} onClick={() => setOpen(d)}>
              <span>{+d.slice(8, 10)}</span>
              {events[d] && <span className="jr-ev">{events[d].map((e, i) => <i key={i} className={e.k}>{e.t}</i>)}</span>}
              <span className="jr-meta">{ai[d] && <b className="jr-ai" title="AI note">✦</b>}{n > 0 && <i className="jr-dot">{n}</i>}</span>
            </button>
          );
        })}
      </div>

      {sel && dt && (
        <div className="overlay" onClick={() => setOpen(null)}>
          <div className="modal" style={{ width: 680, padding: 28 }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
              <h2 style={{ margin: 0 }}>{WD[(dt.getUTCDay() + 6) % 7]}, {dt.getUTCDate()} {MONTHS[dt.getUTCMonth()]} {dt.getUTCFullYear()}{sel === today ? " · Today" : ""}</h2>
              <button className="btn" onClick={() => setOpen(null)}>✕</button>
            </div>

            {events[sel] && <div style={{ marginBottom: 16 }}>{events[sel].map((e, i) => <div className="pt" key={i}><b className={`evt ${e.k}`}>{e.t}</b><span dir="auto">{e.note}</span></div>)}</div>}
            {(ai[sel] || sel === today) && (
              <div className="jr-aibox">
                <div className="jr-aih"><b>✦ Daily summary</b>{sel === today && <a onClick={() => !busy && writeAi(sel)}>{busy ? "Writing…" : ai[sel] ? "Rewrite" : "Write now"}</a>}</div>
                {ai[sel] && <div dir="auto" className="jr-ait">{ai[sel]}</div>}
              </div>
            )}

            <textarea key={month + "g"} rows={3} placeholder="General notes (same for every day of this month)" style={{ marginBottom: 16, borderRadius: 14, padding: 14 }}
              defaultValue={notes[month + "-01"]?.[""] || ""} onBlur={(e) => save(month + "-01", "", e.target.value)} />

            {listFor(sel).length === 0 && <div className="sub">No campaigns for this day</div>}
            <div style={{ display: "grid", gap: 16 }}>
              {listFor(sel).map((k) => {
                const v = daily[k.id]?.[sel];
                const spend = v ? v[0] : 0, res = v ? v[1] : 0;
                const cpr = res > 0 ? (k.type === "reach" ? (spend / res) * 1000 : spend / res) : null;
                return (
                  <div className="jr-card" key={k.id}>
                    <div className="jr-ch"><b>{k.name}</b><span className="chip sm mute">{k.label}</span></div>
                    <div className="jr-stats">
                      <div><span>Spent</span><b>{money(spend)}</b></div>
                      <div><span>Results</span><b>{num(res)}</b></div>
                      <div><span>Price</span><b>{cpr === null ? "—" : money(cpr)}</b></div>
                    </div>
                    <textarea key={sel + k.id} rows={4} placeholder="Notes" defaultValue={notes[sel]?.[k.id] || ""} onBlur={(e) => save(sel, k.id, e.target.value)} />
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
