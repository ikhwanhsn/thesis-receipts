# Thesis Receipts, by Syra

> They argued it. Do they hold it?

[Centaur](https://centaur.io) turns public traders' posts on X and Telegram into falsifiable bull and bear theses. Thesis Receipts checks each one twice:

- **Against the traders:** how many of its backers have an open position on the side they argued, how many are on the other side, and how many have no position Centaur tracks.
- **Against the price:** when a thesis ends, it gets a **price receipt** from a source independent of Centaur, with the market price at that moment and the range while it was argued.

![A share card: BTC bull thesis, invalidated, 16 of 36 backers are long today](docs/share-card.png)

*A share card from the live site on 16 December 2026.*

**Live:** https://www.syraa.fun/theses (no account, wallet or key needed)

## Try the live site

1. **Live debates:** open [/theses](https://www.syraa.fun/theses). Each card is one question with its bull and bear side, and what would prove each side wrong. Each dot is one backer: filled if they hold the side they argued, amber if they hold the other side, empty if Centaur tracks no position. Sort by most or least held.
2. **Distance to a level:** where a backer named a number, a chip shows how far the live price is from it, for example "20.0% below target $60,000". Filter by equities, crypto, commodities or FX.
3. **Verdicts:** open [/theses/verdicts](https://www.syraa.fun/theses/verdicts). It lists the newest theses that ended in the last 30 days. The summary says how many backers of invalidated theses have a position on that side today. "Invalidated, but held" lists those theses.
4. **One asset:** open [/theses/asset/NVDA](https://www.syraa.fun/theses/asset/NVDA) for both sides, the live price and the ended theses.
5. **One thesis:** open any title for the receipt, then the backers in three groups: those who hold the argued side, those on the other side, and those with no tracked position. Each has Centaur's own 7-day record and a link to the source post. "Share on X" opens a draft you can edit.

## Run it yourself

You need Node 22.12 or newer and your own Centaur API key ([get one here](https://app.centaur.io/settings/api-keys)). Hyperliquid needs no key.

```bash
git clone https://github.com/ikhwanhsn/thesis-receipts.git
cd thesis-receipts
npm install
cp .env.example .env.local
```

Put your key in `.env.local` as `CENTAUR_API_KEY=...`, then:

```bash
npm run dev
```

Open http://localhost:5173. Theses show at once. Price receipts fill in over the next few minutes, because calls stay under Hyperliquid's rate limit. They are then saved in `.data/receipts.jsonl`, so the next start is fast.

| Command | Does |
|---|---|
| `npm test` | Tests for the level check, position counts, market matching, receipts and route guard. No network or key needed. |
| `npm run build` then `npm start` | Type-checks and builds the pages, then serves everything on http://localhost:3000 |

To host it, run `npm start` on any Node host with `CENTAUR_API_KEY` and `SITE_ORIGIN` (your site's address) set. Check first that your Centaur plan allows you to show its data publicly.

## Where things are

| File | What it does |
|---|---|
| [`server/centaurClient.js`](server/centaurClient.js) | Centaur reads, validated, cached in memory |
| [`server/marketMap.js`](server/marketMap.js) | Matches a Centaur asset to a Hyperliquid market |
| [`server/hyperliquidReceipts.js`](server/hyperliquidReceipts.js) | End price, candles and live prices, within a call budget |
| [`server/levelCheck.js`](server/levelCheck.js) | Range, level check and verdict comparison (no network) |
| [`server/service.js`](server/service.js) | Builds each page's data |
| [`server/config.js`](server/config.js) | Every setting, with the reason for it |
| [`web/src/pages`](web/src/pages) | The four pages |

## How a receipt is made

1. **Match the asset** to a Hyperliquid perp by exact name and asset class. No match means no receipt, and the page says so.
2. **Price at the end:** the last perp price before the thesis ended. Never a price from after it. If the market was quiet for more than 30 minutes, it is marked stale.
3. **Range while argued:** low and high from the first time the thesis was voiced to its end, capped at 90 days.
4. **Level check,** only when a backer named a number: did price touch it, or close past it if the trader set a daily or weekly close rule?

The page says "Receipt disagrees" only when a verdict depends on a level and price says otherwise. Faded theses are never judged. No verdict is given when the market was listed, or the stock split, after the thesis began.

## Architecture

```
Browser
   |  the app's own pages only
Server    ---> Centaur API v2        theses, positions, records (memory only, 10 min at most)
   |
   +-------> Hyperliquid public API  perp prices and candles   (stored: price data only)
```

| Centaur API v2 read | Used for |
|---|---|
| `GET /theses` (live) | Live debates, grouped by Centaur's debate id |
| `GET /theses?state=ended` | Verdicts |
| `GET /theses/{id}` | Backers, **their open positions** (`holding`), reasons, numeric levels |
| `GET /traders/stats` | **Each backer's 7-day record**, with the number of scored calls |
| `GET /messages?ids=` | Links to the source posts |
| `GET /assets` and `GET /assets/{id}/theses` | Asset names and asset pages |

This repo is the Thesis Receipts part of [Syra](https://www.syraa.fun) as a standalone app. The thesis, price and level-check code is the same as on the live site. Three things differ on the live site: it stores price receipts in MongoDB instead of a file, its pages sit inside Syra's dashboard, and it draws the preview card that appears when a thesis link is shared.

## Data use

- Centaur data is held in server memory for at most 10 minutes. It is never written to a database.
- It appears only on these pages. It is not offered as an API, a paid route, an MCP tool or an SDK method.
- The Centaur key stays on the server.
- Hyperliquid receives a market name and timestamps, nothing else. No thesis or post text goes to any LLM.
- Only price data is stored, so a receipt does not change later.

## Known limits

- **These are perp prices, not an oracle or exchange price.** For stocks and indices they can differ from the exchange.
- Many assets have no Hyperliquid market, so their theses get no receipt.
- Few traders name a number. Most receipts are a price and a range, not a level check.
- The ended list covers 30 days and at most the newest 50 theses.
- After new theses end, their first receipts can take a few minutes to load.
- **"No tracked position" does not mean the trader holds nothing.** Centaur reads positions from public posts. A position may also come from another thesis on the same asset.
- A trader's record is Centaur's figure across all their calls, not for this thesis. Under 10 scored calls it is marked as thin. This app computes no returns: a thesis is not a trade.

Data: Centaur (centaur.io). Prices: Hyperliquid perp markets via Syra. Not financial advice.

## License

[MIT](LICENSE) for the code. Centaur data is not included and stays under [Centaur](https://centaur.io)'s terms.
