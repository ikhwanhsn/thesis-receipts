import { Link, useSearchParams } from "react-router-dom";
import { Button } from "@/components/Button";
import { Card, DistanceChip, ImportanceBar, Pill, Pulse, Quote, SidePill, ThesesShell } from "@/components/ThesesUi";
import { timeAgo, useLiveChips, useLiveDebates, type AssetClass, type Chip, type Debate, type ThesisView } from "@/lib/thesesApi";
import { cn } from "@/lib/cn";

const CLASSES: { key: AssetClass; label: string }[] = [
  { key: "all", label: "All" },
  { key: "equities", label: "Equities" },
  { key: "crypto", label: "Crypto" },
  { key: "commodities", label: "Commodities" },
  { key: "fx", label: "FX" },
];

export default function ThesesLivePage() {
  const [params, setParams] = useSearchParams();
  const cls = (CLASSES.find((c) => c.key === params.get("class"))?.key ?? "all") as AssetClass;
  const q = useLiveDebates(cls);
  const chips = useLiveChips(cls, q.isSuccess);

  return (
    <ThesesShell
      title="Who argued what, and what the price says"
      subtitle="Bull and bear theses public traders are arguing right now, tracked by Centaur. Where a trader named a price level, the chip shows how far the live Hyperliquid perp price sits from it."
    >
      <div className="flex flex-wrap items-center gap-2">
        {CLASSES.map((c) => (
          <Button
            key={c.key}
            variant={cls === c.key ? "default" : "outline"}
            onClick={() => setParams(c.key === "all" ? {} : { class: c.key }, { replace: true })}
          >
            {c.label}
          </Button>
        ))}
        {q.data ? (
          <span className="ml-auto text-xs text-muted-foreground">
            {q.data.totalLive} live theses (Centaur&apos;s top 50 by importance) · {q.data.debates.length} debates
          </span>
        ) : null}
      </div>

      {q.isLoading ? (
        <div className="grid gap-4 md:grid-cols-2">
          {Array.from({ length: 4 }, (_, i) => (
            <Card key={i} className="space-y-3">
              <Pulse className="h-5 w-24" />
              <Pulse className="h-4 w-full" />
              <Pulse className="h-24 w-full" />
            </Card>
          ))}
        </div>
      ) : q.isError ? (
        <Card className="text-center text-sm">
          <p className="font-medium text-destructive">Could not load live debates.</p>
          <p className="mt-1 text-xs text-muted-foreground">{(q.error as Error).message}</p>
          <Button variant="outline" className="mt-3" onClick={() => void q.refetch()}>
            Retry
          </Button>
        </Card>
      ) : !q.data?.debates.length ? (
        <Card className="text-center text-sm text-muted-foreground">No live theses in this class right now.</Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {q.data.debates.map((d) => (
            <DebateCard key={d.key} d={d} chips={chips.data?.chips} chipsLoading={chips.isLoading} />
          ))}
        </div>
      )}
    </ThesesShell>
  );
}

function DebateCard({ d, chips, chipsLoading }: { d: Debate; chips?: Record<string, Chip>; chipsLoading: boolean }) {
  return (
    <Card className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {d.asset ? (
            <Link to={`/theses/asset/${encodeURIComponent(d.asset.symbol)}`} className="font-semibold hover:underline">
              {d.asset.symbol}
            </Link>
          ) : (
            <span className="font-semibold">Asset</span>
          )}
          {d.asset ? <Pill>{d.asset.assetClass}</Pill> : null}
          {d.bull && d.bear ? <Pill tone="info">contested</Pill> : null}
        </div>
        <span className="text-[11px] text-muted-foreground">newest voice {timeAgo(d.newestVoiceAt)}</span>
      </div>
      {d.crux ? <p className="text-sm">{d.crux}</p> : null}
      <ImportanceBar bull={d.bullImportance} bear={d.bearImportance} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Side label="bull" t={d.bull} count={d.bullCount} chip={d.bull ? chips?.[d.bull.id] : undefined} chipsLoading={chipsLoading} />
        <Side label="bear" t={d.bear} count={d.bearCount} chip={d.bear ? chips?.[d.bear.id] : undefined} chipsLoading={chipsLoading} />
      </div>
      <p className="text-[11px] text-muted-foreground">{d.backers} backers across both sides</p>
    </Card>
  );
}

function Side({ label, t, count, chip, chipsLoading }: { label: string; t: ThesisView | null; count: number; chip?: Chip; chipsLoading: boolean }) {
  if (!t) {
    return <div className="rounded-lg border border-dashed border-border/60 p-3 text-xs text-muted-foreground">No {label} thesis</div>;
  }
  return (
    <div className={cn("space-y-2 rounded-lg border border-border/50 bg-background/50 p-3")}>
      <div className="flex items-center gap-2">
        <SidePill side={t.side} />
        <span className="text-[11px] text-muted-foreground">
          {count} {count === 1 ? "thesis" : "theses"} · {t.horizon ?? "no horizon"}
        </span>
      </div>
      <Link to={`/theses/t/${t.id}`} className="block text-sm font-medium hover:underline">
        {t.title || t.statement}
      </Link>
      <Quote label="Wrong if:">{t.wrongIf}</Quote>
      <DistanceChip chip={chip} loading={chipsLoading} />
    </div>
  );
}
