/**
 * Thesis Receipts (Centaur theses + Hyperliquid price receipts) settings.
 * Only the Centaur API key lives in env (CENTAUR_API_KEY); everything else is here.
 *
 * Centaur ToU 4.3.1 / 4.5.6: Centaur data is held in memory only (TTL <= 10 min),
 * never written to disk, never offered as an API.
 */
export const THESIS_RECEIPTS = Object.freeze({
  centaurBaseUrl: "https://api.centaur.io/v2",
  centaurTimeoutMs: 15_000,
  /** List reads (theses, assets). Capped at 10 min by the client. */
  centaurListTtlMs: 5 * 60 * 1000,
  /** Per-thesis detail reads. */
  centaurDetailTtlMs: 10 * 60 * 1000,
  /** Centaur default key limit is 1000/h; optional detail reads stop at this many calls in the last hour. */
  centaurHourlyLimit: 1000,
  centaurDetailStopAt: 650,

  /** Live debates shown on the page. */
  maxDebates: 24,
  /** Receipt candle window is capped to this many days before the end. */
  maxRangeDays: 90,

  /** Hyperliquid public info API: free, no key. Perp market prices, not an oracle. */
  hyperliquidInfoUrl: "https://api.hyperliquid.xyz/info",
  hyperliquidTimeoutMs: 12_000,
  /** Builder dexes with stock, index and commodity perps, best first (the main dex holds crypto). */
  builderDexes: Object.freeze(["xyz", "para"]),
  /** Hyperliquid allows 1200 weight per minute per IP; stay under it. */
  hyperliquidWeightPerMin: 700,
  marketListTtlMs: 60 * 60 * 1000,
  /** Fine bars read before the end: gives the last price and completes the last 4 h bar of the range. */
  endLookbackSec: 4 * 60 * 60,
  /** No trade for this long before the end = "stale" (quiet market). */
  staleGapSec: 30 * 60,
  /** Live price cache for distance chips (in memory). */
  livePriceTtlMs: 60_000,
  /** "No data at that time" is not asked again for this long; an outage is retried sooner. */
  negativeCacheMs: 60 * 60 * 1000,
  upstreamRetryMs: 60_000,
  /** A page waits this long for receipts; the rest load in the background and show on the next poll. */
  receiptWaitMs: 4_000,
  /** Perps trade around the clock, so bars join up. A bigger jump between two bars is a split, not a move. */
  splitGapRatio: 1.3,
  /** A named level more than this many times away from price is in other units (won, pre-split): not compared. */
  maxLevelRatio: 5,

  /** Under this many scored calls a backer's record is shown as thin. */
  thinRecord: 10,

  /** Per-IP limit on /theses/* on top of the global free-route limiter. */
  rateLimitPerMin: 40,
  /** Browser origins allowed to read /api/theses/* (Centaur data is for this app's own pages only). */
  allowedOrigins: ["http://localhost:3000", "http://localhost:5173", process.env.SITE_ORIGIN].filter(Boolean),
});
