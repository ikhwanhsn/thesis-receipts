/**
 * View builders for the Thesis Receipts pages. Output carries only what the page shows.
 * Centaur data: in memory (centaurClient cache) only. Price receipts: hyperliquidReceipts.
 */
import { THESIS_RECEIPTS as CFG } from "./config.js";
import { CentaurError, callsLastHour, centaur } from "./centaurClient.js";
import {
  RESOLUTION_SECONDS,
  checkLevel,
  compareVerdict,
  distanceToLevel,
  levelDirection,
  positionInRange,
  priceRange,
  rangeResolution,
  sinceLastSplit,
} from "./levelCheck.js";
import { ReceiptError, candlesBetween, livePrices, priceAt, resolveFeed } from "./hyperliquidReceipts.js";

const unix = (iso) => Math.floor(Date.parse(iso) / 1000);

/* ---------------- shaping ---------------- */

function assetView(a) {
  return a ? { id: a.id, symbol: a.symbol, name: a.name, assetClass: a.assetClass } : null;
}

function thesisView(t) {
  return {
    id: t.id,
    side: t.side,
    title: t.title,
    statement: t.statement,
    mustBeTrue: t.mustBeTrue,
    wrongIf: t.wrongIf,
    category: t.category,
    horizon: t.horizon,
    status: t.status,
    importance: t.importance,
    backerCount: t.backerCount,
    firstVoicedAt: t.firstVoicedAt,
    lastSupportAt: t.lastSupportAt,
    end: t.end
      ? {
          at: t.end.at,
          reason: t.end.reason,
          silenceDays: t.end.silenceDays,
          citations: (t.end.check?.citations ?? []).slice(0, 3).map((c) => ({ title: c.title, url: c.url })),
        }
      : null,
  };
}

async function assetMap(ids) {
  if (!ids.length) return new Map();
  const r = await centaur.assetsById(ids);
  return new Map(r.results.map((a) => [a.id, a]));
}

/* ---------------- levels ---------------- */

/** Level of record = first numeric level in backer order (Centaur orders backers by weight). */
export function levelOfRecord(backers) {
  const reasons = (backers ?? []).flatMap((b) => b.reasons);
  const w = reasons.find((r) => r.wrongIfLevel != null);
  const t = reasons.find((r) => r.targetLevel != null);
  if (!w && !t) return null;
  return {
    wrongIf: w?.wrongIfLevel ?? null,
    target: t?.targetLevel ?? null,
    closeRule: w?.wrongIfClose ?? null,
    reasonsWithLevel: reasons.filter((r) => r.wrongIfLevel != null || r.targetLevel != null).length,
  };
}

/** Levels in the same units as the price, or null. Drops e.g. a won level against a dollar price. */
export function comparableLevels(levels, price) {
  if (!levels || !(price > 0)) return null;
  const ok = (v) => v != null && v > 0 && Math.max(v / price, price / v) <= CFG.maxLevelRatio;
  const wrongIf = ok(levels.wrongIf) ? levels.wrongIf : null;
  const target = ok(levels.target) ? levels.target : null;
  return wrongIf == null && target == null ? null : { ...levels, wrongIf, target };
}

/**
 * Do the backers hold what they argue? Counts Centaur's tracked open position on the asset for each
 * backer it lists. No tracked position does not mean they hold nothing: Centaur reads public posts only.
 */
export function stanceOf(side, backers) {
  const items = backers?.items ?? [];
  const held = items.filter((b) => b.holding);
  const same = held.filter((b) => b.holding.direction === side).length;
  return { shown: items.length, total: backers?.total ?? 0, same, opposite: held.length - same, none: items.length - held.length };
}

/** Same 10 min cached read as the levels. null = paused or unreadable. */
async function stanceFor(t) {
  if (t.side === "both" || callsLastHour() >= CFG.centaurDetailStopAt) return null;
  try {
    return stanceOf(t.side, (await centaur.detail(t.id)).backers);
  } catch {
    return null;
  }
}

/**
 * Counts for many theses. Pass `assets` to skip theses on an asset Centaur does not serve (a theme such as
 * "AI equities"): it tracks no positions there, so an empty count would say nothing about the backers.
 */
async function stancesFor(theses, assets = null) {
  const rows = await mapLimit(assets ? theses.filter((t) => assets.has(t.assetId)) : theses, 8, async (t) => [t.id, await stanceFor(t)]);
  const ok = rows.filter(([, s]) => s);
  const sum = (k) => ok.reduce((n, [, s]) => n + s[k], 0);
  return { byId: Object.fromEntries(ok), total: { theses: ok.length, backers: sum("shown"), same: sum("same"), opposite: sum("opposite") } };
}

/** null = no level named; "paused" = staying under Centaur's hourly limit. */
async function levelsFor(thesisId) {
  if (callsLastHour() >= CFG.centaurDetailStopAt) return "paused";
  try {
    const d = await centaur.detail(thesisId);
    return levelOfRecord(d.backers?.items);
  } catch {
    return null;
  }
}

async function mapLimit(items, n, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (i < items.length) {
        const k = i++;
        out[k] = await fn(items[k], k);
      }
    }),
  );
  return out;
}

/* ---------------- receipts ---------------- */

function pendingFrom(err) {
  if (err instanceof ReceiptError && err.code === "NO_DATA") return { state: "no_data", message: "No Hyperliquid price at that time (market not listed yet)" };
  return { state: "pending", message: "Price source temporarily unavailable, retrying" };
}

/**
 * Receipt for an ended thesis: last Hyperliquid perp price at end.at, the range over
 * its life (firstVoicedAt -> end, capped at maxRangeDays) and, with numeric levels, whether price crossed them.
 */
export async function endReceipt({ asset, side, end, firstVoicedAt, levels }) {
  if (!asset || !end) return { state: "no_feed" };
  let feed;
  try {
    feed = await resolveFeed(asset);
  } catch (err) {
    return pendingFrom(err);
  }
  if (!feed) return { state: "no_feed" };

  const endTs = unix(end.at);
  let at;
  let tail;
  try {
    const r = await priceAt(feed, endTs);
    tail = r.tail;
    at = {
      requestedTs: endTs,
      priceUsd: r.priceUsd,
      priceTime: r.priceTime,
      stale: r.lastTradeBarEnd == null || endTs - r.lastTradeBarEnd > CFG.staleGapSec + r.barSec,
      source: r.source,
    };
  } catch (err) {
    return { ...pendingFrom(err), feed };
  }

  const start = Math.max(firstVoicedAt ? unix(firstVoicedAt) : endTs - 7 * 86_400, endTs - CFG.maxRangeDays * 86_400);
  const fromTs = Math.min(start, endTs - 86_400);
  const res = rangeResolution(endTs - fromTs, levels?.closeRule ?? null);
  let range = null;
  let rangeError = null;
  let levelCheck = null;
  try {
    const c = await candlesBetween(feed, fromTs, endTs, res);
    const all = sinceLastSplit(tail?.[res] ? [...c.candles, tail[res]] : c.candles, CFG.splitGapRatio);
    const r = priceRange(all);
    // The market was listed, or the stock split, after the thesis was first voiced: the early part is missing.
    const partial = Boolean(r) && r.from - fromTs > 2 * RESOLUTION_SECONDS[res];
    range = r ? { ...r, partial, resolution: res, endPosition: positionInRange(at.priceUsd, r) } : null;
    const usable = comparableLevels(levels, at.priceUsd);
    if (usable && side !== "both") {
      const mode = levels.closeRule ? "close" : "touch";
      // A daily/weekly close only counts once that day or week has closed.
      const bars = mode === "close" ? all.filter((b) => b !== tail?.[res]) : all;
      const w = usable.wrongIf != null ? checkLevel(bars, usable.wrongIf, levelDirection(side, "wrongIf"), mode) : null;
      const t = usable.target != null ? checkLevel(bars, usable.target, levelDirection(side, "target"), mode) : null;
      const verdict = partial || !bars.length ? "unverifiable" : compareVerdict(end.reason, w, t);
      levelCheck = { wrongIf: w, target: t, agreement: verdict };
    }
  } catch (err) {
    rangeError = pendingFrom(err).message;
  }
  return { state: "ok", feed, at, range, rangeError, levels: levelCheck };
}

/* ---------------- pages ---------------- */

function groupDebates(theses) {
  const by = new Map();
  for (const t of theses) {
    const key = t.debate ? `d${t.debate.id}` : `a${t.assetId}`;
    let d = by.get(key);
    if (!d) {
      d = { key, crux: t.debate?.crux ?? null, assetId: t.assetId, bulls: [], bears: [], bullImportance: 0, bearImportance: 0, backers: 0, newestVoiceAt: null };
      by.set(key, d);
    }
    if (t.side === "long") {
      d.bulls.push(t);
      d.bullImportance += t.importance;
    } else if (t.side === "short") {
      d.bears.push(t);
      d.bearImportance += t.importance;
    }
    d.backers += t.backerCount;
    if (t.lastSupportAt && (!d.newestVoiceAt || t.lastSupportAt > d.newestVoiceAt)) d.newestVoiceAt = t.lastSupportAt;
  }
  const contested = (x) => (x.bulls.length && x.bears.length ? 1 : 0);
  return [...by.values()].sort(
    (a, b) => contested(b) - contested(a) || b.bullImportance + b.bearImportance - (a.bullImportance + a.bearImportance),
  );
}

const lead = (ts) => ts.slice().sort((a, b) => b.importance - a.importance)[0] ?? null;

async function liveDebatesRaw(assetClass) {
  const { theses } = await centaur.live();
  const assets = await assetMap(theses.map((t) => t.assetId));
  const filtered = assetClass && assetClass !== "all" ? theses.filter((t) => assets.get(t.assetId)?.assetClass === assetClass) : theses;
  const debates = groupDebates(filtered).slice(0, CFG.maxDebates);
  return { theses, assets, debates };
}

export async function buildLiveDebates(assetClass) {
  const { theses, assets, debates } = await liveDebatesRaw(assetClass);
  return {
    totalLive: theses.length,
    debates: debates.map((d) => ({
      key: d.key,
      crux: d.crux,
      asset: assetView(assets.get(d.assetId)),
      bullImportance: Math.round(d.bullImportance * 10) / 10,
      bearImportance: Math.round(d.bearImportance * 10) / 10,
      bullCount: d.bulls.length,
      bearCount: d.bears.length,
      backers: d.backers,
      newestVoiceAt: d.newestVoiceAt,
      bull: d.bulls.length ? thesisView(lead(d.bulls)) : null,
      bear: d.bears.length ? thesisView(lead(d.bears)) : null,
    })),
  };
}

/** Distance chips for theses { id, side, asset } with one batched live price read. */
async function distanceChips(items) {
  const out = {};
  const lv = await mapLimit(items, 8, async (t) => [t, await levelsFor(t.id)]);
  const feeds = new Map();
  for (const [t, l] of lv) {
    if (l === "paused") out[t.id] = { state: "paused" };
    else if (!l || t.side === "both" || !t.asset) continue;
    else if (!feeds.has(t.asset.id)) feeds.set(t.asset.id, await resolveFeed(t.asset).catch(() => undefined));
  }
  const ok = [...feeds.values()].filter(Boolean);
  const prices = ok.length ? await livePrices(ok) : new Map();
  for (const [t, l] of lv) {
    if (!l || l === "paused" || t.side === "both" || !t.asset) continue;
    const f = feeds.get(t.asset.id);
    if (f === null) {
      out[t.id] = { state: "no_feed", levels: l };
      continue;
    }
    const p = f ? prices.get(f.id) : null;
    if (!p) {
      out[t.id] = { state: "pending", levels: l, message: "no live price right now" };
      continue;
    }
    const c = comparableLevels(l, p.priceUsd);
    out[t.id] = {
      state: "ok",
      levels: l,
      price: p,
      wrongIf: c?.wrongIf != null ? distanceToLevel(p.priceUsd, c.wrongIf, levelDirection(t.side, "wrongIf")) : null,
      target: c?.target != null ? distanceToLevel(p.priceUsd, c.target, levelDirection(t.side, "target")) : null,
    };
  }
  return out;
}

export async function buildLiveLevels(assetClass) {
  const { assets, debates } = await liveDebatesRaw(assetClass);
  const leaders = debates.flatMap((d) => [lead(d.bulls), lead(d.bears)]).filter(Boolean);
  // Chips first: they fill the cache the stances then read from.
  const chips = await distanceChips(leaders.map((t) => ({ id: t.id, side: t.side, asset: assets.get(t.assetId) ?? null })));
  const { byId, total } = await stancesFor(leaders, assets);
  return { chips, stances: byId, stanceTotal: total };
}

export async function buildVerdicts() {
  const { theses } = await centaur.ended();
  const assets = await assetMap(theses.map((t) => t.assetId));
  const counts = { played: 0, invalidated: 0, faded: 0 };
  for (const t of theses) {
    if (t.end?.reason === "invalidated") counts.invalidated++;
    else if (t.end?.reason === "expired") counts.faded++;
    else counts.played++;
  }
  return {
    total: theses.length,
    windowDays: 30,
    capped: theses.length >= 50,
    counts,
    items: theses.map((t) => ({ ...thesisView(t), asset: assetView(assets.get(t.assetId)) })),
  };
}

/** Answer with "loading" after waitMs; the read goes on and is stored for the next poll. */
function within(promise, waitMs) {
  let timer;
  const late = new Promise((r) => {
    timer = setTimeout(() => r({ state: "pending", message: "Loading price receipt" }), waitMs);
  });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

async function receiptsFor(theses, assets) {
  const named = await mapLimit(theses, 6, (t) => levelsFor(t.id));
  const levelsOf = (i) => (named[i] && named[i] !== "paused" ? named[i] : null);
  // A few at a time, so a cold load finishes whole receipts in page order instead of half of every one.
  const reads = theses.map(() => {
    let resolve;
    const promise = new Promise((r) => (resolve = r));
    return { promise, resolve };
  });
  void mapLimit(theses, 6, async (t, i) => {
    const r = await endReceipt({ asset: assets.get(t.assetId) ?? null, side: t.side, end: t.end, firstVoicedAt: t.firstVoicedAt, levels: levelsOf(i) }).catch(pendingFrom);
    reads[i].resolve(r);
  });
  const rows = await mapLimit(theses, theses.length, async (t, i) => {
    const lv = named[i];
    const levels = levelsOf(i);
    const r = await within(reads[i].promise, CFG.receiptWaitMs);
    return [t.id, { ...r, levelsPaused: lv === "paused", namedLevel: Boolean(levels) }];
  });
  const receipts = Object.fromEntries(rows);
  const s = { withReceipt: 0, noFeed: 0, noData: 0, pending: 0, withLevel: 0, levelsPaused: 0, agrees: 0, disagrees: 0, mixed: 0 };
  for (const [, r] of rows) {
    if (r.namedLevel) s.withLevel++;
    if (r.levelsPaused) s.levelsPaused++;
    if (r.state === "ok") {
      s.withReceipt++;
      if (r.levels?.agreement && r.levels.agreement in s) s[r.levels.agreement]++;
    } else if (r.state === "no_feed") s.noFeed++;
    else if (r.state === "no_data") s.noData++;
    else s.pending++;
  }
  return { receipts, summary: s };
}

export async function buildVerdictReceipts() {
  const { theses } = await centaur.ended();
  const assets = await assetMap(theses.map((t) => t.assetId));
  const r = await receiptsFor(theses, assets);
  const { byId } = await stancesFor(theses, assets);
  // The argument was proven wrong: how many of its backers hold that side today?
  const invalidated = theses.filter((t) => t.end?.reason === "invalidated" && byId[t.id]).map((t) => byId[t.id]);
  const sum = (k) => invalidated.reduce((n, s) => n + s[k], 0);
  return { ...r, stances: byId, invalidatedHeld: { theses: invalidated.length, backers: sum("shown"), same: sum("same") } };
}

async function findAsset(symbol) {
  const r = await centaur.searchAssets(symbol);
  const s = symbol.toUpperCase();
  return r.results.find((a) => a.symbol.toUpperCase() === s) ?? null;
}

export async function buildAsset(symbol) {
  const asset = await findAsset(symbol);
  if (!asset) return null;
  const [live, ended] = await Promise.all([centaur.assetTheses(asset.id, "live"), centaur.assetTheses(asset.id, "ended")]);
  return {
    asset: assetView(asset),
    asOfDay: live.generation?.asOfDay ?? null,
    live: live.theses.map(thesisView),
    ended: ended.theses.map(thesisView),
  };
}

export async function buildAssetExtras(symbol) {
  const asset = await findAsset(symbol);
  if (!asset) return null;
  const [live, ended] = await Promise.all([centaur.assetTheses(asset.id, "live"), centaur.assetTheses(asset.id, "ended")]);
  const withId = (t) => ({ ...t, assetId: asset.id });
  const assets = new Map([[asset.id, asset]]);
  const top = (side) => live.theses.filter((t) => t.side === side).sort((a, b) => b.importance - a.importance).slice(0, 5);
  const [chips, rec, feed] = await Promise.all([
    distanceChips([...top("long"), ...top("short")].map((t) => ({ id: t.id, side: t.side, asset }))),
    receiptsFor(ended.theses.map(withId), assets),
    resolveFeed(asset).catch(() => undefined),
  ]);
  let price = null;
  if (feed) price = (await livePrices([feed])).get(feed.id) ?? null;
  // undefined = lookup failed (retry later); null = Hyperliquid has no market for this asset.
  const { byId } = await stancesFor([...top("long"), ...top("short"), ...ended.theses]);
  return { chips, receipts: rec.receipts, stances: byId, live: { feed: feed ?? null, feedError: feed === undefined, price } };
}

export async function buildThesis(id) {
  if (callsLastHour() >= CFG.centaurDetailStopAt) return { paused: true };
  const d = await centaur.detail(id);
  if (!d.thesis) return null;
  const t = d.thesis;
  const asset = (await assetMap([t.assetId])).get(t.assetId) ?? null;
  const backers = d.backers?.items ?? [];
  const levels = levelOfRecord(backers);
  const messageIds = [...new Set(backers.flatMap((b) => b.reasons.map((r) => r.source?.messageId)).filter(Boolean))].slice(0, 50);
  const [receipt, msgs, stats] = await Promise.all([
    t.end ? within(endReceipt({ asset, side: t.side, end: t.end, firstVoicedAt: t.firstVoicedAt, levels }), CFG.receiptWaitMs) : null,
    messageIds.length ? centaur.messages(messageIds).catch(() => null) : null,
    backers.length ? centaur.traderStats(backers.map((b) => b.traderId)).catch(() => null) : null,
  ]);
  const recordById = new Map((stats?.results ?? []).map((s) => [s.traderId, s.summary.timeBasedPerformances["7D"]]));
  const recordOf = (traderId) => {
    const r = recordById.get(traderId);
    return r?.positionsCount && r.winRatePercentage != null
      ? { winRate: r.winRatePercentage, calls: r.positionsCount, thin: r.positionsCount < CFG.thinRecord }
      : null;
  };
  const urlById = new Map((msgs?.results ?? []).map((m) => [m.id, m.source.preview.url]));
  return {
    thesis: thesisView(t),
    asset: assetView(asset),
    levels,
    receipt,
    stance: t.side === "both" || !asset ? null : stanceOf(t.side, d.backers),
    contextNote: d.contextNote ? { text: d.contextNote.text, citations: d.contextNote.citations.slice(0, 5).map((c) => ({ title: c.title, url: c.url })) } : null,
    backersTotal: d.backers?.total ?? 0,
    backers: backers.map((b) => ({
      traderId: b.traderId,
      traderName: b.traderName,
      weight: b.weight,
      lastVoicedAt: b.lastVoicedAt,
      holding: b.holding?.direction ?? null,
      heldSince: b.holding?.openedAt ?? null,
      record: recordOf(b.traderId),
      reasons: b.reasons.map((r) => ({
        id: r.id,
        horizon: r.horizon,
        writtenAt: r.messageWrittenAt,
        wrongIfLevel: r.wrongIfLevel,
        targetLevel: r.targetLevel,
        wrongIfClose: r.wrongIfClose,
        statement: r.source?.statement ?? null,
        sourceUrl: r.source ? (urlById.get(r.source.messageId) ?? null) : null,
      })),
    })),
  };
}

export function statusView() {
  return { centaurCallsLastHour: callsLastHour(), hourlyLimit: CFG.centaurHourlyLimit, detailsPaused: callsLastHour() >= CFG.centaurDetailStopAt };
}

export function publicError(err) {
  if (err instanceof CentaurError) return { status: err.code === "NO_KEY" ? 503 : err.status === 429 ? 429 : 502, message: err.publicMessage };
  return { status: 500, message: "Could not build this view." };
}
