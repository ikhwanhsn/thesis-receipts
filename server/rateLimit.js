/** Per-IP request limit, in memory. Behind a proxy, set Express "trust proxy" so req.ip is the visitor. */
export default function rateLimit({ windowMs, max }) {
  const hits = new Map();
  setInterval(() => {
    const now = Date.now();
    for (const [ip, h] of hits) if (now > h.resetAt) hits.delete(ip);
  }, windowMs).unref();

  return (req, res, next) => {
    const now = Date.now();
    const ip = req.ip ?? "unknown";
    let h = hits.get(ip);
    if (!h || now > h.resetAt) hits.set(ip, (h = { count: 0, resetAt: now + windowMs }));
    if (++h.count <= max) return next();
    res.setHeader("Retry-After", String(Math.ceil((h.resetAt - now) / 1000)));
    return res.status(429).json({ success: false, error: "Too many requests. Please slow down." });
  };
}
