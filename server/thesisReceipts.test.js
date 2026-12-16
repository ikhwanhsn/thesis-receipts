import assert from "node:assert/strict";
import http from "node:http";
import { after, beforeEach, describe, test } from "node:test";
import express from "express";
import {
  alignWindow,
  checkLevel,
  compareVerdict,
  distanceToLevel,
  levelDirection,
  positionInRange,
  priceRange,
  rangeResolution,
  sinceLastSplit,
} from "./levelCheck.js";
import { pickMarket } from "./marketMap.js";
import { CentaurError, __resetCentaurForTest, centaur, centaurGet } from "./centaurClient.js";
import { __setHyperliquidPostForTest, livePrices, priceAt, resolveFeed } from "./hyperliquidReceipts.js";
import { comparableLevels, endReceipt, levelOfRecord, stanceOf } from "./service.js";
import { createThesesRouter, requireOwnOrigin } from "./routes.js";
import { z } from "zod";

const bars = (rows) => rows.map(([time, open, high, low, close]) => ({ time, open, high, low, close }));

describe("levelCheck", () => {
  test("direction follows side and level kind", () => {
    assert.equal(levelDirection("long", "wrongIf"), "down");
    assert.equal(levelDirection("long", "target"), "up");
    assert.equal(levelDirection("short", "wrongIf"), "up");
    assert.equal(levelDirection("short", "target"), "down");
  });

  test("touch finds first intrabar cross; close mode ignores wicks", () => {
    const c = bars([
      [100, 10, 12.5, 9.5, 11],
      [200, 11, 12.8, 10.5, 12.1],
    ]);
    assert.equal(checkLevel(c, 12, "up", "touch").firstCrossAt, 100);
    const close = checkLevel(c, 12, "up", "close");
    assert.equal(close.firstCrossAt, 200);
    assert.equal(close.firstCrossPrice, 12.1);
  });

  test("not crossed reports how far price stayed away", () => {
    const r = checkLevel(bars([[100, 100, 101, 95, 96], [200, 96, 97, 92, 93]]), 90, "down", "touch");
    assert.equal(r.crossed, false);
    assert.equal(r.missPct, 2.22);
  });

  test("verdict comparison, and past-at-start never counts", () => {
    const crossed = checkLevel(bars([[1, 10, 12, 9, 11]]), 11.5, "up", "touch");
    const missed = checkLevel(bars([[1, 10, 11, 9.5, 10.5]]), 11.5, "up", "touch");
    const past = checkLevel(bars([[1, 12, 13, 11.9, 12.5]]), 11.5, "up", "touch");
    assert.equal(compareVerdict("invalidated", missed, null), "disagrees");
    assert.equal(compareVerdict("invalidated", crossed, null), "agrees");
    assert.equal(compareVerdict("target_hit", null, missed), "disagrees");
    assert.equal(compareVerdict("played_out", null, null), "unverifiable");
    assert.equal(compareVerdict("expired", null, null), "unverifiable");
    assert.equal(compareVerdict("invalidated", past, null), "unverifiable");
  });

  test("range, position, distance, resolution", () => {
    const r = priceRange([
      { time: 100, open: 10, high: 11, low: 9, close: 10 },
      { time: 200, open: 10, high: 14, low: 10, close: 13 },
      { time: 300, open: 13, high: null, low: null, close: 8 },
    ]);
    assert.deepEqual(r, { low: 8, lowAt: 300, high: 14, highAt: 200, bars: 3, from: 100, to: 300 });
    assert.equal(positionInRange(11, r), 0.5);
    assert.deepEqual(distanceToLevel(103.2, 100, "down"), { pct: 3.2, breached: false });
    assert.deepEqual(distanceToLevel(98, 100, "down"), { pct: -2, breached: true });
    assert.equal(rangeResolution(7 * 86_400), "60");
    assert.equal(rangeResolution(30 * 86_400), "240");
    assert.equal(rangeResolution(200 * 86_400), "D");
    assert.equal(rangeResolution(60, "weekly"), "W");
    assert.deepEqual(alignWindow(3601, 7199, "60"), { from: 3600, to: 7200 });
  });
});

test("bars before a stock split are dropped; a fast move is not a split", () => {
  // SNDK on Hyperliquid, Nov 20 2026: 753.69 -> 92.58 between two bars.
  const split = bars([[1, 740, 760, 730, 753.69], [2, 92.58, 95, 90, 94], [3, 94, 96, 93, 95]]);
  assert.deepEqual(sinceLastSplit(split, 1.3).map((c) => c.time), [2, 3]);
  const crash = bars([[1, 100, 101, 60, 62], [2, 62, 63, 40, 41]]);
  assert.equal(sinceLastSplit(crash, 1.3).length, 2);
});

describe("marketMap", () => {
  const universe = new Map([
    ["", ["BTC", "STX", "PAXG", "kBONK"]],
    ["xyz", ["xyz:NVDA", "xyz:STX", "xyz:SILVER", "xyz:NVDAX"]],
    ["para", ["para:NVDA", "para:IGV"]],
  ]);
  const pick = (symbol, assetClass) => pickMarket({ symbol, assetClass }, universe, ["xyz", "para"])?.id ?? null;

  test("exact names only, and the class keeps stock STX apart from crypto STX", () => {
    assert.equal(pick("BTC", "crypto"), "BTC");
    assert.equal(pick("STX", "crypto"), "STX");
    assert.equal(pick("STX", "equities"), "xyz:STX");
    assert.equal(pick("NVDA", "equities"), "xyz:NVDA");
    assert.equal(pick("IGV", "equities"), "para:IGV");
    assert.equal(pick("XAG", "commodities"), "xyz:SILVER");
    assert.equal(pick("PAXG", "commodities"), "PAXG");
    assert.equal(pick("NVD", "equities"), null);
    assert.equal(pick("BONK", "crypto"), null);
    assert.equal(pick("NVDA", "crypto"), null);
    assert.equal(pick("BTC", "other"), null);
  });
});

describe("centaurClient", () => {
  beforeEach(() => __resetCentaurForTest());
  const ok = (data) => async () => new Response(JSON.stringify({ success: true, data, requestId: "r1" }), { status: 200 });

  test("no key is a clear error, never a request", async () => {
    let called = false;
    await assert.rejects(
      centaurGet("/theses", {}, z.object({}), { apiKey: "", fetchImpl: async () => ((called = true), new Response("{}")) }),
      (e) => e instanceof CentaurError && e.code === "NO_KEY",
    );
    assert.equal(called, false);
  });

  test("strips fields the page does not use", async () => {
    const data = {
      results: [{ id: 1, name: "Bitcoin", symbol: "BTC", slug: "bitcoin", logoUrl: "x", assetClass: "crypto", resolvedAssetClass: "crypto", instruments: [], matchedInstrumentId: null }],
      meta: { hasMore: false, nextCursor: null, serverTime: "2026-12-11T00:00:00Z" },
    };
    const r = await centaur.assetsById([1], { apiKey: "k", fetchImpl: ok(data) });
    assert.deepEqual(Object.keys(r.results[0]).sort(), ["assetClass", "id", "name", "resolvedAssetClass", "symbol"]);
  });

  test("429 retries once, then maps the error envelope", async () => {
    let n = 0;
    const fetchImpl = async () => {
      n++;
      return new Response(JSON.stringify({ success: false, error: { code: "RATE_LIMITED", message: "slow" }, requestId: "q" }), {
        status: 429,
        headers: { "retry-after": "0" },
      });
    };
    await assert.rejects(centaurGet("/theses", {}, z.object({}), { apiKey: "k", fetchImpl, ttlMs: 0 }), (e) => e.code === "RATE_LIMITED" && e.requestId === "q");
    assert.equal(n, 2);
  });

  test("level of record = first numeric level in backer order", () => {
    const r = (w, t, close = null) => ({ wrongIfLevel: w, targetLevel: t, wrongIfClose: close });
    assert.equal(levelOfRecord([{ reasons: [r(null, null)] }]), null);
    assert.deepEqual(levelOfRecord([{ reasons: [r(null, 120)] }, { reasons: [r(90, null, "daily")] }]), {
      wrongIf: 90,
      target: 120,
      closeRule: "daily",
      reasonsWithLevel: 2,
    });
  });
});

describe("Hyperliquid receipts (HTTP stubbed)", () => {
  after(() => __setHyperliquidPostForTest(null));
  const H = 3600;
  // Ends 30 min into a 4 h bar, two days ago.
  const END = Math.floor(Date.now() / 1000 / (4 * H)) * 4 * H - 48 * H + 1800;
  const iso = (ts) => new Date(ts * 1000).toISOString();
  const row = (time, o, h, l, c, n = 5) => ({ t: time * 1000, o: String(o), h: String(h), l: String(l), c: String(c), n });

  /** Flat at 30 with a low of 24; `fine` overrides the end bars, `listedAt` delays the market. */
  function stub({ fine, listedAt = 0, calls = [] } = {}) {
    __setHyperliquidPostForTest(async (body) => {
      calls.push(body);
      if (body.type === "meta") return { universe: body.dex ? [] : [{ name: "HYPE" }, { name: "OLD", isDelisted: true }] };
      if (body.type === "allMids") return { HYPE: "31.5" };
      const { interval, startTime, endTime } = body.req;
      if (interval === "1m") return fine ?? [row(END - 120, 30, 30.2, 29.9, 30), row(END - 60, 30, 30.5, 29.8, 30.1), row(END, 99, 99, 99, 99)];
      const step = { "1h": H, "4h": 4 * H, "1d": 24 * H }[interval];
      const out = [];
      for (let t = startTime / 1000; t * 1000 <= endTime; t += step) if (t >= listedAt) out.push(row(t, 30, 31, 24, 30));
      return out;
    });
    return calls;
  }
  const run = (over = {}) =>
    endReceipt({
      asset: { symbol: "HYPE", assetClass: "crypto" },
      side: "long",
      end: { at: iso(END), reason: "invalidated" },
      firstVoicedAt: iso(END - 10 * 24 * H),
      levels: { wrongIf: 20, target: null, closeRule: null },
      ...over,
    });

  test("price at end uses the last closed bar, never one after the end", async () => {
    stub();
    const r = await run();
    assert.equal(r.state, "ok");
    assert.equal(r.at.priceUsd, 30.1);
    assert.equal(r.at.priceTime, END);
    assert.equal(r.at.stale, false);
    assert.equal(r.range.high, 31);
    assert.equal(r.range.low, 24);
    assert.equal(r.range.partial, false);
    assert.equal(r.levels.agreement, "disagrees");
  });

  test("a cross in the last open bar before the end still counts", async () => {
    stub({ fine: [row(END - 60, 30, 30, 19, 19.5)] });
    assert.equal((await run()).levels.agreement, "agrees");
  });

  test("a market listed mid-thesis never gives a verdict", async () => {
    stub({ listedAt: END - 3 * 24 * H });
    const r = await run();
    assert.equal(r.range.partial, true);
    assert.equal(r.levels.agreement, "unverifiable");
  });

  test("a quiet market is stale, and one without bars has no price", async () => {
    stub({ fine: [row(END - 3 * H, 30, 30, 30, 30, 4), row(END - 60, 30, 30, 30, 30, 0)] });
    assert.equal((await run()).at.stale, true);
    stub({ fine: [] });
    assert.equal((await run()).state, "no_data");
  });

  test("a level in other units is not compared", async () => {
    assert.equal(comparableLevels({ wrongIf: 250_000, target: null }, 900), null);
    assert.deepEqual(comparableLevels({ wrongIf: 250_000, target: 950 }, 900), { wrongIf: null, target: 950 });
    stub();
    assert.equal((await run({ levels: { wrongIf: 40_000, target: null, closeRule: null } })).levels, null);
  });

  test("no exact or a delisted market -> no_feed; an unreachable list -> pending", async () => {
    stub();
    assert.equal((await run({ asset: { symbol: "ZZZ", assetClass: "crypto" } })).state, "no_feed");
    assert.equal((await run({ asset: { symbol: "OLD", assetClass: "crypto" } })).state, "no_feed");
    __setHyperliquidPostForTest(async () => {
      throw new Error("down");
    });
    assert.equal((await run()).state, "pending");
  });

  test("a receipt is fetched once; live prices carry the read time", async () => {
    const calls = stub();
    const feed = await resolveFeed({ symbol: "HYPE", assetClass: "crypto" });
    await Promise.all([priceAt(feed, END), priceAt(feed, END)]);
    await priceAt(feed, END);
    assert.equal(calls.filter((c) => c.type === "candleSnapshot").length, 1);
    const p = (await livePrices([feed])).get("HYPE");
    assert.equal(p.priceUsd, 31.5);
    assert.ok(Math.abs(p.asOf - Date.now() / 1000) < 5);
  });
});

describe("theses router guard", () => {
  async function get(path, headers) {
    const app = express();
    app.use("/theses", createThesesRouter({ originGuard: requireOwnOrigin(["https://app.example"]) }));
    const server = app.listen(0);
    try {
      const { port } = server.address();
      return await new Promise((resolve, reject) => {
        http
          .get({ port, path, headers }, (res) => {
            let body = "";
            res.on("data", (c) => (body += c));
            res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body }));
          })
          .on("error", reject);
      });
    } finally {
      server.close();
    }
  }

  test("refuses requests from other origins", async () => {
    const r = await get("/theses/status", {});
    assert.equal(r.status, 403);
    const r2 = await get("/theses/status", { origin: "https://evil.example" });
    assert.equal(r2.status, 403);
  });

  test("serves its own origin with noindex and private cache", async () => {
    const r = await get("/theses/status", { origin: "https://app.example" });
    assert.equal(r.status, 200);
    assert.match(r.headers["x-robots-tag"], /noindex/);
    assert.match(r.headers["cache-control"], /private/);
  });

  test("bad symbol and id are 404, not upstream calls", async () => {
    assert.equal((await get("/theses/asset/%3Cscript%3E", { origin: "https://app.example" })).status, 404);
    assert.equal((await get("/theses/t/abc", { origin: "https://app.example" })).status, 404);
  });
});

describe("who holds what they argue", () => {
  const backer = (direction) => ({ holding: direction ? { direction, openedAt: "2026-12-01T00:00:00.000Z" } : null });

  test("counts same side, other side and no tracked position", () => {
    assert.deepEqual(stanceOf("short", { total: 6, items: [backer("short"), backer("long"), backer(null), backer(null)] }), { shown: 4, total: 6, same: 1, opposite: 1, none: 2 });
    assert.deepEqual(stanceOf("long", null), { shown: 0, total: 0, same: 0, opposite: 0, none: 0 });
  });
});
