"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { markContacted } from "@/app/(app)/overview/actions";

export type DueClient = { id: string; name: string; link: string; channel: string; days: number | null };

/** Clients not contacted for longer than their chosen number of days. "Chat" opens the conversation and counts as contacted. */
export default function ContactDue({ list }: { list: DueClient[] }) {
  const [pending, start] = useTransition();
  const router = useRouter();
  const [all, setAll] = useState(false);
  if (!list.length) return null;
  const done = (id: string) => start(async () => { await markContacted(id); router.refresh(); });
  return (
    <div className="panel">
      <h3 style={{ margin: "0 0 8px" }}>Contact · {list.length}</h3>
      {(all ? list : list.slice(0, 3)).map((c) => (
        <div key={c.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "6px 0", borderTop: "1px solid var(--border)" }}>
          <b style={{ flex: 1, minWidth: 0 }}>{c.name}</b>
          <span className="chip sm warn">{c.days === null ? "Never" : `${c.days}d`}</span>
          {c.link && (
            <a className="btn" href={c.link} target="_blank" rel="noreferrer" onClick={() => done(c.id)}>{c.channel === "telegram" ? "Telegram" : "WhatsApp"}</a>
          )}
          <button className="btn" disabled={pending} title="Mark as contacted" onClick={() => done(c.id)}>✓</button>
        </div>
      ))}
      {list.length > 3 && <button className="btn" style={{ width: "100%", justifyContent: "center", marginTop: 8 }} onClick={() => setAll(!all)}>{all ? "Show less" : `Show all ${list.length}`}</button>}
    </div>
  );
}
