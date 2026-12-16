import { Link, useParams } from "react-router-dom";
import { Card, DistanceChip, Pill, Pulse, Quote, ReceiptView, SidePill, StanceView, ThesesShell, VerdictPill } from "@/components/ThesesUi";
import { fmtDay, fmtUsd, fmtUtc, useAssetExtras, useAssetTheses, type AssetExtras, type ThesisView } from "@/lib/thesesApi";
import { useDocumentMeta } from "@/lib/useDocumentMeta";

export default function ThesesAssetPage() {
  const symbol = decodeURIComponent(useParams().symbol ?? "").slice(0, 20);
  const q = useAssetTheses(symbol);
  const x = useAssetExtras(symbol, q.isSuccess);
  const sym = symbol.toUpperCase();
  useDocumentMeta({
    title: `${sym} bull vs bear theses | Thesis Receipts by Syra`,
    description: `Who argues for and against ${sym}, who holds a position, and what the price did.`,
  });

  if (q.isLoading) {
    return (
      <ThesesShell title={symbol.toUpperCase()}>
        <Card className="space-y-2">
          <Pulse className="h-4 w-60" />
          <Pulse className="h-24 w-full" />
        </Card>
      </ThesesShell>
    );
  }
  if (q.isError || !q.data) {
    return (
      <ThesesShell title={symbol.toUpperCase()}>
        <Card className="text-center text-sm text-muted-foreground">
          {(q.error as Error)?.message === "not_found" ? "Centaur does not track this asset." : (q.error as Error)?.message || "Could not load this asset."}
        </Card>
      </ThesesShell>
    );
  }

  const { asset, live, ended, asOfDay } = q.data;
  const bulls = live.filter((t) => t.side === "long").sort((a, b) => b.importance - a.importance);
  const bears = live.filter((t) => t.side === "short").sort((a, b) => b.importance - a.importance);
  const technical = live.filter((t) => t.side === "both");

  return (
    <ThesesShell
      title={`${asset.symbol}: bull vs bear`}
      subtitle={
        <span className="flex flex-wrap items-center gap-2">
          {asset.name} <Pill>{asset.assetClass}</Pill>
          <span className="text-xs">Centaur theses as of {asOfDay ?? "today"} (updated daily)</span>
        </span>
      }
    >
      <PriceStrip extras={x.data} loading={x.isLoading} />
      <div className="grid gap-4 md:grid-cols-2">
        <Column title="Bull" tone="text-emerald-600 dark:text-emerald-400" theses={bulls} extras={x.data} loading={x.isLoading} />
        <Column title="Bear" tone="text-red-600 dark:text-red-400" theses={bears} extras={x.data} loading={x.isLoading} />
      </div>
      {technical.length ? (
        <div className="space-y-3">
          <h2 className="text-sm font-semibold">Technical read</h2>
          {technical.map((t) => (
            <ThesisCard key={t.id} t={t} extras={x.data} loading={x.isLoading} />
          ))}
        </div>
      ) : null}
      <div className="space-y-3">
        <h2 className="text-lg font-semibold">Verdict history (last 30 days)</h2>
        {ended.length === 0 ? (
          <Card className="text-center text-sm text-muted-foreground">No {asset.symbol} thesis ended in the last 30 days.</Card>
        ) : (
          ended.map((t) => (
            <Card key={t.id} className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <SidePill side={t.side} />
                {t.end ? <VerdictPill reason={t.end.reason} /> : null}
                <span className="text-xs text-muted-foreground">ended {fmtDay(t.end?.at)}</span>
              </div>
              <Link to={`/theses/t/${t.id}`} className="block text-sm font-medium hover:underline">
                {t.title || t.statement}
              </Link>
              <StanceView stance={x.data?.stances?.[t.id]} side={t.side} loading={x.isLoading} />
              <ReceiptView receipt={x.data?.receipts[t.id]} loading={x.isLoading} />
            </Card>
          ))
        )}
      </div>
    </ThesesShell>
  );
}

function PriceStrip({ extras, loading }: { extras?: AssetExtras; loading: boolean }) {
  if (loading) return <Pulse className="h-6 w-64" />;
  if (!extras) return null;
  const { feed, price, feedError } = extras.live;
  if (feedError) return <p className="text-sm text-muted-foreground">Live price temporarily unavailable.</p>;
  if (!feed) return <p className="text-sm text-muted-foreground">No Hyperliquid market for this asset, so no price receipts.</p>;
  if (!price) return <p className="text-sm text-muted-foreground">No live price right now ({feed.symbol}).</p>;
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <Pill tone="receipt">Hyperliquid perp {feed.symbol}</Pill>
      <span className="font-mono text-lg font-semibold tabular-nums">{fmtUsd(price.priceUsd)}</span>
      <span className="text-xs text-muted-foreground">as of {fmtUtc(price.asOf)}</span>
    </div>
  );
}

function Column({ title, tone, theses, extras, loading }: { title: string; tone: string; theses: ThesisView[]; extras?: AssetExtras; loading: boolean }) {
  return (
    <div className="space-y-3">
      <h2 className={`text-sm font-semibold ${tone}`}>
        {title} <span className="text-muted-foreground">({theses.length})</span>
      </h2>
      {theses.length === 0 ? (
        <Card className="text-center text-xs text-muted-foreground">No live {title.toLowerCase()} thesis.</Card>
      ) : (
        theses.map((t) => <ThesisCard key={t.id} t={t} extras={extras} loading={loading} />)
      )}
    </div>
  );
}

function ThesisCard({ t, extras, loading }: { t: ThesisView; extras?: AssetExtras; loading: boolean }) {
  return (
    <Card className="space-y-2">
      <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
        <SidePill side={t.side} />
        <Pill>{t.status}</Pill>
        <span>
          {t.category} · {t.horizon ?? "no horizon"} · importance {t.importance.toFixed(1)} · {t.backerCount} backers
        </span>
      </div>
      <Link to={`/theses/t/${t.id}`} className="block text-sm font-medium hover:underline">
        {t.statement}
      </Link>
      <Quote label="Must be true:">{t.mustBeTrue}</Quote>
      <Quote label="Wrong if:">{t.wrongIf}</Quote>
      <StanceView stance={extras?.stances?.[t.id]} side={t.side} loading={loading} />
      <DistanceChip chip={extras?.chips[t.id]} loading={loading} />
    </Card>
  );
}
