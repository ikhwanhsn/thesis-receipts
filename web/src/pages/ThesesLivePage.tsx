import { Link, useSearchParams } from "react-router-dom";
import { Button } from "@/components/Button";
import { Card, DistanceChip, ImportanceBar, Pill, Pulse, Quote, SidePill, StanceView, ThesesShell } from "@/components/ThesesUi";
import { timeAgo, useLiveChips, useLiveDebates, type AssetClass, type Chip, type Debate, type Stance, type ThesisView } from "@/lib/thesesApi";
import { useDocumentMeta } from "@/lib/useDocumentMeta";
import { cn } from "@/lib/cn";

type Order = "argued" | "held" | "talk";
const ORDERS: { key: Order; label: string }[] = [
  { key: "argued", label: "Most argued" },
  { key: "held", label: "Most held" },
  { key: "talk", label: "Least held" },
];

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

  const order = ORDERS.find((o) => o.key === params.get("order"))?.key ?? "argued";
  const stances = chips.data?.stances;
  const total = chips.data?.stanceTotal;
  const heldShare = (d: Debate) => {
    const s = [d.bull, d.bear].map((t) => (t ? stances?.[t.id] : undefined)).filter((x): x is Stance => Boolean(x));
    const n = s.reduce((a, x) => a + x.shown, 0);
    return n ? s.reduce((a, x) => a + x.same, 0) / n : null;
  };
  // Held orders compare groups, so debates with under 5 backers shown go last.
  const small = (d: Debate) => [d.bull, d.bear].reduce((a, t) => a + (t ? (stances?.[t.id]?.shown ?? 0) : 0), 0) < 5;
  const debates =
    order === "argued" || !stances
      ? (q.data?.debates ?? [])
      : (q.data?.debates ?? [])
          .slice()
          .sort((a, b) => Number(small(a)) - Number(small(b)) || ((heldShare(b) ?? 0) - (heldShare(a) ?? 0)) * (order === "held" ? 1 : -1));
  const set = (k: "class" | "order", v: string | null) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v);
    else next.delete(k);
    setParams(next, { replace: true });
  };
  useDocumentMeta({
    title: "Thesis Receipts: do traders hold what they argue? | Syra",
    description: "Public traders' bull and bear theses, who holds a position on them, and what the price did.",
  });

  return (
    <ThesesShell
      title="They argued it. Do they hold it?"
      subtitle="Every thesis here was argued in public. Each dot is one backer: filled if Centaur tracks an open position on the side they argued, empty if not. When a thesis ends, it gets a price receipt."
    >
      {total?.backers ? (
        <p className="text-sm">
          Right now <span className="font-mono text-2xl font-semibold tabular-nums">{total.same}</span> of{" "}
          <span className="font-mono text-2xl font-semibold tabular-nums">{total.backers}</span> backings come with a tracked position on that side
          {total.opposite ? `, and ${total.opposite} with one on the other side` : ""}.{" "}
          <span className="text-muted-foreground">Leading theses of {q.data?.debates.length ?? 0} debates; a trader can back several.</span>
        </p>
      ) : chips.isLoading ? (
        <Pulse className="h-8 w-80 max-w-full" />
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        {CLASSES.map((c) => (
          <Button
            key={c.key}
            type="button"
           
            variant={cls === c.key ? "default" : "outline"}
            onClick={() => set("class", c.key === "all" ? null : c.key)}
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

      <div className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
        {ORDERS.map((o) => (
          <button
            key={o.key}
            type="button"
            disabled={o.key !== "argued" && !stances}
            aria-pressed={order === o.key}
            onClick={() => set("order", o.key === "argued" ? null : o.key)}
            className={cn("rounded-full px-2.5 py-1 hover:text-foreground disabled:opacity-50", order === o.key && "bg-muted font-medium text-foreground")}
          >
            {o.label}
          </button>
        ))}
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
          {debates.map((d) => (
            <DebateCard key={d.key} d={d} chips={chips.data?.chips} stances={stances} chipsLoading={chips.isLoading} />
          ))}
        </div>
      )}
    </ThesesShell>
  );
}

function DebateCard({ d, chips, stances, chipsLoading }: { d: Debate; chips?: Record<string, Chip>; stances?: Record<string, Stance>; chipsLoading: boolean }) {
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
        <Side label="bull" t={d.bull} count={d.bullCount} chip={d.bull ? chips?.[d.bull.id] : undefined} stance={d.bull ? stances?.[d.bull.id] : undefined} chipsLoading={chipsLoading} />
        <Side label="bear" t={d.bear} count={d.bearCount} chip={d.bear ? chips?.[d.bear.id] : undefined} stance={d.bear ? stances?.[d.bear.id] : undefined} chipsLoading={chipsLoading} />
      </div>
      <p className="text-[11px] text-muted-foreground">{d.backers} backers across both sides</p>
    </Card>
  );
}

function Side({ label, t, count, chip, stance, chipsLoading }: { label: string; t: ThesisView | null; count: number; chip?: Chip; stance?: Stance; chipsLoading: boolean }) {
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
      <StanceView stance={stance} side={t.side} loading={chipsLoading} />
      <Quote label="Wrong if:">{t.wrongIf}</Quote>
      <DistanceChip chip={chip} loading={chipsLoading} />
    </div>
  );
}
