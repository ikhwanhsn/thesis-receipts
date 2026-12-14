import { Link, useParams } from "react-router-dom";
import { Card, Pill, Pulse, Quote, ReceiptView, SidePill, ThesesShell, VerdictPill } from "@/components/ThesesUi";
import { fmtDay, fmtUsd, safeHref, timeAgo, useThesisDetail } from "@/lib/thesesApi";

export default function ThesisDetailPage() {
  const id = Number(useParams().id);
  const q = useThesisDetail(id);

  if (q.isLoading) {
    return (
      <ThesesShell title="Thesis">
        <Card className="space-y-2">
          <Pulse className="h-5 w-3/4" />
          <Pulse className="h-16 w-full" />
        </Card>
      </ThesesShell>
    );
  }
  if (q.isError || !q.data) {
    return (
      <ThesesShell title="Thesis">
        <Card className="text-center text-sm text-muted-foreground">{(q.error as Error)?.message || "Could not load this thesis."}</Card>
      </ThesesShell>
    );
  }
  if ("paused" in q.data) {
    return (
      <ThesesShell title="Thesis">
        <Card className="text-center text-sm text-muted-foreground">
          Detail reads are paused to stay inside Centaur&apos;s hourly limit. Try again in a few minutes.
        </Card>
      </ThesesShell>
    );
  }

  const { thesis: t, asset, levels, receipt, contextNote, backers, backersTotal } = q.data;
  return (
    <ThesesShell
      title={t.title || t.statement}
      subtitle={
        <span className="flex flex-wrap items-center gap-2">
          {asset ? (
            <Link to={`/theses/asset/${encodeURIComponent(asset.symbol)}`} className="font-semibold text-foreground hover:underline">
              {asset.symbol}
            </Link>
          ) : null}
          <SidePill side={t.side} />
          {t.end ? <VerdictPill reason={t.end.reason} /> : <Pill>{t.status}</Pill>}
          <span className="text-xs">
            {t.category} · {t.horizon ?? "no horizon"} · voiced since {fmtDay(t.firstVoicedAt)}
          </span>
        </span>
      }
    >
      <Card className="space-y-2">
        {t.title ? <p className="text-sm">{t.statement}</p> : null}
        <Quote label="Must be true:">{t.mustBeTrue}</Quote>
        <Quote label="Wrong if:">{t.wrongIf}</Quote>
        {levels ? (
          <p className="text-xs text-muted-foreground">
            Level of record: {levels.wrongIf != null ? `wrong-if ${fmtUsd(levels.wrongIf)} ` : ""}
            {levels.target != null ? `target ${fmtUsd(levels.target)} ` : ""}
            {levels.closeRule ? `(${levels.closeRule} close) ` : ""}· {levels.reasonsWithLevel} reason{levels.reasonsWithLevel === 1 ? "" : "s"} name a number
          </p>
        ) : null}
      </Card>

      {receipt ? (
        <Card className="space-y-2">
          <h2 className="text-sm font-semibold">Price receipt</h2>
          <ReceiptView receipt={receipt} />
        </Card>
      ) : null}

      {contextNote ? (
        <Card className="space-y-2">
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            Context note <Pill>from Centaur, unverified</Pill>
          </h2>
          <Quote>{contextNote.text}</Quote>
          <Links items={contextNote.citations} />
        </Card>
      ) : null}
      {t.end?.citations.length ? (
        <Card className="space-y-1">
          <h2 className="text-sm font-semibold">Centaur&apos;s end check</h2>
          <Links items={t.end.citations} />
        </Card>
      ) : null}

      <div className="space-y-3">
        <h2 className="text-lg font-semibold">
          Backers <span className="text-sm text-muted-foreground">({backersTotal})</span>
        </h2>
        {backers.map((b) => (
          <Card key={b.traderId} className="space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="font-medium">{b.traderName}</span>
              <span className="text-xs text-muted-foreground">
                weight {b.weight.toFixed(2)} · last voiced {timeAgo(b.lastVoicedAt)}
              </span>
              {b.holding ? <Pill tone={b.holding === "long" ? "bull" : "bear"}>holds {b.holding}</Pill> : null}
            </div>
            {b.reasons.map((r) => {
              const href = safeHref(r.sourceUrl);
              return (
                <div key={r.id} className="space-y-1 border-l border-border/60 pl-3">
                  <Quote>{r.statement}</Quote>
                  <p className="text-[11px] text-muted-foreground">
                    {r.horizon} · written {fmtDay(r.writtenAt)}
                    {r.wrongIfLevel != null ? ` · wrong-if ${fmtUsd(r.wrongIfLevel)}` : ""}
                    {r.targetLevel != null ? ` · target ${fmtUsd(r.targetLevel)}` : ""}
                    {r.wrongIfClose ? ` (${r.wrongIfClose} close)` : ""}
                    {href ? (
                      <>
                        {" · "}
                        <a href={href} target="_blank" rel="noopener noreferrer nofollow" className="underline">
                          View source post
                        </a>
                      </>
                    ) : null}
                  </p>
                </div>
              );
            })}
          </Card>
        ))}
      </div>
    </ThesesShell>
  );
}

function Links({ items }: { items: { title: string; url: string }[] }) {
  return (
    <ul className="space-y-1 text-xs">
      {items.map((c, i) => {
        const href = safeHref(c.url);
        return href ? (
          <li key={i}>
            <a href={href} target="_blank" rel="noopener noreferrer nofollow" className="text-muted-foreground underline">
              {c.title || href}
            </a>
          </li>
        ) : null;
      })}
    </ul>
  );
}
