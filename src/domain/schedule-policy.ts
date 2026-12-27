// Pure schedule policy helpers (unit-tested). The Gateway remains the authority on cron syntax.
/** Smallest gap between runs for minute-level cron forms; null when not determinable cheaply. */
export function cronMinIntervalMs(expr: string): number | null {
  const [min, hour] = expr.trim().split(/\s+/);
  if (hour !== "*" && !/^\*\/\d+$/.test(hour)) {
    // Fixed hour(s): gaps are at least within-hour gaps of the minute field.
    if (!min.includes(",") && !min.includes("*") && !min.includes("-") && !hour.includes(",") && !hour.includes("-")) return null;
  }
  if (min === "*" || min.includes("-")) return 60_000;
  const step = /^\*\/(\d+)$/.exec(min);
  if (step) return Number(step[1]) * 60_000;
  if (min.includes(",")) {
    const v = min.split(",").map(Number).filter((n) => Number.isInteger(n)).sort((a, b) => a - b);
    if (v.length < 2) return null;
    let gap = 60 - v[v.length - 1] + v[0];
    for (let i = 1; i < v.length; i++) gap = Math.min(gap, v[i] - v[i - 1]);
    return gap * 60_000;
  }
  return null;
}

