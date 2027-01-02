import Link from "next/link";
import { createServerSupabase } from "@/lib/supabase/server";
import { addDays, todayStr } from "@/lib/dates";
import { loadModels } from "@/lib/plan-data";
import { clientTasks, dm, nextStep, stepHref } from "@/lib/plan";
import NewsStrip, { type NewsItem } from "@/components/NewsStrip";
import ContactDue, { type DueClient } from "@/components/ContactDue";
import DataHealth from "@/components/DataHealth";
import TodayList, { type TodayRow } from "@/components/TodayList";
import ClientPulse, { type PulseRow } from "@/components/ClientPulse";

export const dynamic = "force-dynamic";
const money = (n: number) => "$" + Math.round(n).toLocaleString("en-US");
const ago = (iso: string | null) => {
  if (!iso) return "Never";
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  return m < 1 ? "Now" : m < 60 ? `${m}m ago` : m < 1440 ? `${Math.round(m / 60)}h ago` : `${Math.round(m / 1440)}d ago`;
};
const WD = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export default async function OverviewPage() {
  const sb = createServerSupabase(), today = todayStr();
  const dayAgo = new Date(Date.now() - 86400000).toISOString();
  const head = (t: "ready" | "failed") => sb.from("posts").select("id", { count: "exact", head: true }).eq("status", t).eq("hidden", false);
  const [{ models, ready }, { data: clients }, { data: logs }, { data: hidden }, rdy, fld, { data: mine }] = await Promise.all([
    loadModels(sb),
    sb.from("clients").select("id,name,synced_at,contact_channel,contact_handle,contact_every,last_contact_at").order("name"),
    sb.from("sync_log").select("client_id,ok,detail").gte("created_at", dayAgo).order("created_at", { ascending: false }).limit(200),
    sb.from("task_hidden").select("client_id,kind").eq("day", today),
    head("ready"), head("failed"),
    sb.from("tasks").select("id,title,client_id,due_date").eq("status", "pending").lte("due_date", today).order("due_date").limit(20),
  ]);
  const cl = (clients as any[]) || [], nameOf = new Map(cl.map((c) => [c.id, c.name]));

  // sync health
  const failed = new Map<string, string>(), okSync = new Set<string>();
  for (const l of (logs as any[]) || []) if (l.client_id) { if (l.ok) okSync.add(l.client_id); else if (!failed.has(l.client_id)) failed.set(l.client_id, l.detail || ""); }
  const health = cl.map((c) => ({ name: c.name, ago: ago(c.synced_at), stale: !c.synced_at || Date.now() - Date.parse(c.synced_at) > 3600000, error: failed.has(c.id) && !okSync.has(c.id) ? (failed.get(c.id) || "Sync failed").slice(0, 90) : "" }));

  // one line per client: its most important task first, the rest counted behind it
  const off = new Set(((hidden as any[]) || []).map((h) => h.client_id + h.kind));
  const rows: TodayRow[] = [];
  for (const m of models) {
    const t = clientTasks(m).filter((x) => !off.has(x.clientId + x.kind));
    if (!t.length) continue;
    rows.push({ key: m.c.id, clientId: m.c.id, client: m.c.name, kind: t[0].kind, prio: t[0].prio, tone: t[0].tone, title: t[0].title, detail: t[0].detail, href: stepHref(m.c.id, t[0].step), more: t.slice(1).map((x) => x.title), star: !!m.c.priority, size: m.budget });
  }
  for (const t of (mine as any[]) || []) rows.push({ key: "t" + t.id, clientId: "", client: nameOf.get(t.client_id) || "", kind: "", prio: 2, tone: "warn", title: t.title, detail: "", href: `/tasks?tab=tasks${t.client_id ? `&client=${t.client_id}` : ""}`, more: [], star: false, size: 0 });
  rows.sort((a, b) => a.prio - b.prio || Number(b.star) - Number(a.star) || (a.tone === b.tone ? 0 : a.tone === "bad" ? -1 : 1) || b.size - a.size);

  const due: DueClient[] = cl.filter((c) => Number(c.contact_every) > 0).map((c) => {
    const days = c.last_contact_at ? Math.floor((Date.now() - Date.parse(c.last_contact_at)) / 864e5) : null;
    const h = String(c.contact_handle || "").trim().replace(/^@/, ""), digits = h.replace(/[^\d]/g, "");
    const link = !h ? "" : c.contact_channel === "whatsapp" ? (digits ? `https://wa.me/${digits}` : "") : c.contact_channel === "telegram" ? (/^\+?\d{6,}$/.test(h) ? `https://t.me/+${digits}` : `https://t.me/${h}`) : "";
    return { id: c.id, name: c.name, link, channel: c.contact_channel || "", days, every: Number(c.contact_every) };
  }).filter((x) => x.days === null || x.days >= x.every).sort((a, b) => (b.days ?? 1e9) - (a.days ?? 1e9));

  const news: NewsItem[] = [];
  const add = (n: number | null | undefined, one: string, many: string, tone: NewsItem["tone"], href: string) => { if (n && n > 0) news.push({ text: `${n} ${n === 1 ? one : many}`, tone, href }); };
  add(fld.count, "failed post", "failed posts", "bad", "/content?tab=failed");
  add(rdy.count, "post ready, not promoted", "posts ready, not promoted", "mute", "/content");

  const open = models.filter((m) => !m.ended && !m.noPeriod), urgent = rows.filter((r) => r.tone === "bad").length;
  // two lists that lead to an action: accounts Meta may stop, and periods to renew
  const PAY: Record<string, string> = { unsettled: "Unpaid balance", grace_period: "Pay soon", disabled: "Disabled" };
  const pay = models.filter((m) => PAY[String(m.c.account_status || "")]).sort((a, b) => Number(a.ended || a.noPeriod) - Number(b.ended || b.noPeriod) || a.c.name.localeCompare(b.c.name));
  const ending = open.filter((m) => m.end <= addDays(today, 7)).sort((a, b) => (a.end < b.end ? -1 : 1));
  const pulse: PulseRow[] = models.map((m) => ({ id: m.c.id, name: m.c.name, light: m.light, star: !!m.c.priority, pct: m.budget ? Math.min(100, (m.spent / m.budget) * 100) : 0, time: m.len && !m.noPeriod ? Math.min(100, (m.dayNo / m.len) * 100) : 0, sub: m.noPeriod ? "No period" : m.ended ? "Ended" : `${money(m.spent)} / ${money(m.budget)} · ${m.left}d left`, ended: m.ended || m.noPeriod, href: stepHref(m.c.id, nextStep(m)) }));

  return (
    <>
      <div className="topbar" style={{ marginBottom: 14 }}>
        <div><div className="h1">Overview</div><div className="sub">{WD[new Date(today + "T00:00:00Z").getUTCDay()]}, {today}</div></div>
        <DataHealth status={health.some((r) => r.error) ? "bad" : health.some((r) => r.stale) ? "warn" : "ok"} rows={health} />
      </div>
      {!ready && <div className="fnd bad" style={{ marginBottom: 12 }}><b>Run sql/030_plans.sql in Supabase</b><div className="c">Plans and decisions are not available until then.</div></div>}
      {cl.length === 0 ? (
        <div className="panel empty"><b>No clients yet</b><Link href="/clients" style={{ color: "var(--blue2)" }}>Add your first client</Link></div>
      ) : (
        <>
          <div className="kpis k4">
            <div className="kpi"><div className="l">Need action now</div><div className="v" style={urgent ? { color: "var(--red)" } : undefined}>{urgent}</div><div className="n">of {models.length} clients</div></div>
            <div className="kpi"><div className="l">Open periods</div><div className="v">{open.length}</div><div className="n">{models.length - open.length} ended</div></div>
            <div className="kpi"><div className="l">Payment problem</div><div className="v" style={pay.length ? { color: "var(--red)" } : undefined}>{pay.length}</div>
              <div className="n kl">{pay.length ? <>{pay.slice(0, 3).map((m) => <Link key={m.c.id} href={`/clients/${m.c.id}`}><span dir="auto">{m.c.name}</span><small>{PAY[String(m.c.account_status)]}</small></Link>)}{pay.length > 3 && <Link href="/clients"><small>+{pay.length - 3} more</small></Link>}</> : "All accounts are fine"}</div></div>
            <div className="kpi"><div className="l">Ending within 7 days</div><div className="v">{ending.length}</div>
              <div className="n kl">{ending.length ? <>{ending.slice(0, 3).map((m) => <Link key={m.c.id} href={`/performance?client=${m.c.id}&step=track`}><span dir="auto">{m.c.name}</span><small>{dm(m.end)}</small></Link>)}{ending.length > 3 && <Link href="/clients"><small>+{ending.length - 3} more</small></Link>}</> : "None"}</div></div>
          </div>
          {news.length > 0 && <NewsStrip items={news} />}
          <div className="pgrid">
            <TodayList rows={rows} />
            <div className="col"><ContactDue list={due} /><ClientPulse rows={pulse} /></div>
          </div>
        </>
      )}
    </>
  );
}
