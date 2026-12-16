import { useQuery } from "@tanstack/react-query";

/**
 * Thesis Receipts page data. Centaur theses come from this app's server (in memory only,
 * own origins only); price receipts are Hyperliquid perp prices. Never cache these in localStorage.
 */

const BASE = "/api/theses";

async function get<T>(path: string): Promise<T> {
  const res = await fetch(`${BASE}${path}`, { credentials: "omit" });
  const body = (await res.json().catch(() => ({}))) as { success?: boolean; data?: T; error?: string };
  if (!res.ok || body.success === false) throw new Error(body.error || `Request failed (${res.status})`);
  return body.data as T;
}

export type AssetClass = "all" | "equities" | "crypto" | "commodities" | "fx";
export type EndReason = "invalidated" | "target_hit" | "expired" | "played_out";

export type AssetRef = { id: number; symbol: string; name: string; assetClass: string } | null;

export type ThesisView = {
  id: number;
  side: "long" | "short" | "both";
  title: string;
  statement: string;
  mustBeTrue: string | null;
  wrongIf: string | null;
  category: string;
  horizon: string | null;
  status: string;
  importance: number;
  backerCount: number;
  firstVoicedAt: string | null;
  lastSupportAt: string | null;
  end: {
    at: string;
    reason: EndReason;
    silenceDays: number | null;
    citations: { title: string; url: string }[];
  } | null;
};

export type Debate = {
  key: string;
  crux: string | null;
  asset: AssetRef;
  bullImportance: number;
  bearImportance: number;
  bullCount: number;
  bearCount: number;
  backers: number;
  newestVoiceAt: string | null;
  bull: ThesisView | null;
  bear: ThesisView | null;
};

export type Levels = { wrongIf: number | null; target: number | null; closeRule: "daily" | "weekly" | null; reasonsWithLevel: number };
export type Distance = { pct: number; breached: boolean };
export type LivePrice = { priceUsd: number; asOf: number };

export type Chip =
  | { state: "paused" }
  | { state: "no_feed"; levels: Levels }
  | { state: "pending"; levels: Levels; message: string }
  | { state: "ok"; levels: Levels; price: LivePrice; wrongIf: Distance | null; target: Distance | null };

export type LevelCheck = {
  level: number;
  direction: "up" | "down";
  mode: "touch" | "close";
  crossed: boolean;
  firstCrossAt: number | null;
  firstCrossPrice: number | null;
  beyondAtStart: boolean;
  missPct: number | null;
};

export type Receipt =
  | { state: "no_feed" }
  | { state: "pending" | "no_data"; message: string }
  | {
      state: "ok";
      feed: { id: string; symbol: string };
      at: { requestedTs: number; priceUsd: number; priceTime: number; stale: boolean; source: string };
      range: { low: number; lowAt: number; high: number; highAt: number; bars: number; resolution: string; partial: boolean; from: number; endPosition: number | null } | null;
      rangeError: string | null;
      levels: { wrongIf: LevelCheck | null; target: LevelCheck | null; agreement: "agrees" | "disagrees" | "mixed" | "unverifiable" } | null;
    };

export type VerdictsData = {
  total: number;
  windowDays: number;
  capped: boolean;
  counts: { played: number; invalidated: number; faded: number };
  items: (ThesisView & { asset: AssetRef })[];
};

export type ReceiptSummary = {
  withReceipt: number;
  noFeed: number;
  noData: number;
  pending: number;
  withLevel: number;
  levelsPaused: number;
  agrees: number;
  disagrees: number;
  mixed: number;
};

/** Backers Centaur shows for a thesis, by the open position it tracks for them on that asset. */
export type Stance = { shown: number; total: number; same: number; opposite: number; none: number };
/** Centaur's own 7-day record for a trader. */
export type TraderRecord = { winRate: number; calls: number; thin: boolean };

export type AssetData = { asset: NonNullable<AssetRef>; asOfDay: string | null; live: ThesisView[]; ended: ThesisView[] };
export type AssetExtras = {
  chips: Record<string, Chip>;
  receipts: Record<string, Receipt>;
  stances?: Record<string, Stance>;
  live: { feed: { id: string; symbol: string } | null; feedError?: boolean; price: LivePrice | null };
};

export type ThesisDetail = {
  thesis: ThesisView;
  asset: AssetRef;
  levels: Levels | null;
  receipt: Receipt | null;
  stance?: Stance | null;
  contextNote: { text: string; citations: { title: string; url: string }[] } | null;
  backersTotal: number;
  backers: {
    traderId: number;
    traderName: string;
    weight: number;
    lastVoicedAt: string;
    holding: "long" | "short" | null;
    heldSince?: string | null;
    record?: TraderRecord | null;
    reasons: {
      id: number;
      horizon: string;
      writtenAt: string;
      wrongIfLevel: number | null;
      targetLevel: number | null;
      wrongIfClose: string | null;
      statement: string | null;
      sourceUrl: string | null;
    }[];
  }[];
};

const STALE = 60_000;

export const useLiveDebates = (cls: AssetClass) =>
  useQuery({ queryKey: ["theses", "live", cls], queryFn: () => get<{ totalLive: number; debates: Debate[] }>(`/live?class=${cls}`), staleTime: STALE });

export const useLiveChips = (cls: AssetClass, enabled: boolean) =>
  useQuery({
    queryKey: ["theses", "live-levels", cls],
    queryFn: () => get<{ chips: Record<string, Chip>; stances?: Record<string, Stance>; stanceTotal?: { theses: number; backers: number; same: number; opposite: number } }>(`/live/levels?class=${cls}`),
    staleTime: STALE,
    refetchInterval: 120_000,
    enabled,
  });

export const useVerdicts = () => useQuery({ queryKey: ["theses", "verdicts"], queryFn: () => get<VerdictsData>("/verdicts"), staleTime: STALE });

export const useVerdictReceipts = (enabled: boolean) =>
  useQuery({
    queryKey: ["theses", "verdict-receipts"],
    queryFn: () => get<{ receipts: Record<string, Receipt>; summary: ReceiptSummary; stances?: Record<string, Stance>; invalidatedHeld?: { theses: number; backers: number; same: number } }>("/verdicts/receipts"),
    staleTime: 5 * 60_000,
    // Receipts not read yet load in the background on the server: ask again until none are left.
    refetchInterval: (q) => (q.state.data?.summary.pending ? 15_000 : false),
    enabled,
  });

export const useAssetTheses = (symbol: string) =>
  useQuery({ queryKey: ["theses", "asset", symbol], queryFn: () => get<AssetData>(`/asset/${encodeURIComponent(symbol)}`), staleTime: STALE });

export const useAssetExtras = (symbol: string, enabled: boolean) =>
  useQuery({
    queryKey: ["theses", "asset-extras", symbol],
    queryFn: () => get<AssetExtras>(`/asset/${encodeURIComponent(symbol)}/extras`),
    staleTime: STALE,
    refetchInterval: (q) => (Object.values(q.state.data?.receipts ?? {}).some((r) => r.state === "pending") ? 15_000 : false),
    enabled,
  });

export const useThesisDetail = (id: number) =>
  useQuery({
    queryKey: ["theses", "t", id],
    queryFn: () => get<ThesisDetail | { paused: true }>(`/t/${id}`),
    staleTime: STALE,
    refetchInterval: (q) => {
      const d = q.state.data;
      return d && "receipt" in d && d.receipt?.state === "pending" ? 15_000 : false;
    },
    enabled: Number.isInteger(id) && id > 0,
  });

/* ---------------- formatting ---------------- */

export function fmtUsd(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return "–";
  const abs = Math.abs(n);
  const d = abs >= 1000 ? 0 : abs >= 1 ? 2 : abs >= 0.01 ? 4 : 6;
  return `$${n.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d })}`;
}

export function fmtPct(n: number): string {
  const a = Math.abs(n);
  return `${a >= 10 ? a.toFixed(1) : a.toFixed(2)}%`;
}

export function fmtUtc(v: string | number | null | undefined): string {
  if (v == null) return "–";
  const d = typeof v === "number" ? new Date(v * 1000) : new Date(v);
  return `${d.toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "UTC" })} UTC`;
}

export function fmtDay(v: string | null | undefined): string {
  if (!v) return "–";
  return new Date(v).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

export function timeAgo(v: string | null | undefined): string {
  if (!v) return "–";
  const s = Math.max(0, (Date.now() - Date.parse(v)) / 1000);
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86_400) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86_400)}d ago`;
}

/** Only http(s) links from untrusted Centaur data. */
export function safeHref(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch {
    return null;
  }
}

/** Opens X with a draft the reader can edit. Counts only: no thesis text, no trader names. */
export function shareOnXUrl(t: ThesisView, asset: AssetRef, s: Stance | null | undefined): string {
  const side = t.side === "short" ? "short" : "long";
  const argued = `${s?.shown ?? t.backerCount} ${(s?.shown ?? t.backerCount) === 1 ? "trader" : "traders"} argued a ${t.side === "short" ? "bear" : "bull"} thesis on ${asset?.symbol ?? "this asset"}.`;
  const ended = t.end ? ` It ended: ${VERDICT_LABEL[t.end.reason].toLowerCase()}.` : "";
  const held = s?.shown ? ` ${s.same} of ${s.shown} ${s.same === 1 ? "has" : "have"} a tracked ${side} today.` : "";
  const q = new URLSearchParams({ text: `${argued}${ended}${held}`, url: `${window.location.origin}/theses/t/${t.id}` });
  return `https://x.com/intent/post?${q}`;
}

export const VERDICT_LABEL: Record<EndReason, string> = {
  target_hit: "Played out",
  played_out: "Played out",
  invalidated: "Invalidated",
  expired: "Faded",
};
