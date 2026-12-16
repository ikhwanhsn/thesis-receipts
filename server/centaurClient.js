/**
 * Centaur v2 read client (schemas from https://api.centaur.io/v2/openapi.json, v2.0.0).
 *
 * ToU 4.3.1 / 4.5.6: responses are kept only in this in-memory cache (TTL <= 10 min)
 * and never persisted. zod objects strip unknown keys, so only whitelisted fields
 * ever reach a page.
 */
import { z } from "zod";
import { THESIS_RECEIPTS as CFG } from "./config.js";

const MAX_TTL_MS = 10 * 60 * 1000;

const iso = z.string();
const Citation = z.object({ title: z.string(), url: z.string(), publishedOn: z.string().nullable() });
const End = z.object({
  at: iso,
  reason: z.enum(["invalidated", "target_hit", "expired", "played_out"]),
  silenceDays: z.number().nullable(),
  check: z.object({ citations: z.array(Citation) }).optional(),
});
const thesisCore = {
  id: z.number().int(),
  kind: z.enum(["standard", "technical"]),
  side: z.enum(["long", "short", "both"]),
  title: z.string(),
  statement: z.string(),
  category: z.string(),
  horizon: z.string().nullable(),
  mustBeTrue: z.string().nullable(),
  wrongIf: z.string().nullable(),
  status: z.string(),
  importance: z.number(),
  backerCount: z.number().int(),
  firstVoicedAt: iso.nullable(),
  lastSupportAt: iso.nullable(),
  end: End.nullable(),
  debate: z.object({ id: z.number().int(), crux: z.string() }).nullable(),
};
export const Thesis = z.object({ ...thesisCore, assetId: z.number().int() });
const AssetThesis = z.object(thesisCore);

const Reason = z.object({
  id: z.number().int(),
  horizon: z.string(),
  wrongIfLevel: z.number().nullable(),
  wrongIfClose: z.enum(["daily", "weekly"]).nullable(),
  targetLevel: z.number().nullable(),
  messageWrittenAt: iso,
  source: z.object({ messageId: z.string(), statement: z.string() }).nullable(),
});
const Backer = z.object({
  traderId: z.number().int(),
  traderName: z.string(),
  weight: z.number(),
  lastVoicedAt: iso,
  holding: z.object({ direction: z.enum(["long", "short"]), openedAt: iso }).nullable(),
  reasons: z.array(Reason),
});

const ListMeta = z.object({ hasMore: z.boolean(), nextCursor: z.string().nullable() });
export const Asset = z.object({
  id: z.number().int(),
  name: z.string(),
  symbol: z.string(),
  assetClass: z.enum(["crypto", "equities", "commodities", "fx", "other"]),
  resolvedAssetClass: z.string(),
});

const Schemas = {
  thesisList: z.object({ theses: z.array(Thesis) }),
  assetTheses: z.object({
    assetId: z.number().int(),
    generation: z.object({ asOfDay: z.string().nullable() }).nullable(),
    theses: z.array(AssetThesis),
  }),
  thesisDetail: z.object({
    thesis: Thesis.nullable(),
    backers: z.object({ items: z.array(Backer), total: z.number().int() }).nullable(),
    contextNote: z.object({ text: z.string(), citations: z.array(Citation) }).optional(),
  }),
  assets: z.object({ results: z.array(Asset), meta: ListMeta }),
  traderStats: z.object({
    results: z.array(
      z.object({
        traderId: z.number().int(),
        summary: z.object({
          timeBasedPerformances: z.object({
            "7D": z.object({ winRatePercentage: z.number().nullable(), positionsCount: z.number().int() }).nullish(),
          }),
        }),
      }),
    ),
  }),
  messages: z.object({
    results: z.array(
      z.object({ id: z.string(), source: z.object({ preview: z.object({ url: z.string().nullable() }) }) }),
    ),
  }),
};

export class CentaurError extends Error {
  constructor(status, code, message, requestId = null, retryAfter = null) {
    super(message);
    this.name = "CentaurError";
    this.status = status;
    this.code = code;
    this.requestId = requestId;
    this.retryAfter = retryAfter;
  }

  /** Safe for visitors: never includes the key. */
  get publicMessage() {
    const ref = this.requestId ? ` (ref ${this.requestId})` : "";
    switch (this.code) {
      case "NO_KEY":
        return "Centaur is not configured on this server.";
      case "UNAUTHORIZED":
        return `Centaur rejected the API key${ref}.`;
      case "FORBIDDEN":
        return `The Centaur key lacks the scope for this data${ref}.`;
      case "RATE_LIMITED":
        return `Centaur rate limit reached, try again in ${this.retryAfter ?? 60}s${ref}.`;
      case "SCHEMA_MISMATCH":
        return `Centaur returned an unexpected shape${ref}.`;
      case "TIMEOUT":
      case "NETWORK":
        return "Could not reach Centaur. Try again shortly.";
      default:
        return `Centaur error ${this.status}${ref}.`;
    }
  }
}

export const centaurStats = { calls: 0, cacheHits: 0, errors: 0, lastOkAt: null, lastError: null };

/* Calls in the last hour (to keep under the key's 1000/h). */
const callTimes = [];
export function callsLastHour(now = Date.now()) {
  while (callTimes.length && callTimes[0] < now - 3_600_000) callTimes.shift();
  return callTimes.length;
}

const cache = new Map();
const inflight = new Map();
export function __resetCentaurForTest() {
  cache.clear();
  inflight.clear();
  callTimes.length = 0;
}

function buildUrl(path, params) {
  const url = new URL(CFG.centaurBaseUrl.replace(/\/$/, "") + path);
  for (const k of Object.keys(params).sort()) {
    const v = params[k];
    if (v === undefined || v === null) continue;
    url.searchParams.set(k, Array.isArray(v) ? v.join(",") : String(v));
  }
  return url.toString();
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchOnce(url, apiKey, fetchImpl) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), CFG.centaurTimeoutMs);
  let res;
  try {
    centaurStats.calls++;
    callTimes.push(Date.now());
    res = await fetchImpl(url, { headers: { "x-api-key": apiKey, accept: "application/json" }, signal: ctrl.signal });
  } catch (err) {
    throw new CentaurError(0, ctrl.signal.aborted ? "TIMEOUT" : "NETWORK", err instanceof Error ? err.message : String(err));
  } finally {
    clearTimeout(timer);
  }
  const requestId = res.headers.get("x-request-id");
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    const retryAfter = Number(res.headers.get("retry-after"));
    throw new CentaurError(
      res.status,
      body?.error?.code || (res.status === 429 ? "RATE_LIMITED" : `HTTP_${res.status}`),
      body?.error?.message || `HTTP ${res.status}`,
      body?.requestId || requestId,
      Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : null,
    );
  }
  return { body, requestId };
}

/**
 * GET + unwrap {success,data,requestId} + validate. One retry on 429/5xx (Retry-After, max 10 s).
 * @param {{ ttlMs?: number; fetchImpl?: typeof fetch; apiKey?: string }} [opts]
 */
export async function centaurGet(path, params, schema, opts = {}) {
  const apiKey = opts.apiKey ?? process.env.CENTAUR_API_KEY ?? "";
  if (!apiKey) throw new CentaurError(503, "NO_KEY", "CENTAUR_API_KEY is not set");
  const url = buildUrl(path, params);
  const ttl = Math.min(opts.ttlMs ?? CFG.centaurListTtlMs, MAX_TTL_MS);
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < ttl) {
    centaurStats.cacheHits++;
    return hit.value;
  }
  if (inflight.has(url)) return inflight.get(url);

  const run = (async () => {
    for (let attempt = 0; ; attempt++) {
      try {
        const { body, requestId } = await fetchOnce(url, apiKey, opts.fetchImpl ?? fetch);
        const parsed = schema.safeParse(body?.data);
        if (!parsed.success) {
          const issue = parsed.error.issues[0];
          throw new CentaurError(200, "SCHEMA_MISMATCH", `${path}: ${issue?.path.join(".")} ${issue?.message}`, body?.requestId || requestId);
        }
        centaurStats.lastOkAt = new Date().toISOString();
        cache.set(url, { at: Date.now(), value: parsed.data });
        return parsed.data;
      } catch (err) {
        if (err instanceof CentaurError) {
          centaurStats.errors++;
          centaurStats.lastError = { code: err.code, at: new Date().toISOString(), requestId: err.requestId };
          if (attempt === 0 && (err.code === "RATE_LIMITED" || err.status >= 500)) {
            await sleep(Math.min((err.retryAfter ?? 2) * 1000, 10_000));
            continue;
          }
        }
        throw err;
      }
    }
  })();
  inflight.set(url, run);
  try {
    return await run;
  } finally {
    inflight.delete(url);
  }
}

export const centaur = {
  live: (opts) =>
    centaurGet("/theses", { limit: 50, side: ["long", "short"], status: ["active", "emerging"] }, Schemas.thesisList, opts),
  ended: (opts) => centaurGet("/theses", { limit: 50, state: "ended", side: ["long", "short"] }, Schemas.thesisList, opts),
  assetTheses: (assetId, state, opts) =>
    centaurGet(`/assets/${Number(assetId)}/theses`, { limit: 50, state }, Schemas.assetTheses, opts),
  detail: (thesisId, opts) =>
    centaurGet(`/theses/${Number(thesisId)}`, { backerLimit: 50 }, Schemas.thesisDetail, { ttlMs: CFG.centaurDetailTtlMs, ...opts }),
  assetsById: (ids, opts) => {
    const uniq = [...new Set(ids.map(Number))].sort((a, b) => a - b);
    return centaurGet("/assets", { assetIds: uniq, limit: Math.min(200, Math.max(20, uniq.length)) }, Schemas.assets, opts);
  },
  searchAssets: (q, opts) => centaurGet("/assets", { search: q, limit: 20 }, Schemas.assets, opts),
  /** Centaur's own track record per trader (default window), up to 50 at a time. */
  traderStats: (ids, opts) =>
    centaurGet("/traders/stats", { traderIds: [...new Set(ids)].sort((a, b) => a - b) }, Schemas.traderStats, { ttlMs: CFG.centaurDetailTtlMs, ...opts }),
  messages: (ids, opts) => centaurGet("/messages", { ids, limit: Math.min(200, ids.length) }, Schemas.messages, opts),
};
