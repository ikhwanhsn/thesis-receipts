/**
 * Read routes for the Thesis Receipts pages.
 *
 * NOT a public API. Centaur data is shown
 * on this app's own pages only (Centaur ToU 4.3.1 / 4.5.6), so these routes:
 *  - answer only browsers on the app's own origins (Origin / Referer allowlist),
 *  - are rate-limited per IP,
 *  - send Cache-Control: private (no CDN copy) and X-Robots-Tag: noindex,
 *  - return view-shaped data (only the fields the page renders).
 */
import express from "express";
import { THESIS_RECEIPTS as CFG } from "./config.js";
import rateLimit from "./rateLimit.js";
import {
  buildAsset,
  buildAssetExtras,
  buildLiveDebates,
  buildLiveLevels,
  buildThesis,
  buildVerdictReceipts,
  buildVerdicts,
  publicError,
  statusView,
} from "./service.js";

const ASSET_CLASSES = new Set(["all", "equities", "crypto", "commodities", "fx"]);

function originOf(req) {
  const o = req.get("origin");
  if (o) return o;
  const ref = req.get("referer");
  if (!ref) return null;
  try {
    return new URL(ref).origin;
  } catch {
    return null;
  }
}

export function requireOwnOrigin(allowed = CFG.allowedOrigins) {
  const set = new Set(allowed);
  return (req, res, next) => {
    const o = originOf(req);
    if (o && set.has(o)) return next();
    return res.status(403).json({ success: false, error: "This data is only available on this app's own pages" });
  };
}

/** maxAge may depend on the data: receipts still loading must not be cached. */
function send(build, { maxAge = 60 } = {}) {
  return async (req, res) => {
    res.setHeader("X-Robots-Tag", "noindex, nofollow");
    try {
      const data = await build(req);
      if (data == null) return res.status(404).json({ success: false, error: "not_found" });
      res.setHeader("Cache-Control", `private, max-age=${typeof maxAge === "function" ? maxAge(data) : maxAge}`);
      return res.json({ success: true, data });
    } catch (err) {
      const e = publicError(err);
      res.setHeader("Cache-Control", "no-store");
      return res.status(e.status).json({ success: false, error: e.message });
    }
  };
}

const loading = (r) => r?.state === "pending";

const cls = (req) => (ASSET_CLASSES.has(String(req.query.class)) ? String(req.query.class) : "all");
const sym = (req) => String(req.params.symbol || "").trim().slice(0, 20);
const validSym = (s) => /^[A-Za-z0-9.\-_$]{1,20}$/.test(s);

export function createThesesRouter({ originGuard = requireOwnOrigin() } = {}) {
  const router = express.Router();
  router.use(rateLimit({ windowMs: 60_000, max: CFG.rateLimitPerMin }));
  router.use(originGuard);

  router.get("/status", send(() => statusView(), { maxAge: 0 }));
  router.get("/live", send((req) => buildLiveDebates(cls(req))));
  router.get("/live/levels", send((req) => buildLiveLevels(cls(req))));
  router.get("/verdicts", send(() => buildVerdicts()));
  router.get("/verdicts/receipts", send(() => buildVerdictReceipts(), { maxAge: (d) => (d.summary.pending ? 0 : 300) }));
  router.get("/asset/:symbol", send((req) => (validSym(sym(req)) ? buildAsset(sym(req)) : null)));
  router.get("/asset/:symbol/extras", send((req) => (validSym(sym(req)) ? buildAssetExtras(sym(req)) : null), { maxAge: (d) => (Object.values(d.receipts).some(loading) ? 0 : 60) }));
  router.get(
    "/t/:id",
    send((req) => {
      const id = Number(req.params.id);
      return Number.isInteger(id) && id > 0 ? buildThesis(id) : null;
    }, { maxAge: (d) => (loading(d.receipt) ? 0 : 60) }),
  );
  return router;
}
