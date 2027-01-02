import { createServerSupabase } from "@/lib/supabase/server";
import ClientsGrid, { type ClientCard } from "@/components/ClientsGrid";
import { daysLeft } from "@/lib/dates";
import { loadModels } from "@/lib/plan-data";
import { GOALS } from "@/lib/plan";

export const dynamic = "force-dynamic";

export default async function ClientsPage() {
  const sb = createServerSupabase();
  const [{ data: clients }, { models }, { data: accts }] = await Promise.all([
    sb.from("clients").select("*").order("name"),
    loadModels(sb),
    sb.from("client_accounts").select("client_id,page_id,ig_user_id,ig_username").order("created_at"),
  ]);

  const cards: ClientCard[] = (clients || []).map((c: any) => {
    const m = models.find((x) => x.c.id === c.id);
    return {
      id: c.id, name: c.name, ig_username: c.ig_username, page_id: c.page_id, ig_user_id: c.ig_user_id, run_posts: c.run_posts !== false,
      branches: (accts || []).filter((a: any) => a.client_id === c.id).map((a: any) => ({ page_id: a.page_id || "", ig_user_id: a.ig_user_id || "", ig_username: a.ig_username || "" })),
      alert_messages: c.alert_limits?.messages != null ? String(c.alert_limits.messages) : "", alert_engagement: c.alert_limits?.engagement != null ? String(c.alert_limits.engagement) : "",
      alert_reach: c.alert_limits?.reach != null ? String(c.alert_limits.reach) : "", alert_visit: c.alert_limits?.visit != null ? String(c.alert_limits.visit) : "", alert_leads: c.alert_limits?.leads != null ? String(c.alert_limits.leads) : "", alert_thruplay: c.alert_limits?.thruplay != null ? String(c.alert_limits.thruplay) : "", alert_sales: c.alert_limits?.sales != null ? String(c.alert_limits.sales) : "", ad_account_id: c.ad_account_id,
      contact_channel: c.contact_channel || "", contact_handle: c.contact_handle || "", contact_every: c.contact_every ? String(c.contact_every) : "",
      period_start: c.period_start, period_end: c.period_end, budget: Number(c.budget) || 0,
      business_type: c.business_type, city: c.city, account_status: c.account_status,
      plan: !m || m.noPeriod ? "none" : m.ended ? "ended" : m.plan ? "saved" : "needed", goal: m?.plan && !m.ended ? GOALS.find(([k]) => k === m.plan!.goal)?.[1] || "" : "", videos: m?.plan && !m.ended ? m.plan.videos : null, posts: m?.plan && !m.ended ? m.plan.posts : null, daysLeft: daysLeft(c.period_end), synced_at: c.synced_at,
    };
  });
  return <ClientsGrid clients={cards} />;
}
