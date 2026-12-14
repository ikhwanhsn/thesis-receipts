/**
 * Price receipts for theses from Hyperliquid's public info API (free, no key).
 * These are perp market prices, not an oracle and not the exchange price of a stock.
 * What leaves this module: a market name and timestamps.
 *
 * Receipts are immutable once fetched: stored on disk (price data only) and in memory.
 * Every call spends from a per-minute weight budget, so a cold cache cannot get the server's IP limited.
 */
import { THESIS_RECEIPTS as CFG } from "./config.js";
import { RESOLUTION_SECONDS, alignWindow } from "./levelCheck.js";
import { pickMarket } from "./marketMap.js";
import { clearMemory, storeGet, storePut } from "./receiptStore.js";

const SOURCE = "hyperliquid_perp";
const INTERVALS = { 60: "1h", 240: "4h", D: "1d", W: "1w" };
/** Finest first: Hyperliquid only serves the latest 5000 bars of an interval. */
const END_INTERVALS = [
  { name: "1m", sec: 60 },
  { name: "5m", sec: 300 },
  { name: "15m", sec: 900 },
  { name: "1h", sec: 3600 },
];
const MAX_BARS = 4800;

export class ReceiptError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code; // NO_DATA | UPSTREAM
  }
}

/* ---------------- Hyperliquid client ---------------- */

async function defaultPost(body) {
  const res = await fetch(CFG.hyperliquidInfoUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(CFG.hyperliquidTimeoutMs),
  });
  if (!res.ok) throw new Error(`Hyperliquid ${res.status}`);
  return res.json();
}

let post = defaultPost;
let spent = [];
let gate = Promise.resolve();

/** Wait until `weight` fits in the last minute's budget. Callers queue in order. */
function spend(weight) {
  const turn = gate.then(async () => {
    for (;;) {
      const now = Date.now();
      spent = spent.filter((s) => now - s.at < 60_000);
      const used = spent.reduce((n, s) => n + s.weight, 0);
      if (!spent.length || used + weight <= CFG.hyperliquidWeightPerMin) {
        spent.push({ at: now, weight });
        return;
      }
      await new Promise((r) => setTimeout(r, spent[0].at + 60_000 - now + 10));
    }
  });
  gate = turn;
  return turn;
}

/** Small live reads count toward the budget but do not queue behind a cold receipt load. */
async function info(body, weight, { queue = true } = {}) {
  if (queue) await spend(weight);
  else spent.push({ at: Date.now(), weight });
  return post(body);
}

const num = (v) => {
  const n = v == null ? NaN : Number(v);
  return Number.isFinite(n) ? n : null;
};

async function candles(coin, interval, sec, fromTs, toTs) {
  const bars = Math.ceil((toTs - fromTs) / sec);
  const rows = await info(
    { type: "candleSnapshot", req: { coin, interval, startTime: fromTs * 1000, endTime: toTs * 1000 } },
    20 + Math.ceil(bars / 60),
  );
  if (!Array.isArray(rows)) throw new ReceiptError("NO_DATA", "no candles for this market");
  return rows.map((c) => ({
    time: Math.floor(c.t / 1000),
    open: num(c.o),
    high: num(c.h),
    low: num(c.l),
    close: num(c.c),
    trades: num(c.n) ?? 0,
  }));
}

/* ---------------- receipts ---------------- */

const negative = new Map();
const inflight = new Map();

function receipt(key, fetchFn, persist) {
  if (inflight.has(key)) return inflight.get(key);
  const run = (async () => {
    const hit = storeGet(key);
    if (hit) return hit;
    const neg = negative.get(key);
    if (neg && Date.now() < neg.until) throw neg.err;
    try {
      const data = await fetchFn();
      if (persist) storePut(key, data, SOURCE);
      return data;
    } catch (err) {
      const e = err instanceof ReceiptError ? err : new ReceiptError("UPSTREAM", err instanceof Error ? err.message : String(err));
      // "No data then" will not change soon; an outage should be retried quickly.
      negative.set(key, { until: Date.now() + (e.code === "NO_DATA" ? CFG.negativeCacheMs : CFG.upstreamRetryMs), err: e });
      throw e;
    }
  })();
  inflight.set(key, run);
  run.finally(() => inflight.delete(key)).catch(() => undefined);
  return run;
}

/* ---------------- public API ---------------- */

/** One bar from the start of the current `sec` period up to the end time, built from finer bars. */
function tailBar(bars, sec, ts) {
  const from = Math.floor(ts / sec) * sec;
  const part = bars.filter((c) => c.time >= from && c.high != null && c.low != null);
  if (!part.length) return null;
  return {
    time: from,
    open: part[0].open,
    high: Math.max(...part.map((c) => c.high)),
    low: Math.min(...part.map((c) => c.low)),
    close: part.at(-1).close,
  };
}

let universe = null; // { at, byDex }
let universeRun = null;

async function loadUniverse() {
  if (universe && Date.now() - universe.at < CFG.marketListTtlMs) return universe.byDex;
  universeRun ??= (async () => {
    const byDex = new Map();
    for (const dex of ["", ...CFG.builderDexes]) {
      const r = await info({ type: "meta", dex }, 20, { queue: false });
      byDex.set(dex, (r?.universe ?? []).filter((m) => !m.isDelisted).map((m) => m.name));
    }
    universe = { at: Date.now(), byDex };
    return byDex;
  })().finally(() => {
    universeRun = null;
  });
  try {
    return await universeRun;
  } catch (err) {
    if (universe) return universe.byDex; // an older list beats no list
    throw new ReceiptError("UPSTREAM", err instanceof Error ? err.message : String(err));
  }
}

/** Hyperliquid market for a Centaur asset, or null (no exact match). Throws when the list is unreachable. */
export async function resolveFeed(asset) {
  return pickMarket(asset, await loadUniverse(), CFG.builderDexes);
}

/** Last price at or before a moment, from the finest bars still served. */
export function priceAt(feed, unixTs) {
  const ts = Math.floor(unixTs);
  return receipt(
    `hl:at:${feed.id}:${ts}`,
    async () => {
      const age = Date.now() / 1000 - ts + CFG.endLookbackSec;
      const iv = END_INTERVALS.find((i) => age / i.sec < MAX_BARS) ?? END_INTERVALS.at(-1);
      const rows = await candles(feed.id, iv.name, iv.sec, ts - CFG.endLookbackSec, ts);
      // Only bars that had closed by the end time: never a price from after the thesis ended.
      const done = rows.filter((c) => c.time + iv.sec <= ts && c.close != null).sort((a, b) => a.time - b.time);
      const last = done.at(-1);
      if (!last) throw new ReceiptError("NO_DATA", "market had no price at that time");
      const traded = done.filter((c) => c.trades > 0).at(-1);
      return {
        priceUsd: last.close,
        priceTime: last.time + iv.sec,
        lastTradeBarEnd: traded ? traded.time + iv.sec : null,
        barSec: iv.sec,
        tail: { 60: tailBar(done, 3600, ts), 240: tailBar(done, 14_400, ts) },
        source: SOURCE,
      };
    },
    ts <= Date.now() / 1000,
  );
}

/** Whole OHLC bars over a window. A bar still open at the end is left out: priceAt().tail covers it. */
export function candlesBetween(feed, fromTs, toTs, resolution) {
  const sec = RESOLUTION_SECONDS[resolution];
  const w = { from: alignWindow(fromTs, toTs, resolution).from, to: Math.floor(toTs / sec) * sec };
  return receipt(
    `hl:candles:${feed.id}:${w.from}:${w.to}:${resolution}`,
    async () => {
      const rows = await candles(feed.id, INTERVALS[resolution], sec, w.from, w.to - 1);
      const inWindow = rows.filter((c) => c.time >= w.from && c.time < w.to);
      if (!inWindow.length) throw new ReceiptError("NO_DATA", "market had no bars in that window");
      return { candles: inWindow.map(({ trades: _t, ...c }) => c), source: SOURCE };
    },
    w.to <= Date.now() / 1000,
  );
}

/* Live mid prices: in memory only (not a receipt). One cheap call per dex. */
const mids = new Map();
async function midsFor(dex) {
  const hit = mids.get(dex);
  if (hit && Date.now() - hit.at < CFG.livePriceTtlMs) return hit;
  const prices = await info({ type: "allMids", dex }, 2, { queue: false });
  const row = { at: Date.now(), prices: prices ?? {} };
  mids.set(dex, row);
  return row;
}

export async function livePrices(feeds) {
  const out = new Map();
  await Promise.all(
    [...new Set(feeds.map((f) => f.dex))].map(async (dex) => {
      try {
        const row = await midsFor(dex);
        for (const f of feeds) {
          const p = f.dex === dex ? num(row.prices[f.id]) : null;
          if (p != null && p > 0) out.set(f.id, { priceUsd: p, asOf: Math.floor(row.at / 1000) });
        }
      } catch {
        /* chips show "no live price" */
      }
    }),
  );
  return out;
}

/** Stub the HTTP call in tests and clear every cache. */
export function __setHyperliquidPostForTest(fn) {
  post = fn ?? defaultPost;
  spent = [];
  universe = null;
  clearMemory();
  for (const m of [negative, inflight, mids]) m.clear();
}
