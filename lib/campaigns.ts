// Campaigns of one client for one period, with progress and diagnosis (server side). Types are shared with the screens.
import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAll } from "./fetchall";
import { addDays } from "./dates";
import { campaignStart, computeProgress, previousPeriod, type Progress } from "./progress";
import { cprValue, shownResult, viewType, type CampaignType } from "./results";
import { diagnose, type Finding } from "./diagnose";
import { resolveGoal } from "./auto-goal";

export type CampaignDTO = {
  id: string; name: string; type: CampaignType; status: string;
  spend: number; result: number; cpr: number | null; prevCpr: number | null;
  goalTarget: number | null; goalBudget: number | null; progress: Progress;
  prevSpend: number; prevResult: number; findings: Finding[]; leads: number; messages: number | null;
  impressions: number; clicks: number; reach: number; follows: number; likes: number;
};
export type AdSetDTO = { id: string; campaignId: string; name: string; effectiveStatus: string; spend: number; results: number; impressions: number; clicks: number; reach: number; follows: number; likes: number };
export type BreakdownRow = {
  level: "campaign" | "adset"; entityId: string; dimension: string; key: string;
  spend: number; impressions: number; clicks: number; reach: number; results: number; leads: number; follows: number; dateTo?: string;
};
export type DailyRow = { campaignId: string; day: string; spend: number; results: number };

const n = (v: unknown) => Number(v) || 0;

/** `start`/`end` are the shown period (the current one or an archived one); `now` is the last day that counts in it. */
export async function loadCampaigns(sb: SupabaseClient, c: { id: string; alert_limits: Record<string, number> | null }, start: string | null, end: string | null, now: string, archived: boolean): Promise<{ campaigns: CampaignDTO[]; adsets: AdSetDTO[]; daily: DailyRow[] }> {
  const [{ data: camps }, { data: sets }, { data: thr }] = await Promise.all([
    sb.from("campaigns").select("*").eq("client_id", c.id),
    sb.from("ad_sets").select("id,campaign_id,name,effective_status").eq("client_id", c.id),
    sb.from("settings").select("value").eq("key", "late_threshold"),
  ]);
  const threshold = n((thr as any[])?.[0]?.value) || 95;
  const ids = ((camps as any[]) || []).map((k) => k.id), setIds = ((sets as any[]) || []).map((a) => a.id);
  if (!ids.length) return { campaigns: [], adsets: [], daily: [] };
  const prev = start && end ? previousPeriod(start, end) : null;
  const newest = async (level: string, from: string, list: string[]) => {
    const rows = await fetchAll<any>((a, b) => sb.from("insights_range").select("*").eq("level", level).eq("date_from", from).in("entity_id", list).order("synced_at", { ascending: false }).order("id", { ascending: false }).range(a, b) as any);
    const m = new Map<string, any>();
    for (const r of rows) if (!m.has(r.entity_id)) m.set(r.entity_id, r);
    return m;
  };
  const none = new Map<string, any>();
  const [cur, before, setRows, goals, daily] = await Promise.all([
    start ? newest("campaign", start, ids) : none,
    prev ? newest("campaign", prev.from, ids) : none,
    start && setIds.length ? newest("adset", start, setIds) : none,
    start ? sb.from("campaign_goals").select("campaign_id,budget,target").eq("period_start", start).in("campaign_id", ids).then((r: any) => (r.data || []) as any[]) : ([] as any[]),
    fetchAll<any>((a, b) => sb.from("insights_daily").select("entity_id,day,spend,results,purchases,impressions,clicks,leads").eq("client_id", c.id).eq("level", "campaign")
      .gte("day", start || addDays(now, -45)).lte("day", archived && end ? end : "9999-12-31").order("day").order("id").range(a, b) as any),
  ]);

  // shown by its purchases only when they were counted for this period
  const typeOf = new Map<string, CampaignType>(((camps as any[]) || []).map((k) => { const v = viewType(k); return [k.id, v === "msg_sales" && cur.get(k.id)?.purchases == null ? k.type : v]; }));
  const adsets: AdSetDTO[] = ((sets as any[]) || []).map((a) => {
    const r = setRows.get(a.id) || {};
    return { id: a.id, campaignId: a.campaign_id, name: a.name, effectiveStatus: a.effective_status || "", spend: n(r.spend), results: shownResult(typeOf.get(a.campaign_id) || "other", r), impressions: n(r.impressions), clicks: n(r.clicks), reach: n(r.reach), follows: n(r.follows), likes: n(r.likes) };
  });
  const campaigns = ((camps as any[]) || []).map((k): CampaignDTO => {
    const type = typeOf.get(k.id)!, r = cur.get(k.id), pr = type === "msg_sales" && before.get(k.id)?.purchases == null ? undefined : before.get(k.id), limit = n(c.alert_limits?.[type]) || null, status = k.effective_status || k.status || "";
    const g = resolveGoal(goals.find((x) => x.campaign_id === k.id), r?.auto_budget, type, limit);
    const spend = n(r?.spend), result = shownResult(type, r), cpr = cprValue(type, spend, result), prevCpr = pr ? cprValue(type, n(pr.spend), shownResult(type, pr)) : null;
    const progress = computeProgress({ type, periodStart: campaignStart(start, k.start_time, end), periodEnd: end, today: now, result, spend, goalTarget: g.target, goalBudget: g.budget, threshold });
    const own = daily.filter((d) => d.entity_id === k.id).map((d) => ({ day: d.day, spend: n(d.spend), results: shownResult(type, d), impressions: n(d.impressions), clicks: n(d.clicks) }));
    const findings = status && status !== "ACTIVE" ? [] : diagnose({
      type, effectiveStatus: status, spend, result, cpr, prevCpr, frequency: r?.frequency != null ? Number(r.frequency) : null, progress, goalBudget: g.budget, costLimit: limit,
      daily: own, adsets: adsets.filter((a) => a.campaignId === k.id).map((a) => ({ name: a.name, effectiveStatus: a.effectiveStatus, spend: a.spend, results: a.results })), periodStart: start, periodEnd: end, today: now,
    });
    return {
      id: k.id, name: k.name, type, status, spend, result, cpr, prevCpr, goalTarget: g.target, goalBudget: g.budget, progress, findings, prevSpend: n(pr?.spend), prevResult: shownResult(type, pr), messages: type === "msg_sales" ? n(r?.results) : null,
      leads: daily.filter((d) => d.entity_id === k.id).reduce((s, d) => s + n(d.leads), 0), impressions: n(r?.impressions), clicks: n(r?.clicks), reach: n(r?.reach), follows: n(r?.follows), likes: n(r?.likes),
    };
  }).filter((k) => k.spend > 0).sort((a, b) => b.spend - a.spend);
  return { campaigns, adsets, daily: daily.map((d) => ({ campaignId: d.entity_id, day: d.day, spend: n(d.spend), results: shownResult(typeOf.get(d.entity_id) || "other", d) })) };
}
