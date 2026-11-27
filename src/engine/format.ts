/**
 * Compact number formatting for counters, stack quantities, slot counts and
 * Energy prices.
 *
 * Values below 100K keep full grouping (`12,345`) so the early game reads
 * exactly as before; above that they compress to `K` / `M` / `B` / `T` / `Qa` …
 * so a Vault upgraded towards `Number.MAX_SAFE_INTEGER` still fits one row on a
 * 320 px portrait screen. Purely presentational: this module has no state and is
 * never called from the roll loop, a tick, or the save path.
 */
const COMPACT_UNITS = [
  '',
  'K',
  'M',
  'B',
  'T',
  'Qa',
  'Qi',
  'Sx',
  'Sp',
  'Oc',
  'No',
  'Dc',
] as const;
const COMPACT_THRESHOLD = 100_000;

function trimTrailingZeros(value: string): string {
  return value.includes('.') ? value.replace(/\.?0+$/, '') : value;
}

function getFractionDigits(scaled: number): number {
  const absolute = Math.abs(scaled);
  if (absolute < 10) {
    return 2;
  }
  return absolute < 100 ? 1 : 0;
}

/**
 * Renders `value` for the HUD, Vault rows and price chips. Non-finite input
 * (never expected — every counter is validated as a safe integer) degrades to
 * `0` instead of leaking `NaN` into the DOM.
 */
export function formatCompactNumber(value: number): string {
  if (!Number.isFinite(value)) {
    return '0';
  }

  const rounded = Math.trunc(value);
  const absolute = Math.abs(rounded);
  if (absolute < COMPACT_THRESHOLD) {
    return rounded.toLocaleString();
  }

  let exponent = Math.min(
    Math.floor(Math.log10(absolute) / 3),
    COMPACT_UNITS.length - 1,
  );
  let scaled = rounded / 1000 ** exponent;
  let body = trimTrailingZeros(scaled.toFixed(getFractionDigits(scaled)));

  // 999,999 would otherwise render as "1000K"; promote it to "1M" instead.
  if (Math.abs(Number(body)) >= 1000 && exponent + 1 < COMPACT_UNITS.length) {
    exponent += 1;
    scaled = rounded / 1000 ** exponent;
    body = trimTrailingZeros(scaled.toFixed(getFractionDigits(scaled)));
  }

  if (Math.abs(Number(body)) >= 1000) {
    return rounded.toExponential(2).replace('+', '');
  }

  return `${body}${COMPACT_UNITS[exponent]}`;
}

/**
 * Exact grouped form for `aria-label`s, headings and confirmation copy, where
 * the player needs the precise amount rather than an abbreviation.
 */
export function formatExactNumber(value: number): string {
  return Number.isFinite(value) ? Math.trunc(value).toLocaleString() : '0';
}
