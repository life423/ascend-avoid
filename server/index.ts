// server/index.ts
import { Server } from "colyseus";
import { WebSocketTransport } from "@colyseus/ws-transport";
import { monitor } from "@colyseus/monitor";
import { createServer } from "http";
import express from "express";
import cors from "cors";
import compression from "compression";
import helmet from "helmet";
import { readFileSync } from "fs";
import { createHash } from "crypto";
import path from "path";

/**
 * The built page carries a few small inline scripts (the legacy-browser loader Vite's plugin adds).
 * The content security policy allows exactly those, by their hashes, read from the build at startup,
 * so nothing else inline can run and a new build's scripts are allowed automatically.
 */
function inlineScriptHashes(indexFile: string): string[] {
  try {
    const html = readFileSync(indexFile, "utf8");
    const hashes: string[] = [];
    for (const match of html.matchAll(/<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/gi)) {
      const body = match[1] ?? "";
      if (body.trim()) hashes.push(`'sha256-${createHash("sha256").update(body).digest("base64")}'`);
    }
    return hashes;
  } catch {
    return [];
  }
}
import { TutorialRoom } from "./rooms/TutorialRoom";
import { registerPublicArena } from "./rooms/publicArena";
import config from "./config";
import logger from "./utils/logger";
import { publicCorsOrigins, redirectPublicDocuments } from "./http/publicDomain";
import { createOwnerRouter } from './owner/routes';
import { playerMonitor } from './owner/monitor';
import { describeFault, faultCounter, FAULT_LIMIT } from './utils/faults';

const faultBurst = faultCounter();

// Create an Express application
const app = express();
// Resolve from the entry file, so source and compiled servers work from any working directory.
const distPath = path.resolve(__dirname, path.basename(__dirname) === "dist" ? "../../dist" : "../dist");

// Enable CORS to allow connections from your game client
// Security headers (HSTS, no sniffing, restricted framing, a content security policy for the game) and no
// advertising the stack. The policy allows only this site's scripts, Google Fonts, inline styles (the
// menu injects a <style>) and websocket connections for the game.
app.disable("x-powered-by");
app.use(
  helmet({
    frameguard: false,
    contentSecurityPolicy: {
      useDefaults: true,
      directives: {
        "frame-ancestors": ["'self'", "https://itch.io", "https://*.itch.io", "https://*.itch.zone"],
        "script-src": ["'self'", ...inlineScriptHashes(path.join(distPath, "index.html"))],
        "style-src": ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
        "font-src": ["'self'", "https://fonts.gstatic.com", "data:"],
        "img-src": ["'self'", "data:", "blob:"],
        "connect-src": ["'self'", "wss:", "ws:"],
        "worker-src": ["'self'", "blob:"],
        // The live site is HTTPS-only anyway; upgrading would break local production testing over plain HTTP
        "upgrade-insecure-requests": null,
      },
    },
    crossOriginEmbedderPolicy: false,
  }),
);
// Compress responses (the game bundle shrinks to about a third)
app.use(compression());
// Browsers may only read this server's HTTP routes from our own pages (the game itself is same-origin
// in production; the Vite dev page is the other origin). CORS_ORIGINS (comma-separated) overrides.
app.use(cors({ origin: publicCorsOrigins(process.env.CORS_ORIGINS) }));
app.use(redirectPublicDocuments);

// Parse JSON bodies for any REST endpoints you might add later
app.use(express.json());
app.use('/owner', createOwnerRouter(distPath));

// Serve static files from the client build directory
// Express ignores dot-directories by default. Expose only this public verification file.
app.get('/.well-known/assetlinks.json', (_req, res) => {
  res.setHeader('Cache-Control', 'no-cache');
  const association = process.env.APP_ENV === 'staging' ? 'assetlinks-test.json' : 'assetlinks.json';
  res.sendFile(path.join(distPath, '.well-known', association), { dotfiles: 'allow' });
});
// Do not let static serving expose the other environment's association file.
app.use('/.well-known', (_req, res) => { res.sendStatus(404); });

// In Docker, the dist folder is at /app/dist, in dev it's at ../dist
// Vite's content-hashed bundles never change, so browsers keep them a year; everything else
// (index.html) is always rechecked, so a new deploy shows up at once
app.use(
  express.static(distPath, {
    setHeaders: (res, filePath) => {
      if (/[\\/]assets[\\/]/.test(filePath)) res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
      else res.setHeader("Cache-Control", "no-cache");
      // Link previews may show this picture from other sites' pages
      if (path.basename(filePath) === "link-preview.jpg") res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
    },
  }),
);

// Create the HTTP server using our Express app
const httpServer = createServer(app);

// Initialize Colyseus with our HTTP server
const gameServer = new Server({
  transport: new WebSocketTransport({
    server: httpServer,
    pingInterval: config.pingInterval,
    pingMaxRetries: config.pingMaxRetries,
  }),
});

// Register your game room
registerPublicArena(gameServer);
gameServer.define("tutorial_room", TutorialRoom);

// Colyseus monitor: a dashboard that can inspect and shut down rooms, so development only
if (process.env.NODE_ENV !== "production") {
  app.use(config.monitorPath, monitor());
}

// Public player counts for launch monitoring and the deploy gate: humans online now and today's peak.
// Counts only; no names, rooms or session ids. Bots and the owner's own sessions are never counted.
app.get("/api/stats", (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.json(playerMonitor.publicStats());
});

// Add a simple health check endpoint
app.get("/health", (_req, res) => {
  res.json({
    status: "healthy",
    timestamp: new Date().toISOString(),
    environment: process.env.NODE_ENV || "development",
  });
});

// Start listening for connections
const PORT = config.port;
gameServer.listen(PORT);

logger.info(`🎮 Ascend & Avoid Game Server is running on port ${PORT}`);
logger.info(`🌐 Health check available at http://localhost:${PORT}/health`);
if (process.env.NODE_ENV !== "production") {
  logger.info(`📊 Colyseus Monitor available at http://localhost:${PORT}${config.monitorPath}`);
}

// Log environment mode
if (process.env.NODE_ENV === "production") {
  logger.info(`🚀 Server is running in production mode`);
} else {
  logger.info(`🔧 Server is running in development mode`);
}

// A forgotten rejection (a storage or notification call nobody awaited) must not end every arena.
// Node would otherwise exit, and this server is the only replica. Log it and keep playing.
process.on("unhandledRejection", (reason) => {
  logger.error(`Unhandled promise rejection: ${describeFault(reason)}`);
});

// A synchronous throw that escapes a timer or an event handler. One is logged and play carries on, like a
// stray rejection. A burst means the process itself is broken, so exit and let the platform start a clean
// replica rather than serving arenas from a corrupted state.
process.on("uncaughtException", (error) => {
  logger.error(`Uncaught exception: ${describeFault(error)}`);
  if (faultBurst.note(Date.now())) {
    logger.error(`${FAULT_LIMIT.COUNT} uncaught exceptions within ${FAULT_LIMIT.WINDOW_MS / 1000}s: exiting so a fresh server can start`);
    process.exit(1);
  }
});

// Graceful shutdown. Colyseus already listens for SIGTERM/SIGINT (a new revision replacing this one):
// it runs this hook, asks every room to close (GameRoom warns its players first), then exits.
// Save player history first, because the process exits as soon as the rooms are gone.
// (registerPublicArena owns gameServer.onShutdown, which holds a single callback.)
gameServer.onBeforeShutdown(async () => {
  logger.info("Shutdown requested: saving player history and closing arenas for the update");
  await playerMonitor.dispose().catch(() => logger.warn('Owner history could not finish saving during shutdown'));
});
