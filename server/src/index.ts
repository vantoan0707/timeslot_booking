import express from "express";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createApp } from "./app.js";
import { openDb } from "./db.js";

const port = Number(process.env.PORT ?? 3001);
const app = createApp(openDb(), { adminKey: process.env.ADMIN_KEY });

// In production one server serves both the API and the built web app (client/dist).
const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../client/dist");
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get("*", (req, res, next) => (req.path.startsWith("/api") ? next() : res.sendFile(path.join(dist, "index.html"))));
}

app.listen(port, () => console.log(`Listening on http://localhost:${port}${fs.existsSync(dist) ? " (serving web app)" : " (API only)"}`));
