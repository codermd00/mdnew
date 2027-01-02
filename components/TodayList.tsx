"use client";
import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { hideTask } from "@/app/(app)/clients/plan-actions";

export type TodayRow = { key: string; clientId: string; client: string; kind: string; prio: 1 | 2 | 3; tone: "bad" | "warn"; title: string; detail: string; href: string; more: string[]; star: boolean; size: number };

/** One line per client. Opening it goes straight to the right step; ✓ hides it until tomorrow. */
export default function TodayList({ rows }: { rows: TodayRow[] }) {
  const router = useRouter();
  const [gone, setGone] = useState<string[]>([]);
  const [err, setErr] = useState("");
  const [, start] = useTransition();
  const shown = rows.filter((r) => !gone.includes(r.key + r.kind));
  const hide = (r: TodayRow) => { setErr(""); setGone((g) => [...g, r.key + r.kind]); start(async () => { const x = await hideTask(r.clientId, r.kind); if (x.ok) router.refresh(); else { setErr(x.message); setGone((g) => g.filter((k) => k !== r.key + r.kind)); } }); };
  const group = (title: string, list: TodayRow[]) => list.length > 0 && (
    <div className="panel tl">
      <h3>{title} · {list.length}</h3>
      {list.map((r) => (
        <div className="tr" key={r.key}>
          <i className={r.tone} />
          <Link href={r.href}>
            <b className="who">{r.star && <span style={{ color: "var(--orange)" }}>★ </span>}{r.client || "Task"}</b>
            <span><b>{r.title}</b><small className="ar" dir="rtl">{r.detail}</small>{r.more.length > 0 && <small>Next: {r.more[0]}{r.more.length > 1 ? ` +${r.more.length - 1}` : ""}</small>}</span>
          </Link>
          {r.clientId && <button className="ib" title="Done for today" aria-label={`Done for today: ${r.client}`} onClick={() => hide(r)}>✓</button>}
        </div>
      ))}
    </div>
  );
  return (
    <div className="col">
      {err && <div className="msg err">{err}</div>}
      {shown.length === 0 && <div className="panel empty"><b>All done for today</b></div>}
      {group("Do first", shown.filter((r) => r.prio < 3))}
      {group("Then", shown.filter((r) => r.prio === 3))}
    </div>
  );
}
