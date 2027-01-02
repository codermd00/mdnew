import Link from "next/link";

export type StepKey = "track" | "decide" | "report";
const STEPS: [StepKey, string][] = [["track", "Track"], ["decide", "Decide"], ["report", "Report"]];

/** The three steps of following a client, on Performance */
export default function ClientSteps({ id, on, notes = {} }: { id: string; on: StepKey; notes?: Partial<Record<StepKey, string>> }) {
  return (
    <nav className="steps" aria-label="Performance steps">
      {STEPS.map(([k, t]) => (
        <Link key={k} href={`/performance?client=${id}&step=${k}`} className={k === on ? "on" : ""} aria-current={k === on ? "step" : undefined}>{t}{notes[k] && <small>{notes[k]}</small>}</Link>
      ))}
    </nav>
  );
}
