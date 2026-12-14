/**
 * Map a Centaur asset (ticker + class) to a Hyperliquid perp market. Exact name match only:
 * a fuzzy match would put a wrong price on a receipt.
 * Crypto trades on the main dex; stocks, indices, commodities and FX on builder dexes ("xyz:NVDA").
 */

const ALIASES = { XAU: "GOLD", XAG: "SILVER", XPT: "PLATINUM", XPD: "PALLADIUM" };
const MAIN = "";

export function normalizeTicker(symbol) {
  const s = String(symbol || "").trim().toUpperCase().replace(/^\$/, "");
  return ALIASES[s] ?? s;
}

/** Dexes to search for a Centaur class, best first. The class keeps stock STX apart from crypto STX. */
export function dexesFor(assetClass, builderDexes) {
  switch (assetClass) {
    case "crypto":
      return [MAIN];
    case "equities":
    case "fx":
      return [...builderDexes];
    case "commodities":
      // PAXG is a commodity at Centaur and a main-dex perp.
      return [...builderDexes, MAIN];
    default:
      return [];
  }
}

/**
 * @param {{symbol:string; assetClass:string}} asset
 * @param {Map<string, string[]>} universe dex -> market names as Hyperliquid spells them
 * @returns {{id:string; symbol:string; dex:string} | null}
 */
export function pickMarket(asset, universe, builderDexes) {
  const t = normalizeTicker(asset.symbol);
  if (!t) return null;
  for (const dex of dexesFor(asset.assetClass, builderDexes)) {
    const want = dex ? `${dex}:${t}` : t;
    if (universe.get(dex)?.includes(want)) return { id: want, symbol: want, dex };
  }
  return null;
}
