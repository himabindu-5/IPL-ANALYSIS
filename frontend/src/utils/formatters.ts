export function formatDecimal(val: number | null | undefined, decimals = 2, fallback = '—'): string {
  if (val == null || Number.isNaN(Number(val))) return fallback;
  return Number(val).toFixed(decimals);
}

export function formatInt(val: number | null | undefined, fallback = '0'): string {
  if (val == null || Number.isNaN(Number(val))) return fallback;
  return Math.round(Number(val)).toLocaleString();
}

export function formatPercent(val: number | null | undefined, decimals = 2, fallback = '—'): string {
  if (val == null || Number.isNaN(Number(val))) return fallback;
  return `${Number(val).toFixed(decimals)}%`;
}

/**
 * Format raw legal balls into true cricket overs notation.
 * Examples: 17 -> "2.5", 18 -> "3.0", 40 -> "6.4", 47 -> "7.5".
 */
export function formatCricketOvers(legalBalls: number | null | undefined): string {
  if (legalBalls == null || Number.isNaN(Number(legalBalls)) || legalBalls < 0) return '0.0';
  const balls = Math.floor(Number(legalBalls));
  return `${Math.floor(balls / 6)}.${balls % 6}`;
}

export function formatCurrencyCr(val: number | null | undefined, fallback = '—'): string {
  if (val == null || Number.isNaN(Number(val))) return fallback;
  return `₹${Number(val).toFixed(2)} Cr`;
}
