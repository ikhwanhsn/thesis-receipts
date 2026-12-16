import { useState, type FormEvent, type ReactNode } from "react";
import { NavLink, useNavigate } from "react-router-dom";
import {
  VERDICT_LABEL,
  fmtPct,
  fmtUsd,
  fmtUtc,
  type Chip,
  type Distance,
  type EndReason,
  type Receipt,
  type Stance,
} from "@/lib/thesesApi";
import { cn } from "@/lib/cn";

type Tone = "bull" | "bear" | "receipt" | "muted" | "info";
const TONES: Record<Tone, string> = {
  bull: "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
  bear: "border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-400",
  receipt: "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400",
  muted: "border-border/60 bg-muted/40 text-muted-foreground",
  info: "border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300",
};

export function Pill({ tone = "muted", title, children }: { tone?: Tone; title?: string; children: ReactNode }) {
  return (
    <span title={title} className={cn("inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium", TONES[tone])}>
      {children}
    </span>
  );
}

export function SidePill({ side }: { side: "long" | "short" | "both" }) {
  if (side === "long") return <Pill tone="bull">Bull</Pill>;
  if (side === "short") return <Pill tone="bear">Bear</Pill>;
  return <Pill>Technical</Pill>;
}

export function VerdictPill({ reason }: { reason: EndReason }) {
  const tone: Tone = reason === "invalidated" ? "bear" : reason === "expired" ? "muted" : "bull";
  return (
    <Pill tone={tone} title={reason === "expired" ? "Faded: nobody voiced it any more" : undefined}>
      {VERDICT_LABEL[reason]}
    </Pill>
  );
}

export function ImportanceBar({ bull, bear }: { bull: number; bear: number }) {
  const total = bull + bear;
  const pct = total > 0 ? Math.round((bull / total) * 100) : 50;
  return (
    <div className="space-y-1">
      <div className="flex h-1.5 overflow-hidden rounded-full bg-muted/60" aria-label={`Bull importance ${pct}%`}>
        <div className="bg-emerald-500/80" style={{ width: `${pct}%` }} />
        <div className="bg-red-500/80" style={{ width: `${100 - pct}%` }} />
      </div>
      <div className="flex justify-between font-mono text-[11px] tabular-nums text-muted-foreground">
        <span>bull {bull.toFixed(1)}</span>
        <span>bear {bear.toFixed(1)}</span>
      </div>
    </div>
  );
}

export function Pulse({ className }: { className?: string }) {
  return <span className={cn("inline-block animate-pulse rounded bg-muted/70", className)} />;
}

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn("rounded-xl border border-border/60 bg-card p-4 sm:p-5", className)}>{children}</div>;
}

export function Quote({ label, children }: { label?: string; children: string | null | undefined }) {
  if (!children) return null;
  return (
    <p className="whitespace-pre-line text-xs leading-relaxed text-muted-foreground">
      {label ? <span className="font-medium text-foreground/70">{label} </span> : null}
      {children}
    </p>
  );
}

/* ---------------- stance ---------------- */

/** Who holds the side they argued. One dot per backer, so 2 of 4 never looks as solid as 20 of 40. */
export function StanceView({ stance, side, loading, large }: { stance: Stance | null | undefined; side: "long" | "short" | "both"; loading?: boolean; large?: boolean }) {
  if (loading) return <Pulse className="h-8 w-full" />;
  if (!stance?.shown || side === "both") return null;
  const other = side === "long" ? "short" : "long";
  const on = side === "long" ? "bg-emerald-500" : "bg-red-500";
  return (
    <div className="space-y-1.5" title="Open positions Centaur tracks from public posts. No tracked position does not mean the trader holds nothing.">
      <div className={cn("flex flex-wrap", large ? "gap-1.5" : "gap-1")} aria-hidden>
        {Array.from({ length: stance.shown }, (_, i) => (
          <span
            key={i}
            className={cn(
              "rounded-full",
              large ? "h-3.5 w-3.5" : "h-2 w-2",
              i < stance.same ? on : i < stance.same + stance.opposite ? "bg-amber-500" : "border border-muted-foreground/50",
            )}
          />
        ))}
      </div>
      <p className={cn(large ? "text-sm" : "text-xs", "text-muted-foreground")}>
        <span className="font-semibold text-foreground">
          {stance.same} of {stance.shown} {stance.same === 1 ? "holds" : "hold"} {side}
        </span>
        {stance.opposite ? (
          <span className="text-amber-700 dark:text-amber-400">
            {" "}· {stance.opposite} {stance.opposite === 1 ? "holds" : "hold"} {other}
          </span>
        ) : null}
        {stance.none ? ` · ${stance.none} no tracked position` : ""}
      </p>
    </div>
  );
}

/* ---------------- distance chip ---------------- */

function DistanceLine({ label, level, d }: { label: string; level: number; d: Distance | null }) {
  if (!d) return null;
  return (
    <span className={d.breached ? "text-amber-700 dark:text-amber-400" : "text-foreground/80"}>
      {fmtPct(d.pct)} {d.pct >= 0 ? "above" : "below"} {label} {fmtUsd(level)}
      {d.breached ? " (past it)" : ""}
    </span>
  );
}

export function DistanceChip({ chip, loading }: { chip: Chip | undefined; loading?: boolean }) {
  if (loading) return <Pulse className="h-4 w-40" />;
  if (!chip) return null;
  if (chip.state === "paused") return <span className="text-[11px] text-muted-foreground">Levels paused (Centaur rate budget)</span>;
  const lv = chip.levels;
  const text = [lv.wrongIf != null ? `wrong-if ${fmtUsd(lv.wrongIf)}` : null, lv.target != null ? `target ${fmtUsd(lv.target)}` : null]
    .filter(Boolean)
    .join(" · ");
  if (chip.state === "no_feed") return <span className="text-[11px] text-muted-foreground">{text} · no Hyperliquid market</span>;
  if (chip.state === "pending") return <span className="text-[11px] text-muted-foreground">{text} · {chip.message}</span>;
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px]">
      <Pill tone="receipt" title="Hyperliquid perp mid price">Perp {fmtUsd(chip.price.priceUsd)}</Pill>
      {lv.wrongIf != null ? <DistanceLine label="wrong-if" level={lv.wrongIf} d={chip.wrongIf} /> : null}
      {lv.target != null ? <DistanceLine label="target" level={lv.target} d={chip.target} /> : null}
      <span className="text-muted-foreground">as of {fmtUtc(chip.price.asOf)}</span>
      {lv.closeRule ? <span className="text-muted-foreground">({lv.closeRule} close rule)</span> : null}
    </div>
  );
}

/* ---------------- receipt ---------------- */

const BAR_LABEL: Record<string, string> = { "60": "1h", "240": "4h", D: "daily", W: "weekly" };

const AGREEMENT = {
  agrees: { tone: "bull", text: "Price agrees" },
  disagrees: { tone: "bear", text: "Receipt disagrees" },
  mixed: { tone: "receipt", text: "Mixed" },
  unverifiable: { tone: "muted", text: "Not enough price data to judge" },
} as const;

function levelLine(label: string, c: NonNullable<Extract<Receipt, { state: "ok" }>["levels"]>["wrongIf"], hitWord: string) {
  if (!c) return null;
  return (
    <span className="text-muted-foreground">
      {label} {fmtUsd(c.level)}:{" "}
      {c.beyondAtStart
        ? "already past at start"
        : c.crossed
          ? `${hitWord} ~${fmtUtc(c.firstCrossAt)}`
          : `not ${hitWord} (closest ${c.missPct != null ? fmtPct(c.missPct) : "–"} away)`}
    </span>
  );
}

export function ReceiptView({ receipt, loading, compact }: { receipt: Receipt | undefined; loading?: boolean; compact?: boolean }) {
  if (loading) return <Pulse className="h-4 w-56" />;
  if (!receipt) return null;
  if (receipt.state === "no_feed") return <span className="text-xs text-muted-foreground">No Hyperliquid market for this asset</span>;
  if (receipt.state !== "ok") return <span className="text-xs text-muted-foreground">{receipt.message}</span>;
  const { at, range, levels } = receipt;
  return (
    <div className="space-y-1.5 rounded-lg border border-amber-500/20 bg-amber-500/[0.04] px-3 py-2 text-xs">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <Pill tone="receipt" title="Hyperliquid perp market price, not an oracle or exchange price">Perp price receipt</Pill>
        <span className="font-mono font-semibold tabular-nums">{fmtUsd(at.priceUsd)}</span>
        <span className="text-muted-foreground">at end · {fmtUtc(at.priceTime)}</span>
        {at.stale ? <Pill title="No trade close to the end time: this market was quiet">stale</Pill> : null}
        <span className="font-mono text-[10px] text-muted-foreground">{receipt.feed.symbol}</span>
      </div>
      {range && !compact ? (
        <div className="text-muted-foreground">
          Range while argued: <span className="font-mono tabular-nums text-foreground/80">{fmtUsd(range.low)} – {fmtUsd(range.high)}</span>{" "}
          ({range.bars} {BAR_LABEL[range.resolution] ?? range.resolution} bars)
          {range.partial ? ` · market data only from ${fmtUtc(range.from)}` : ""}
          {range.endPosition != null ? ` · ended at ${Math.round(range.endPosition * 100)}% of range` : ""}
        </div>
      ) : null}
      {levels ? (
        <div className="flex flex-wrap items-center gap-2">
          <Pill tone={AGREEMENT[levels.agreement].tone}>{AGREEMENT[levels.agreement].text}</Pill>
          {levelLine("wrong-if", levels.wrongIf, "crossed")}
          {levelLine("target", levels.target, "hit")}
        </div>
      ) : null}
      {receipt.rangeError && !compact ? <div className="text-muted-foreground">Range: {receipt.rangeError}</div> : null}
    </div>
  );
}

/* ---------------- shell ---------------- */

const TABS = [
  { to: "/theses", label: "Live debates", end: true },
  { to: "/theses/verdicts", label: "Verdicts", end: false },
];

function AssetSearch() {
  const navigate = useNavigate();
  const [value, setValue] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const s = value.trim().replace(/^\$/, "").toUpperCase();
    if (s) navigate(`/theses/asset/${encodeURIComponent(s)}`);
  };
  return (
    <form onSubmit={submit} className="flex gap-2 sm:ml-auto" role="search">
      <input
        value={value}
        onChange={(e) => setValue(e.target.value)}
        maxLength={20}
        aria-label="Ticker"
        placeholder="Ticker, e.g. NVDA"
        className="h-8 w-40 rounded-full border border-border/60 bg-background/60 px-3 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />
      <button type="submit" className="h-8 rounded-full border border-border/60 px-3 text-xs font-medium hover:bg-muted/50">
        Check
      </button>
    </form>
  );
}

export function ThesesShell({ title, subtitle, children }: { title: string; subtitle?: ReactNode; children: ReactNode }) {
  return (
    <div className="relative flex min-h-screen flex-col">
      <div className={"flex w-full flex-1 flex-col px-4 pb-16 pt-8 sm:px-6"}>
        <div className="mx-auto w-full max-w-5xl space-y-6">
          <header className="space-y-3">
            <div className="inline-flex items-center gap-2 rounded-full border border-primary/30 bg-background/60 px-3 py-1 text-xs font-medium text-muted-foreground backdrop-blur-sm">
              Thesis Receipts · Centaur theses × Hyperliquid prices
            </div>
            <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{title}</h1>
            {subtitle ? <div className="max-w-2xl text-sm leading-relaxed text-muted-foreground">{subtitle}</div> : null}
            <div className="flex flex-wrap items-center gap-2">
            <nav className="flex gap-2" aria-label="Thesis Receipts">
              {TABS.map((t) => (
                <NavLink
                  key={t.to}
                  to={t.to}
                  end={t.end}
                  className={({ isActive }) =>
                    cn(
                      "rounded-full border px-3 py-1 text-xs font-medium",
                      isActive ? "border-primary/50 bg-primary/10 text-foreground" : "border-border/60 text-muted-foreground hover:text-foreground",
                    )
                  }
                >
                  {t.label}
                </NavLink>
              ))}
            </nav>
              <AssetSearch />
            </div>
          </header>
          {children}
          <p className="text-xs leading-relaxed text-muted-foreground">
            Theses, positions and trader records: Centaur. Prices: Hyperliquid perp markets. Not financial advice. A thesis is not a trade and has no return.
          </p>
          <DataUse />
        </div>
      </div>
    </div>
  );
}

/** Attribution, method and data-use notes (shown on every Thesis Receipts page). */
export function DataUse() {
  return (
    <details className={cn("rounded-xl border border-border/60 bg-card p-4 text-xs leading-relaxed text-muted-foreground")}>
      <summary className="cursor-pointer font-medium text-foreground/80">How receipts work and what data is used</summary>
      <div className="mt-3 space-y-2">
        <p>
          Theses come from <a className="underline" href="https://centaur.io" target="_blank" rel="noopener noreferrer">Centaur</a>, which turns public
          traders&apos; posts on X and Telegram into falsifiable bull and bear arguments. For each thesis that ended, Syra reads the last
          Hyperliquid perp price before the end and the candles from the first time it was voiced to its end (capped at 90 days). These are perp
          market prices, not an oracle: for stocks and indices they can differ from the exchange price. Assets without a Hyperliquid market get no receipt.
        </p>
        <p>
          &quot;Holds&quot; means Centaur tracks an open position for that trader on that asset, read from their public posts. It may come from another
          thesis, and traders can hold things they never posted. Theses on an asset Centaur tracks no positions for, such as a broad theme, show no dots and are not counted. A trader&apos;s record is Centaur&apos;s own figure: the share of their scored calls
          that were up 7 days later, across all assets. Syra computes no returns.
        </p>
        <p>
          When a backer named a numeric level, the receipt checks whether price crossed it: intrabar touch, or a daily/weekly close if the trader set
          that rule. Long: wrong-if below, target above; short is the reverse. &quot;Receipt disagrees&quot; appears only when a verdict needs a level
          and price says otherwise. Faded theses are not judged. A level price had already passed when the window opened is not counted, and a market
          listed after the thesis started, or a stock that split since, never gives a verdict.
        </p>
        <p>
          Data use: Centaur data is held in memory for at most 10 minutes, shown only on these pages, never stored, never offered as an API, never sent
          to Hyperliquid or any LLM. Syra stores only price data (market, time, price, candles). Hyperliquid receives a market name and timestamps.
          Thesis and post text is shown as plain text; source posts are links.
        </p>
      </div>
    </details>
  );
}
