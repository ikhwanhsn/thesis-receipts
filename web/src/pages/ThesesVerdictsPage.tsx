import { useState } from "react";
import { Link } from "react-router-dom";
import { Button } from "@/components/Button";
import { Card, Pill, Pulse, Quote, ReceiptView, SidePill, StanceView, ThesesShell, VerdictPill } from "@/components/ThesesUi";
import { fmtDay, safeHref, useVerdictReceipts, useVerdicts, type ReceiptSummary } from "@/lib/thesesApi";
import { useDocumentMeta } from "@/lib/useDocumentMeta";

type Filter = "all" | "played" | "invalidated" | "faded" | "held" | "disagrees";

export default function ThesesVerdictsPage() {
  const [filter, setFilter] = useState<Filter>("all");
  const q = useVerdicts();
  const r = useVerdictReceipts(q.isSuccess);
  const receipts = r.data?.receipts;

  const items = (q.data?.items ?? []).filter((t) => {
    const reason = t.end?.reason;
    if (filter === "all") return true;
    if (filter === "played") return reason === "played_out" || reason === "target_hit";
    if (filter === "faded") return reason === "expired";
    if (filter === "invalidated") return reason === "invalidated";
    if (filter === "held") return reason === "invalidated" && (r.data?.stances?.[t.id]?.same ?? 0) > 0;
    const rec = receipts?.[t.id];
    return rec?.state === "ok" && rec.levels?.agreement === "disagrees";
  });

  const held = r.data?.invalidatedHeld;
  useDocumentMeta({
    title: "Verdicts with price receipts | Thesis Receipts by Syra",
    description: "Trader theses that ended, the price when they ended, and how many backers have a position today.",
  });

  return (
    <ThesesShell
      title="The argument ended. Did they leave?"
      subtitle="Centaur ends a thesis as played out, invalidated or faded. Where the asset trades on Hyperliquid, Syra adds a price receipt: the perp price when it ended and the range while it was argued."
    >
      <Card className="space-y-2 text-sm">
        {held?.backers ? (
          <p className="pb-1 text-base">
            <span className="font-mono text-2xl font-semibold tabular-nums">{held.same}</span> of{" "}
            <span className="font-mono text-2xl font-semibold tabular-nums">{held.backers}</span> backings of invalidated theses have a tracked position on
            that side today.
          </p>
        ) : null}
        {q.data ? (
          <p>
            <span className="font-semibold">{q.data.total}</span> theses ended in the last {q.data.windowDays} days
            {q.data.capped ? " (Centaur returns the newest 50)" : ""}:{" "}
            <span className="text-emerald-600 dark:text-emerald-400">{q.data.counts.played} played out</span>,{" "}
            <span className="text-red-600 dark:text-red-400">{q.data.counts.invalidated} invalidated</span>, {q.data.counts.faded} faded.{" "}
            {q.data.total < 20 ? <Pill tone="receipt">small sample</Pill> : null}
          </p>
        ) : (
          <Pulse className="h-4 w-80" />
        )}
        {r.data ? <Summary s={r.data.summary} total={q.data?.total ?? 0} /> : q.isSuccess ? <Pulse className="h-4 w-96" /> : null}
      </Card>

      <div className="flex flex-wrap gap-2">
        {(
          [
            ["all", "All"],
            ["played", "Played out"],
            ["invalidated", "Invalidated"],
            ["faded", "Faded"],
            ["held", "Invalidated, but held"],
            ["disagrees", "Receipt disagrees"],
          ] as const
        ).map(([k, label]) => (
          <Button key={k} type="button" variant={filter === k ? "default" : "outline"} onClick={() => setFilter(k)}>
            {label}
          </Button>
        ))}
      </div>

      {q.isLoading ? (
        <div className="space-y-3">
          {Array.from({ length: 4 }, (_, i) => (
            <Card key={i} className="space-y-2">
              <Pulse className="h-4 w-40" />
              <Pulse className="h-4 w-full" />
            </Card>
          ))}
        </div>
      ) : q.isError ? (
        <Card className="text-center text-sm">
          <p className="font-medium text-destructive">Could not load verdicts.</p>
          <p className="mt-1 text-xs text-muted-foreground">{(q.error as Error).message}</p>
        </Card>
      ) : items.length === 0 ? (
        <Card className="text-center text-sm text-muted-foreground">
          {(filter === "disagrees" || filter === "held") && !r.data ? "Receipts are still loading." : "Nothing for this filter in the last 30 days."}
        </Card>
      ) : (
        <ol className="space-y-3">
          {items.map((t) => (
            <li key={t.id}>
              <Card className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  {t.asset ? (
                    <Link to={`/theses/asset/${encodeURIComponent(t.asset.symbol)}`} className="font-semibold hover:underline">
                      {t.asset.symbol}
                    </Link>
                  ) : null}
                  <SidePill side={t.side} />
                  {t.end ? <VerdictPill reason={t.end.reason} /> : null}
                  <span className="text-xs text-muted-foreground">
                    ended {fmtDay(t.end?.at)}
                    {t.end?.silenceDays ? ` · silent ${Math.round(t.end.silenceDays)}d` : ""} · voiced since {fmtDay(t.firstVoicedAt)}
                  </span>
                </div>
                <Link to={`/theses/t/${t.id}`} className="block text-sm font-medium hover:underline">
                  {t.title || t.statement}
                </Link>
                <Quote label="Wrong if:">{t.wrongIf}</Quote>
                <StanceView stance={r.data?.stances?.[t.id]} side={t.side} loading={r.isLoading} />
                <ReceiptView receipt={receipts?.[t.id]} loading={r.isLoading || (!r.data && q.isSuccess && !r.isError)} />
                {t.end?.citations.length ? (
                  <p className="flex flex-wrap gap-x-3 text-[11px] text-muted-foreground">
                    Centaur check:
                    {t.end.citations.map((c, i) => {
                      const href = safeHref(c.url);
                      return href ? (
                        <a key={i} href={href} target="_blank" rel="noopener noreferrer nofollow" className="underline">
                          {c.title.slice(0, 60) || "source"}
                        </a>
                      ) : null;
                    })}
                  </p>
                ) : null}
              </Card>
            </li>
          ))}
        </ol>
      )}
    </ThesesShell>
  );
}

function Summary({ s, total }: { s: ReceiptSummary; total: number }) {
  const checked = s.agrees + s.disagrees + s.mixed;
  return (
    <div className="space-y-1 text-muted-foreground">
      <p>
        Receipts: <span className="text-amber-700 dark:text-amber-400">{s.withReceipt} with a price at end</span>
        {s.noFeed ? `, ${s.noFeed} with no Hyperliquid market` : ""}
        {s.noData ? `, ${s.noData} not listed yet at the end` : ""}
        {s.pending ? `, ${s.pending} loading` : ""}.
      </p>
      <p>
        {s.withLevel} of {total} named a numeric price level
        {s.levelsPaused ? ` (${s.levelsPaused} not checked: Centaur rate budget)` : ""}
        {checked ? (
          <>
            : {s.agrees} confirmed by price,{" "}
            <span className={s.disagrees ? "text-red-600 dark:text-red-400" : ""}>{s.disagrees} where the receipt disagrees</span>
            {s.mixed ? `, ${s.mixed} mixed` : ""}
          </>
        ) : null}
        . Most theses are argued in words, so most receipts are a price at end plus the range, not a level check.
      </p>
    </div>
  );
}
