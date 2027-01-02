import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createServerSupabase } from "@/lib/supabase/server";
import { addDays, maxDate, todayStr } from "@/lib/dates";
import { TYPE_LABEL, type CampaignType } from "@/lib/results";
import { loadClientModel, typicalCosts } from "@/lib/plan-data";
import { GOALS, type Model } from "@/lib/plan";
import { EditClientButton } from "@/components/ClientPageEdit";
import PlanStep from "@/components/PlanStep";

export const dynamic = "force-dynamic";
const money = (n: number) => "$" + n.toLocaleString("en-US", { maximumFractionDigits: Math.abs(n) < 100 ? 2 : 0 });
const ago = (iso: string | null) => {
  if (!iso) return "Never";
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  return m < 1 ? "Now" : m < 60 ? `${m}m ago` : m < 1440 ? `${Math.round(m / 60)}h ago` : `${Math.round(m / 1440)}d ago`;
};
const costText = (t: string, v: number | null) => (v === null ? "—" : "$" + (v < 0.001 ? v.toFixed(4) : v < 0.01 ? v.toFixed(3) : v.toFixed(2)) + (t === "reach" ? " /1K" : ""));

export default async function ClientPage({ params, searchParams }: { params: { id: string }; searchParams: { step?: string } }) {
  if (!/^[0-9a-f-]{36}$/i.test(params.id)) notFound();
  // these steps moved to Performance: old links keep working
  if (["track", "decide", "report"].includes(searchParams.step || "")) redirect(`/performance?client=${params.id}&step=${searchParams.step}`);
  const sb = createServerSupabase();
  const [{ data: c }, x, { data: accts }] = await Promise.all([
    sb.from("clients").select("*").eq("id", params.id).maybeSingle(), loadClientModel(sb, params.id),
    sb.from("client_accounts").select("page_id,ig_user_id,ig_username").eq("client_id", params.id).order("created_at"),
  ]);
  if (!c || !x) notFound();
  const { m, ready } = x;
  const lim = (t: string) => (c.alert_limits?.[t] != null ? String(c.alert_limits[t]) : "");
  const edit = {
    id: c.id, name: c.name, ig_username: c.ig_username || "", ad_account_id: c.ad_account_id || "", period_start: c.period_start || "", period_end: c.period_end || "", budget: String(c.budget || ""),
    business_type: c.business_type || "", city: c.city || "", page_id: c.page_id || "", ig_user_id: c.ig_user_id || "", run_posts: c.run_posts !== false,
    branches: (accts || []).map((a: any) => ({ page_id: a.page_id || "", ig_user_id: a.ig_user_id || "", ig_username: a.ig_username || "" })),
    alert_messages: lim("messages"), alert_engagement: lim("engagement"), alert_reach: lim("reach"), alert_visit: lim("visit"), alert_leads: lim("leads"), alert_thruplay: lim("thruplay"), alert_sales: lim("sales"),
    contact_channel: c.contact_channel || "", contact_handle: c.contact_handle || "", contact_every: c.contact_every ? String(c.contact_every) : "",
  };
  const acct = c.account_status === "active" ? "ok" : c.account_status ? "bad" : "warn";

  return (
    <>
      <Link href="/clients" className="back">← Clients</Link>
      <div className="topbar" style={{ marginBottom: 14 }}>
        <div><div className="h1">{c.name}</div><div className="sub">{m.noPeriod ? "No period set" : `${m.start} → ${m.end}`}{m.noPeriod ? "" : m.ended ? " · Ended" : m.future ? " · Not started" : ` · Day ${m.dayNo} of ${m.len}`}</div></div>
        <div className="hrow"><span className={`chip ${acct}`}>{({ active: "Live", unsettled: "Unpaid balance", disabled: "Disabled" } as Record<string, string>)[c.account_status] || String(c.account_status || "Not synced").replace(/_/g, " ")}</span><EditClientButton initial={edit} /><Link className="btn pri" href={`/performance?client=${c.id}`}>Open performance</Link></div>
      </div>
      {!ready && <div className="fnd bad" style={{ marginBottom: 14 }}><b>Run sql/030_plans.sql in Supabase</b><div className="c">Plans cannot be saved until then.</div></div>}
      <PlanPart m={m} c={c} accts={accts || []} typical={await typicalCosts(sb)} />
    </>
  );
}

function PlanPart({ m, c, accts, typical }: { m: Model; c: any; accts: any[]; typical: Awaited<ReturnType<typeof typicalCosts>> }) {
  const p = m.plan, today = todayStr(), isNew = !p || m.ended;
  const start = isNew ? (m.ended || m.noPeriod ? maxDate(today, m.noPeriod ? today : addDays(m.end, 1)) : m.start) : m.start;
  const end = isNew && (m.ended || m.noPeriod) ? addDays(start, (m.len >= 20 && m.len <= 40 && !m.noPeriod ? m.len : 30) - 1) : m.end;
  const t = m.target && m.prim === "messages" ? String(Math.round(m.target * 1000) / 1000) : "";
  const limits = Object.entries((c.alert_limits || {}) as Record<string, number>).filter(([, v]) => Number(v) > 0);
  const info: [string, string][] = [
    ["Ad account", c.ad_account_id ? `act_${c.ad_account_id}` : "—"],
    ["Instagram", [c.ig_username, ...accts.map((a: any) => a.ig_username)].filter(Boolean).map((u: any) => `@${u}`).join(" · ") || "—"],
    ["Business", [c.business_type, c.city].filter(Boolean).join(" · ") || "—"], ["Currency", c.currency || "—"], ["Posts fetching", c.run_posts ? "On" : "Off"], ["Last sync", ago(c.synced_at)],
    ...limits.map(([k, v]) => [`${TYPE_LABEL[k as CampaignType] || k} cost limit`, costText(k, Number(v))] as [string, string]),
  ];
  return (
    <>
      <PlanStep key={start + (p?.id || "")} isNew={isNew}
        initial={{
          client_id: c.id, period_start: start, period_end: end, budget: String(m.budget || ""), videos: p ? String(p.videos) : "", posts: p ? String(p.posts) : "", test_budget: String(p?.test_budget ?? 15),
          reach: isNew ? false : !!p?.reach, visit_budget: String(p?.visit_budget || ""), sales_budget: String(Number(p?.sales_budget) || ""), target_cost: t, target_engagement: c.alert_limits?.engagement ? String(c.alert_limits.engagement) : "", target_reach: c.alert_limits?.reach ? String(c.alert_limits.reach) : "", result_rate: String(Math.round(m.resultRate * 1000) / 10), review_day: m.reviewDay, goal: p?.goal || (m.hasOrders ? "orders" : "bookings"),
        }} typical={typical} />
      <div className="panel"><h3>Client details</h3><div className="kv2">{info.map(([l, v]) => <div className="kv" key={l}><span>{l}</span><b>{v}</b></div>)}</div></div>
    </>
  );
}
