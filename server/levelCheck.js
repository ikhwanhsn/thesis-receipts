/**
 * Pure price-vs-level logic for thesis receipts. Inputs are numbers and times only.
 */

/** @typedef {{ time: number; open: number|null; high: number|null; low: number|null; close: number|null }} Candle */

export const RESOLUTION_SECONDS = { 1: 60, 5: 300, 15: 900, 60: 3600, 240: 14_400, D: 86_400, W: 604_800 };

/** Which way price must move to hit a level, from the thesis side. */
export function levelDirection(side, kind) {
  if (kind === "wrongIf") return side === "long" ? "down" : "up";
  return side === "long" ? "up" : "down";
}

/** Snap a window outward to bar boundaries so identical requests share a stored receipt. */
export function alignWindow(fromTs, toTs, res) {
  const s = RESOLUTION_SECONDS[res];
  return { from: Math.floor(fromTs / s) * s, to: Math.ceil(toTs / s) * s };
}

/** One candle call, under ~600 bars; a daily/weekly close rule forces D/W. */
export function rangeResolution(spanSec, closeRule = null) {
  if (closeRule === "daily") return "D";
  if (closeRule === "weekly") return "W";
  if (spanSec <= 20 * 86_400) return "60";
  if (spanSec <= 100 * 86_400) return "240";
  return "D";
}

/**
 * @param {Candle[]} candles
 * @param {number} level
 * @param {"up"|"down"} direction
 * @param {"touch"|"close"} mode  touch = intrabar high/low; close = bar close (trader's wrongIfClose rule)
 */
export function checkLevel(candles, level, direction, mode) {
  const sorted = candles.filter((c) => Number.isFinite(c.time)).slice().sort((a, b) => a.time - b.time);
  const startPrice = sorted.find((c) => c.open != null)?.open ?? null;
  const beyondAtStart = startPrice != null && (direction === "up" ? startPrice >= level : startPrice <= level);

  let firstCrossAt = null;
  let firstCrossPrice = null;
  let extreme = null;
  for (const c of sorted) {
    const probe = mode === "close" ? c.close : direction === "up" ? c.high : c.low;
    const towards = direction === "up" ? (c.high ?? c.close) : (c.low ?? c.close);
    if (towards != null) {
      extreme = extreme == null ? towards : direction === "up" ? Math.max(extreme, towards) : Math.min(extreme, towards);
    }
    if (firstCrossAt == null && probe != null && (direction === "up" ? probe >= level : probe <= level)) {
      firstCrossAt = c.time;
      firstCrossPrice = probe;
    }
  }
  const missPct =
    extreme == null || level === 0
      ? null
      : Math.round((direction === "up" ? ((level - extreme) / level) * 100 : ((extreme - level) / level) * 100) * 100) / 100;

  return {
    level,
    direction,
    mode,
    crossed: firstCrossAt != null,
    firstCrossAt,
    firstCrossPrice,
    beyondAtStart,
    extremeTowardLevel: extreme,
    missPct,
    bars: sorted.length,
  };
}

/**
 * agrees | disagrees | mixed | unverifiable
 * - invalidated: wrong-if crossed -> agrees, not crossed -> disagrees.
 * - target_hit / played_out: target crossed -> agrees, not crossed -> disagrees, no target -> unverifiable.
 *   A wrong-if crossed before the target -> mixed.
 * - expired (faded): not judged; any level crossed -> mixed.
 * A check where price was already past the level at the start never counts.
 */
export function compareVerdict(reason, wrongIf, target) {
  const usable = (c) => (c && !c.beyondAtStart ? c : null);
  const w = usable(wrongIf);
  const t = usable(target);
  switch (reason) {
    case "invalidated":
      if (!w) return "unverifiable";
      if (!w.crossed) return "disagrees";
      return t?.crossed ? "mixed" : "agrees";
    case "target_hit":
    case "played_out":
      if (!t) return w?.crossed ? "mixed" : "unverifiable";
      if (!t.crossed) return "disagrees";
      return w?.crossed && w.firstCrossAt != null && t.firstCrossAt != null && w.firstCrossAt < t.firstCrossAt
        ? "mixed"
        : "agrees";
    case "expired":
      return w?.crossed || t?.crossed ? "mixed" : "unverifiable";
    default:
      return "unverifiable";
  }
}

/** Bars since the last stock split (a jump between one close and the next open). Earlier bars are in other units. */
export function sinceLastSplit(candles, gapRatio) {
  const sorted = candles.slice().sort((a, b) => a.time - b.time);
  let start = 0;
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1].close;
    const open = sorted[i].open;
    if (prev > 0 && open > 0 && Math.max(prev / open, open / prev) > gapRatio) start = i;
  }
  return sorted.slice(start);
}

/** Low/high across candles and when they happened. */
export function priceRange(candles) {
  let out = null;
  for (const c of candles) {
    const hi = c.high ?? c.close;
    const lo = c.low ?? c.close;
    if (hi == null || lo == null) continue;
    if (!out) out = { low: lo, lowAt: c.time, high: hi, highAt: c.time, bars: 0, from: c.time, to: c.time };
    if (lo < out.low) {
      out.low = lo;
      out.lowAt = c.time;
    }
    if (hi > out.high) {
      out.high = hi;
      out.highAt = c.time;
    }
    out.from = Math.min(out.from, c.time);
    out.to = Math.max(out.to, c.time);
    out.bars++;
  }
  return out;
}

/** 0 = at the low, 1 = at the high. */
export function positionInRange(price, r) {
  if (!r || !(r.high > r.low)) return null;
  return Math.min(1, Math.max(0, (price - r.low) / (r.high - r.low)));
}

/** Signed % from level to price (+ = above) and whether the level is already passed. */
export function distanceToLevel(price, level, direction) {
  if (!(level > 0) || !Number.isFinite(price)) return null;
  const pct = Math.round(((price - level) / level) * 10_000) / 100;
  return { pct, breached: direction === "up" ? price >= level : price <= level };
}
