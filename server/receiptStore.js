/**
 * Price receipts, kept forever because past prices do not change.
 * ONLY market price data (Hyperliquid), keyed by market + time(s). No Centaur field (thesis text,
 * trader names, post text, ids, stats) may ever be written here.
 *
 * One JSON line per receipt. Until openStore() is called (in tests) receipts stay in memory.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";

const memory = new Map();
let file = null;

export function openStore(path) {
  mkdirSync(dirname(path), { recursive: true });
  file = path;
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, "utf8").split("\n")) {
    if (!line) continue;
    try {
      const { key, data } = JSON.parse(line);
      if (!memory.has(key)) memory.set(key, data);
    } catch {
      /* a line cut off by a crash: that receipt is read again */
    }
  }
}

export const storeGet = (key) => memory.get(key) ?? null;

export const clearMemory = () => memory.clear();

/** First write wins: receipts never change. */
export function storePut(key, data, source) {
  if (memory.has(key)) return;
  memory.set(key, data);
  if (!file) return;
  try {
    appendFileSync(file, `${JSON.stringify({ key, data, source, fetchedAt: new Date().toISOString() })}\n`);
  } catch (err) {
    console.warn("receipt not saved to disk:", err.message);
  }
}
