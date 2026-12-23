import express from "express";
import fs from "fs";
import http from "http";
import path from "path";
import dotenv from "dotenv";
import { createServer as createViteServer } from "vite";
import { attachMpRelay } from "./server/mpRelay";
import { attachAccounts, openAccountStore } from "./server/accounts";
import { attachGifts, openGiftStore } from "./server/gifts";
import { attachAdmin } from "./server/admin";
import { attachComments, openCommentStore } from "./server/comments";
import { attachExperiences, openExperienceStore } from "./server/experiences";
import { homeRoutes, openHomes } from "./server/homes";
import { attachYoutube } from "./server/youtube";
import { attachSupporterConfig, attachSupporterPaidPage, openSupporter, supporterRoutes } from "./server/supporter";

dotenv.config();

const app = express();
// Hosting services give the port to listen on (Render, Railway, Fly…)
const PORT = Number(process.env.PORT) || 3000;

// Online accounts (every copy of the game can use them: CORS, no cookies)
const accountsOpened = openAccountStore();
// Supporter Pack: one-time codes tied to an online account (same storage)
const supporterReady = accountsOpened.then((o) => openSupporter(o.store));
// HoverHome: one owner per home, one home per player (same storage)
const homesReady = accountsOpened.then((o) => openHomes(o.store));
const accountsReady = attachAccounts(app, accountsOpened, undefined, (api) => {
  supporterRoutes(api, supporterReady);
  homeRoutes(api, homesReady);
});
accountsReady.then((o) => console.log(`Online accounts: ${o.store ? `on (${o.why})` : `off — ${o.why}`}`));
supporterReady.then((s) => console.log(`Supporter Pack: ${s ? `on (${s.store.kind})` : "off (needs the online accounts)"}`));
homesReady.then((h) => console.log(`Homes register: ${h ? `on (${h.store.kind})` : "off (needs the online accounts)"}`));
attachSupporterConfig(app, supporterReady);
// (after paying, Stripe sends the buyer to /supporter/merci: the code shows only once Stripe confirms the payment)
attachSupporterPaidPage(app, supporterReady);
// Administrators' page (/admin, with ADMIN_KEY): the accounts list (never the passwords), taking one out, Supporter codes
// (and the players' comments, sent from the phone's « Commentaires » app; same storage)
const commentsReady = openCommentStore();
commentsReady.then((o) => console.log(`Players' comments: ${o.store ? `on (${o.why})` : `off — ${o.why}`}`));
attachComments(app, commentsReady);
// TENZA PILOT's experiences (server/experiences.ts): from the players who agreed only
const experiencesReady = openExperienceStore();
experiencesReady.then((o) => console.log(`TENZA PILOT's experiences: ${o.store ? `on (${o.why})` : `off — ${o.why}`}`));
attachExperiences(app, experiencesReady);
attachAdmin(app, accountsReady, undefined, undefined, supporterReady, commentsReady, experiencesReady);
// Gifts between players, kept until the recipient picks them up (same storage)
attachGifts(app, openGiftStore()).then((o) => console.log(`Gift mailbox: ${o.store ? `on (${o.why})` : `off — ${o.why}`}`));

// The home TV's YouTube browser (YOUTUBE_API_KEY, a Render variable; off without it)
attachYoutube(app);

app.use(express.json());

// API Health route
app.get("/api/health", (req, res) => {
  res.json({ status: "ok" });
});

// Production when asked, or when started from the build (npm start = node dist/server.cjs)
const isProduction = process.env.NODE_ENV === "production" || /server\.cjs$/.test(process.argv[1] || "");

async function startServer() {
  if (!isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    // Caching: the worker, the manifest and the page always checked again; the
    // hashed build files kept for a year (their name changes with their content)
    app.get(/^\/assets\/[\w.-]+\.wasm$/, (req, res, next) => {
      // (packed by the build: scripts/vite-sw-plugin.ts)
      const packed = path.join(distPath, `${req.path}.br`);
      if (!req.acceptsEncodings("br") || req.headers.range || !fs.existsSync(packed)) return next();
      res.setHeader("Content-Type", "application/wasm");
      res.setHeader("Content-Encoding", "br");
      res.setHeader("Vary", "Accept-Encoding");
      res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
      res.sendFile(packed);
    });
    app.use(express.static(distPath, {
      setHeaders: (res, file) => {
        const rel = path.relative(distPath, file).split(path.sep).join("/");
        if (rel === "sw.js" || rel === "manifest.webmanifest" || rel === "index.html") res.setHeader("Cache-Control", "no-cache");
        else if (rel.startsWith("assets/")) res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
        if (rel === "manifest.webmanifest") res.setHeader("Content-Type", "application/manifest+json; charset=utf-8");
      },
    }));
    app.get("*", (req, res) => {
      // (a missing file is a 404, never the page: the service worker must not keep a page as a script)
      if (/\.[a-z0-9]+$/i.test(req.path) && !req.path.endsWith(".html")) {
        res.status(404).type("text/plain").send("Not found");
        return;
      }
      res.setHeader("Cache-Control", "no-cache");
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  // Multiplayer: WebSocket relay on /mp (players on this server see each other)
  const server = http.createServer(app);
  const relay = attachMpRelay(server);
  // Free hosting (Render) puts the server to sleep after 15 min without
  // visits: while people are playing, visit it now and then so it stays up
  const publicUrl = process.env.RENDER_EXTERNAL_URL;
  if (publicUrl) {
    setInterval(() => {
      if (relay.clients.size > 0) fetch(`${publicUrl}/api/health`).catch(() => undefined);
    }, 10 * 60 * 1000).unref();
  }
  server.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://0.0.0.0:${PORT} (multiplayer relay on /mp)`);
  });
}

startServer();
