import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays, todayStr } from "./dates";
import { fetchAll } from "./fetchall";
import { cprValue, type CampaignType } from "./results";
import { buildModel, type Daily, type Model, type Past, type Plan, type PlanClient, type Report, type Review, type TypeTotal } from "./plan";

const TZ = process.env.APP_TIMEZONE || "Asia/Baghdad";
const dayOf = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date(iso));
const n = (v: unknown) => Number(v) || 0;

/** Loads what the workspace needs for every client (or one) and builds the models. `ready` is false until sql/030_plans.sql has run. */
export async function loadModels(sb: SupabaseClient, clientId?: string): Promise<{ models: Model[]; ready: boolean }> {
  const today = todayStr(), from = addDays(today, clientId ? -100 : -75);
  const one = <T,>(q: T, col = "client_id"): T => (clientId ? (q as any).eq(col, clientId) : q);
  const [{ data: clients }, daily, orders, plans, reviews, reports, camps] = await Promise.all([
    sb.from("clients").select("id,name,period_start,period_end,budget,account_status,alert_limits,run_posts,priority").order("name"),
    fetchAll<any>((a, b) => one(sb.from("insights_daily").select("client_id,entity_id,result_type,day,spend,results,impressions,clicks").eq("level", "campaign").gte("day", from)).order("id").range(a, b) as any),
    fetchAll<any>((a, b) => one(sb.from("crm_orders_daily").select("client_id,day,n").gte("day", from)).order("client_id").order("day").range(a, b) as any),
    one(sb.from("client_plans").select("*")),
    one(sb.from("client_reviews").select("*").gte("due", addDays(today, -200))),
    one(sb.from("client_reports").select("*")),
    fetchAll<any>((a, b) => one(sb.from("campaigns").select("id,client_id,effective_status,status,stop_time")).order("id").range(a, b) as any),
  ]);
  const group = <T extends { client_id: string }>(rows: T[]) => { const m = new Map<string, T[]>(); for (const r of rows) { const a = m.get(r.client_id); if (a) a.push(r); else m.set(r.client_id, [r]); } return m; };
  const gd = group(daily), go = group(orders), gc = group(camps);
  const models = ((clients as any[]) || []).map((c, index) => {
    if (clientId && c.id !== clientId) return null;
    const pc: PlanClient = {
      ...c, budget: n(c.budget), run_posts: !!c.run_posts,
      camps: Object.fromEntries((gc.get(c.id) || []).map((k: any) => [k.id, { on: (k.effective_status || k.status || "ACTIVE") === "ACTIVE", stop: k.stop_time ? dayOf(k.stop_time) : null }])),
      daily: (gd.get(c.id) || []).map((r: any): Daily => ({ id: r.entity_id, type: (r.result_type || "other") as CampaignType, day: r.day, spend: n(r.spend), results: n(r.results), impressions: n(r.impressions), clicks: n(r.clicks) })),
      orders: (go.get(c.id) || []).map((r: any) => ({ day: r.day, n: n(r.n) })),
    };
    return buildModel(pc, { plans: ((plans as any).data || []) as Plan[], reviews: ((reviews as any).data || []) as Review[], reports: ((reports as any).data || []) as Report[], today, index });
  }).filter(Boolean) as Model[];
  return { models, ready: !(plans as any).error };
}

/** One client, with the exact period totals Meta reports (reach is not a sum of days) and the saved earlier periods. */
export async function loadClientModel(sb: SupabaseClient, clientId: string): Promise<{ m: Model; past: Past[]; ready: boolean } | null> {
  const [{ models, ready }, { data: camps }] = await Promise.all([loadModels(sb, clientId), sb.from("campaigns").select("id,type").eq("client_id", clientId)]);
  const first = models[0];
  if (!first) return null;
  const typeOf = new Map<string, CampaignType>(((camps as any[]) || []).map((k) => [k.id, k.type]));
  const ids = [...typeOf.keys()];
  if (!ids.length) return { m: first, past: [], ready };
  const rows = await fetchAll<any>((a, b) => sb.from("insights_range").select("entity_id,date_from,date_to,spend,results,synced_at").eq("level", "campaign").in("entity_id", ids)
    .gte("date_from", addDays(first.start, -215)).order("synced_at", { ascending: false }).order("id", { ascending: false }).range(a, b) as any);
  const latest = new Map<string, any>(); // newest row per campaign and period
  for (const r of rows) { const k = r.entity_id + r.date_from; if (!latest.has(k)) latest.set(k, r); }
  const sumFor = (from: string) => {
    const t: Partial<Record<CampaignType, TypeTotal>> = {}; let to = "", any = false;
    for (const r of latest.values()) if (r.date_from === from) { const k = typeOf.get(r.entity_id) || "other", x = (t[k] ||= { spend: 0, results: 0 }); x.spend += n(r.spend); x.results += n(r.results); any = true; if (r.date_to > to) to = r.date_to; }
    return { t, to, any };
  };
  const cur = sumFor(first.start);
  const m = cur.any && !first.noPeriod ? buildModel(first.c, { plans: first.plan ? [first.plan] : [], reviews: first.reviews, reports: first.report ? [first.report] : [], today: first.today, totals: cur.t, index: first.reviewDay }) : first;
  const past: Past[] = []; let edge = first.start;
  for (const from of [...new Set([...latest.values()].map((r) => r.date_from as string))].filter((d) => d < first.start).sort().reverse()) {
    const s = sumFor(from);
    if (s.to > edge || s.to < addDays(from, 9)) continue; // overlapping or broken periods are skipped (one shared day is allowed)
    const p = s.t[m.prim] || { spend: 0, results: 0 };
    past.push({ from, to: s.to, spend: Object.values(s.t).reduce((q, x) => q + x!.spend, 0), results: p.results, cost: cprValue(m.prim, p.spend, p.results) });
    edge = from;
    if (past.length === 6) break;
  }
  return { m, past, ready };
}

/** What a result costs across all clients (last 30 days): a starting point for a client with no history */
export async function typicalCosts(sb: SupabaseClient): Promise<Record<"messages" | "engagement" | "reach", number | null>> {
  const rows = await fetchAll<any>((a, b) => sb.from("insights_daily").select("result_type,spend,results").eq("level", "campaign").in("result_type", ["messages", "engagement", "reach"]).gte("day", addDays(todayStr(), -30)).order("id").range(a, b) as any);
  const of = (t: CampaignType) => { const r = rows.filter((x) => x.result_type === t); return cprValue(t, r.reduce((s, x) => s + n(x.spend), 0), r.reduce((s, x) => s + n(x.results), 0)); };
  return { messages: of("messages"), engagement: of("engagement"), reach: of("reach") };
}
