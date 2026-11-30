import { WEEKDAYS } from "./dates";

/** [2,2,2,2,2,2,1] → "Mon–Sat ×2 · Sun ×1";  [0,0,1,0,0,1,0] → "Wed, Sat" */
export function countsSummary(counts: number[]) {
  const runs: { from: number; to: number; n: number }[] = [];
  counts.forEach((n, i) => {
    const last = runs[runs.length - 1];
    if (n > 0 && last && last.n === n && last.to === i - 1) last.to = i;
    else if (n > 0) runs.push({ from: i, to: i, n });
  });
  if (!runs.length) return "Never";
  const label = (r: { from: number; to: number }) =>
    r.from === r.to ? WEEKDAYS[r.from] : `${WEEKDAYS[r.from]}–${WEEKDAYS[r.to]}`;
  if (runs.every((r) => r.n === 1)) {
    return runs.length === 1 && runs[0].from === 0 && runs[0].to === 6 ? "Every day" : runs.map(label).join(", ");
  }
  return runs.map((r) => `${label(r)} ×${r.n}`).join(" · ");
}
