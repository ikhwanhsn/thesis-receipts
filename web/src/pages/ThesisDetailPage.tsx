import { Link, useParams } from "react-router-dom";
import { Card, Pill, Pulse, Quote, ReceiptView, SidePill, StanceView, ThesesShell, VerdictPill } from "@/components/ThesesUi";
import { fmtDay, fmtUsd, safeHref, shareOnXUrl, timeAgo, useThesisDetail, type ThesisDetail } from "@/lib/thesesApi";
import { useDocumentMeta } from "@/lib/useDocumentMeta";

export default function ThesisDetailPage() {
  const id = Number(useParams().id);
  const q = useThesisDetail(id);
  const sym = q.data && "asset" in q.data ? q.data.asset?.symbol : null;
  useDocumentMeta({
    title: `${sym ? `${sym} thesis` : "Thesis"} | Thesis Receipts by Syra`,
    description: "Who argued it, who holds a position on it, and what the price did.",
  });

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

  const { thesis: t, asset, levels, receipt, contextNote, backers, backersTotal, stance } = q.data;
  const groups = groupBackers(backers, stance ? t.side : "both");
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
      {stance?.shown ? (
        <Card className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-semibold">{t.end?.reason === "invalidated" ? "Invalidated. Who holds it today?" : "Who holds what they argue?"}</h2>
            <a
              href={shareOnXUrl(t, asset, stance)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-9 items-center rounded-full bg-foreground px-4 text-sm font-medium text-background hover:opacity-90"
            >
              Share on X
            </a>
          </div>
          <StanceView stance={stance} side={t.side} large />
          {receipt ? <ReceiptView receipt={receipt} /> : null}
        </Card>
      ) : receipt ? (
        <Card>
          <ReceiptView receipt={receipt} />
        </Card>
      ) : null}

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
        {groups.map((g) => (
          <section key={g.title ?? "all"} className="space-y-3">
            {g.title ? (
              <h3 className="text-sm font-medium text-muted-foreground">
                {g.title} ({g.items.length})
              </h3>
            ) : null}
            {g.items.map((b) => (
          <Card key={b.traderId} className="space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="font-medium">{b.traderName}</span>
              <span className="text-xs text-muted-foreground">
                last voiced {timeAgo(b.lastVoicedAt)}
              </span>
              {b.holding ? <Pill tone={b.holding === "long" ? "bull" : "bear"}>holds {b.holding}{b.heldSince ? ` since ${fmtDay(b.heldSince)}` : ""}</Pill> : null}
              {b.record ? (
                <span className="text-xs text-muted-foreground" title="Centaur's record for this trader across all assets">
                  {Math.round(b.record.winRate)}% of {b.record.calls} scored {b.record.calls === 1 ? "call" : "calls"} up after 7 days{b.record.thin ? " (thin record)" : ""}
                </span>
              ) : null}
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
          </section>
        ))}
      </div>
    </ThesesShell>
  );
}

type Backer = ThesisDetail["backers"][number];

/** Positions first: the people with something at stake, then the other side, then talk only. */
function groupBackers(backers: Backer[], side: "long" | "short" | "both"): { title: string | null; items: Backer[] }[] {
  if (side === "both") return [{ title: null, items: backers }];
  const other = side === "long" ? "short" : "long";
  return [
    { title: `Hold ${side}`, items: backers.filter((b) => b.holding === side) },
    { title: `Argued ${side}, hold ${other}`, items: backers.filter((b) => b.holding === other) },
    { title: "No tracked position", items: backers.filter((b) => !b.holding) },
  ].filter((g) => g.items.length);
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
