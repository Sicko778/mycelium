/** Named suffixes up to quintillion; anything bigger is shown as an exponent (1.23e21). */
const SUFFIXES = ['', 'K', 'M', 'B', 'T', 'Qa', 'Qi'];

/** 1234 → "1.23K". Small numbers keep up to `decimals` places; huge ones go scientific. */
export function fmt(n: number, decimals = 0): string {
  if (!Number.isFinite(n)) return n > 0 ? '∞' : '-∞';
  const sign = n < 0 ? '-' : '';
  const a = Math.abs(n);
  if (a < 1000) {
    const d = a > 0 && a < 1 && decimals === 0 ? 2 : decimals;
    return sign + trim(a.toFixed(d));
  }
  const tier = Math.floor(Math.log10(a) / 3);
  if (tier < SUFFIXES.length) {
    const scaled = a / 1000 ** tier;
    return sign + trim(scaled.toFixed(scaled < 10 ? 2 : scaled < 100 ? 1 : 0)) + SUFFIXES[tier];
  }
  return sign + a.toExponential(2).replace('e+', 'e');
}

/** Whole units: floors so you never see "3" when you own 2.97. */
export const fmtCount = (n: number) => (n < 1000 ? String(Math.floor(n + 1e-9)) : fmt(n));

export const fmtRate = (n: number) => `${n >= 0 ? '+' : ''}${fmt(n, Math.abs(n) < 10 ? 2 : 1)}/s`;

export function fmtTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '—';
  if (seconds < 60) return `${Math.ceil(seconds)}s`;
  const m = Math.floor(seconds / 60), h = Math.floor(m / 60), d = Math.floor(h / 24);
  if (d > 0) return `${d}d ${h % 24}h`;
  if (h > 0) return `${h}h ${m % 60}m`;
  return `${m}m ${Math.floor(seconds % 60)}s`;
}

function trim(s: string) {
  return s.includes('.') ? s.replace(/\.?0+$/, '') : s;
}
