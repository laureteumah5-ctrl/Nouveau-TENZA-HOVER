import express from "express";
import http from "http";
import path from "path";
import dotenv from "dotenv";
import { createServer as createViteServer } from "vite";
import { attachMpRelay } from "./server/mpRelay";
import { attachAccounts, openAccountStore } from "./server/accounts";
import { attachGifts, openGiftStore } from "./server/gifts";
import { attachAdmin } from "./server/admin";

dotenv.config();

const app = express();
// Hosting services give the port to listen on (Render, Railway, Fly…)
const PORT = Number(process.env.PORT) || 3000;

// Online accounts (every copy of the game can use them: CORS, no cookies)
const accountsReady = attachAccounts(app, openAccountStore());
accountsReady.then((o) => console.log(`Online accounts: ${o.store ? `on (${o.why})` : `off — ${o.why}`}`));
// Administrators' page (/admin, with ADMIN_KEY): the accounts list (never the passwords), taking one out
attachAdmin(app, accountsReady);
// Gifts between players, kept until the recipient picks them up (same storage)
attachGifts(app, openGiftStore()).then((o) => console.log(`Gift mailbox: ${o.store ? `on (${o.why})` : `off — ${o.why}`}`));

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
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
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
