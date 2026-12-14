import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import express from "express";
import { openStore } from "./receiptStore.js";
import { createThesesRouter } from "./routes.js";

const port = Number(process.env.PORT) || 3000;
const dist = fileURLToPath(new URL("../web/dist", import.meta.url));

if (!process.env.CENTAUR_API_KEY) console.warn("CENTAUR_API_KEY is not set: copy .env.example to .env.local and add your key.");
openStore(fileURLToPath(new URL("../.data/receipts.jsonl", import.meta.url)));

const app = express();
app.use("/api/theses", createThesesRouter());
app.use("/api", (_req, res) => res.status(404).json({ success: false, error: "not_found" }));
if (existsSync(dist)) {
  app.use(express.static(dist));
  app.get("/{*path}", (_req, res) => res.sendFile("index.html", { root: dist }));
}
app.listen(port, () => console.log(`Thesis Receipts server on http://localhost:${port}`));
