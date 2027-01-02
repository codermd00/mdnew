// AI answers: Groq first (free tier, set GROQ_API_KEY), OpenRouter as the fallback (set OPENROUTER_API_KEY, needs credit).
// Models: GROQ_MODEL / AI_MODEL env variables override the defaults below.
const GROQ_DEFAULT = "openai/gpt-oss-120b"; // llama-3.3-70b-versatile was shut down by Groq on 2026-08-16
const OPENROUTER_DEFAULT = "anthropic/claude-sonnet-4.5";
const TIMEOUT_MS = 60000;

type R = { ok: boolean; text: string; model?: string };

async function chat(url: string, key: string, model: string, system: string, user: string, extra: Record<string, string> = {}): Promise<R> {
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json", ...extra },
      body: JSON.stringify({ model, max_tokens: 4000, temperature: 0.3, ...(model.startsWith("openai/gpt-oss") ? { reasoning_effort: "low" } : {}), messages: [{ role: "system", content: system }, { role: "user", content: user }] }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const j: any = await res.json().catch(() => ({}));
    const text = j?.choices?.[0]?.message?.content;
    if (res.ok && typeof text === "string" && text.trim()) return { ok: true, text: text.trim(), model };
    return { ok: false, text: `${model}: ${j?.error?.message || (res.ok ? "empty answer" : res.status)}`.slice(0, 300) };
  } catch (e: any) {
    return { ok: false, text: `${model}: ${e?.message || "request failed"}`.slice(0, 300) };
  }
}

export async function askAI(system: string, user: string): Promise<R> {
  const groq = process.env.GROQ_API_KEY, or = process.env.OPENROUTER_API_KEY;
  if (!groq && !or) return { ok: false, text: "Set GROQ_API_KEY (free) or OPENROUTER_API_KEY" };
  const errors: string[] = [];
  if (groq) {
    const r = await chat("https://api.groq.com/openai/v1/chat/completions", groq, (process.env.GROQ_MODEL || "").trim() || GROQ_DEFAULT, system, user);
    if (r.ok) return r;
    errors.push("Groq " + r.text);
  }
  if (or) {
    const r = await chat("https://openrouter.ai/api/v1/chat/completions", or, (process.env.AI_MODEL || "").trim() || OPENROUTER_DEFAULT, system, user, { "x-title": "Ads Dashboard" });
    if (r.ok) return r;
    errors.push("OpenRouter " + r.text);
  }
  return { ok: false, text: errors.join(" | ").slice(0, 400) };
}
