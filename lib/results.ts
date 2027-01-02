export type CampaignType = "messages" | "reach" | "visit" | "engagement" | "leads" | "thruplay" | "sales" | "msg_sales" | "other";
/* "sales" = purchases on the website. "msg_sales" = a messages campaign optimised for purchases: saved as "messages" (its conversations still count
   in the plan, the decision and the CRM page) with its purchases beside them, and shown by its purchases. */

/** نوع الحملة يُكتشف من optimization_goal للمجموعات — لا من الاسم */
export function typeFromGoal(goal?: string | null): CampaignType {
  const g = (goal || "").toUpperCase();
  if (g === "CONVERSATIONS" || g === "MESSAGING_PURCHASE_CONVERSION" || g === "MESSAGING_APPOINTMENT_CONVERSION") return "messages";
  if (g === "REACH" || g === "IMPRESSIONS" || g === "AD_RECALL_LIFT") return "reach";
  if (g === "VISIT_INSTAGRAM_PROFILE" || g === "PROFILE_VISIT" || g === "INSTAGRAM_PROFILE_VISIT" || g === "PROFILE_AND_PAGE_ENGAGEMENT") return "visit";
  if (g === "LEAD_GENERATION" || g === "QUALITY_LEAD" || g === "QUALITY_CALL") return "leads";
  if (g === "THRUPLAY" || g === "VIDEO_VIEWS") return "thruplay";
  if (g === "POST_ENGAGEMENT" || g === "ENGAGED_USERS" || g === "PAGE_LIKES") return "engagement";
  return "other";
}

/** Campaigns optimised for a website event: the campaign objective says which one */
export function typeFromObjective(goal: string | null | undefined, objective: string | null | undefined): CampaignType {
  const g = (goal || "").toUpperCase(), o = (objective || "").toUpperCase();
  if (o === "OUTCOME_LEADS" || o === "LEAD_GENERATION") return "leads";
  if (o === "VIDEO_VIEWS") return "thruplay";
  if ((g === "OFFSITE_CONVERSIONS" || g === "VALUE") && (o === "OUTCOME_SALES" || o === "CONVERSIONS" || o === "PRODUCT_CATALOG_SALES")) return "sales";
  return "other";
}

/** The type a campaign is shown by */
export const viewType = (k: { type: CampaignType; optimization_goal?: string | null }): CampaignType =>
  (k.type === "messages" && (k.optimization_goal || "").toUpperCase() === "MESSAGING_PURCHASE_CONVERSION" ? "msg_sales" : k.type);
/** The result of a saved row for the type it is shown by */
export const shownResult = (view: CampaignType, r: { results?: unknown; purchases?: unknown } | null | undefined): number => Number(view === "msg_sales" ? r?.purchases : r?.results) || 0;

/** Saved rows with `results` already the number their campaign is shown by */
export function asShown<T extends { entity_id: string; results?: unknown; purchases?: unknown }>(rows: T[] | null | undefined, camps: { id: string; type: CampaignType; optimization_goal?: string | null }[] | null | undefined): T[] {
  const v = new Map((camps || []).map((k) => [k.id, viewType(k)]));
  return (rows || []).map((r) => (v.get(r.entity_id) === "msg_sales" ? { ...r, results: shownResult("msg_sales", r) } : r));
}

type Row = { results?: { indicator?: string; values?: { value?: string }[] }[]; actions?: { action_type: string; value: string }[]; reach?: string; instagram_profile_visits?: string; instagram_profile_follow?: string; video_thruplay_watched_actions?: { action_type: string; value: string }[] };

const pick = (row: Row, types: string[]) => {
  for (const t of types) {
    const a = row.actions?.find((x) => x.action_type === t);
    if (a) return Number(a.value) || 0;
  }
  return 0;
};

/** نتيجة صف إحصائيات حسب نوع الحملة (رقم واحد بنوعه، لا يُجمع مع نوع آخر) */
export function resultFor(type: CampaignType, row: Row): number {
  switch (type) {
    case "messages":
      return pick(row, ["onsite_conversion.messaging_conversation_started_7d"]);
    case "reach":
      return Number(row.reach) || 0;
    case "visit": {
      // Facebook Page visits: Meta reports this result only in the `results` field (indicator page_visit_view), not in actions.
      // It comes first: a campaign can also carry a few Instagram profile visits that must not replace it.
      const pv = row.results?.find((x) => /page_visit/i.test(String(x.indicator)));
      if (pv) {
        const n = Number(pv.values?.[0]?.value) || 0;
        if (n) return n;
      }
      // حقل مستقل في Insights (ليس ضمن actions)
      const direct = Number(row.instagram_profile_visits);
      if (direct) return direct;
      const exact = pick(row, ["instagram_profile_visits", "instagram_profile_visit", "profile_visit", "profile_visits"]);
      if (exact) return exact;
      const rv = row.results?.find((x) => /profile_visit/i.test(String(x.indicator)));
      if (rv) return Number(rv.values?.[0]?.value) || 0;
      // احتياط: أي action_type يحتوي profile_visit
      const fuzzy = row.actions?.find((x) => /profile[_ ]?visit/i.test(x.action_type));
      return fuzzy ? Number(fuzzy.value) || 0 : 0;
    }
    case "engagement":
      return pick(row, ["post_engagement"]);
    case "leads":
      return leadsOf(row);
    case "thruplay":
      return Number(row.video_thruplay_watched_actions?.[0]?.value) || 0;
    case "sales":
      return purchaseResult(row) ?? pick(row, ["offsite_conversion.fb_pixel_purchase", "onsite_web_purchase", "omni_purchase", "purchase"]);
    case "msg_sales": {
      const r = purchaseResult(row) ?? pick(row, ["onsite_conversion.purchase", "onsite_conversion.messaging_purchase"]);
      if (r) return r;
      const any = (row.actions || []).filter((a) => /onsite_conversion.*purchase/i.test(a.action_type)).map((a) => Number(a.value) || 0);
      return any.length ? Math.max(...any) : 0;
    }
    default:
      return 0;
  }
}

/** Meta's own result when it is a purchase (the number Ads Manager shows). null: the row has none. */
function purchaseResult(row: Row): number | null {
  const r = row.results?.find((x) => /purchase/i.test(String(x.indicator)) && x.values?.length);
  return r ? Number(r.values![0].value) || 0 : null;
}

export const TYPE_LABEL: Record<CampaignType, string> = {
  messages: "Messages", reach: "Reach", visit: "Visit", engagement: "Engagement", leads: "Leads", thruplay: "ThruPlay", sales: "Website sales", msg_sales: "Message sales", other: "Other",
};

/** تكلفة النتيجة بصيغة Ads Manager: Reach لكل 1000 شخص، والباقي لكل نتيجة (3 خانات إذا أقل من 0.01) */
export function formatCpr(type: CampaignType, spend: number, results: number): string {
  if (!results || results <= 0 || type === "other") return "—";
  if (type === "reach") return "$" + ((spend / results) * 1000).toFixed(2) + " /1K";
  const v = spend / results;
  return "$" + (v < 0.01 ? v.toFixed(3) : v.toFixed(2));
}

/** قيمة CPR رقمية (للرسم والمقارنة): Reach لكل 1000 */
export function cprValue(type: CampaignType, spend: number, results: number): number | null {
  if (!results || results <= 0 || type === "other") return null;
  return type === "reach" ? (spend / results) * 1000 : spend / results;
}

/**
 * Meta leads: نتيجة Lead التي تسجّلها Meta نفسها — نماذج العملاء، وكذلك العملاء المحتملون
 * الذين تكتشفهم Meta داخل المحادثات (رسائل). لا تُجمع أنواعها معاً (تفادي العدّ المزدوج):
 * نأخذ النوع المعروف أولاً، وإلا أكبر قيمة بين أي action_type يحوي "lead".
 */
export function leadsOf(row: Row): number {
  const known = pick(row, ["onsite_conversion.lead_grouped", "lead", "onsite_conversion.messaging_lead", "offsite_conversion.fb_pixel_lead"]);
  if (known) return known;
  const any = (row.actions || []).filter((a) => /lead/i.test(a.action_type)).map((a) => Number(a.value) || 0);
  return any.length ? Math.max(...any) : 0;
}

/** Page likes (the "like" action) */
export function likesOf(row: Row): number {
  return pick(row, ["like"]);
}

/** Instagram follows attributed to the ads (Ads Manager "Instagram follows") */
export function followsOf(row: Row): number {
  const direct = Number(row.instagram_profile_follow);
  if (direct > 0) return direct;
  const known = pick(row, ["follow", "onsite_conversion.follow", "instagram_profile_follow"]);
  if (known) return known;
  const any = (row.actions || []).filter((a) => /follow/i.test(a.action_type)).map((a) => Number(a.value) || 0);
  return any.length ? Math.max(...any) : 0;
}
