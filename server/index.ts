import express, { type Request, Response, NextFunction } from "express";
import compression from "compression";
import { registerRoutes } from "./routes";
import { setupVite, serveStatic, log } from "./vite";
import { storage } from "./storage";
import { ensureAuthHandoffSchema } from "./authHandoff";
import { migrateStaffAuditLogsFromDisk } from "./staffAuditLog";

const app = express();

declare module 'http' {
  interface IncomingMessage {
    rawBody: unknown
  }
}
app.use(express.json({
  limit: "12mb",
  verify: (req, _res, buf) => {
    req.rawBody = buf;
  }
}));
app.use(express.urlencoded({ extended: false }));
app.use(compression());

app.use((req, res, next) => {
  const start = Date.now();
  const path = req.path;
  let capturedJsonResponse: Record<string, any> | undefined = undefined;

  const originalResJson = res.json;
  res.json = function (bodyJson, ...args) {
    capturedJsonResponse = bodyJson;
    return originalResJson.apply(res, [bodyJson, ...args]);
  };

  res.on("finish", () => {
    const duration = Date.now() - start;
    if (path.startsWith("/api")) {
      let logLine = `${req.method} ${path} ${res.statusCode} in ${duration}ms`;
      if (capturedJsonResponse) {
        logLine += ` :: ${JSON.stringify(capturedJsonResponse)}`;
      }

      if (logLine.length > 80) {
        logLine = logLine.slice(0, 79) + "…";
      }

      log(logLine);
    }
  });

  next();
});

(async () => {
  await storage.ensureDmSchema();
  await migrateStaffAuditLogsFromDisk();
  await storage.ensureCustomRolesSchema();
  await storage.ensureRuleSuggestionSchema();
  await storage.ensureContributionSuggestionSchema();
  await storage.ensurePublishedRulesSchema();
  await ensureAuthHandoffSchema();
  await storage.ensureFavoriteGifsSchema();
  await storage.ensureSiteAnnouncementSchema();
  await storage.ensureFriendsAndGroupChatsSchema();
  await storage.ensureUploadsSchema();
  await storage.ensureCustomStatusSchema();
  await storage.ensureDisplayNameSchema();
  await storage.ensureDoNotDisturbSchema();
  await storage.ensureAppearanceSchema();
  await storage.ensurePollsSchema();
  await storage.ensureMessageReactionsSchema();
  await storage.ensureMessagePaginationIndexes();
  await storage.ensureChannelTypeSchema();
  await storage.ensureServer();
  if (process.env.MESSAGE_ARCHIVE_DIR) {
    await storage.archiveOverflowingChannelMessages();
  } else {
    console.warn(
      "MESSAGE_ARCHIVE_DIR is not configured; channel archiving will stop new posts once a channel reaches 500 database messages.",
    );
  }

  const server = await registerRoutes(app);

  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    const status = err.status || err.statusCode || 500;
    const message = err.message || "Internal Server Error";

    res.status(status).json({ message });
    throw err;
  });

  // importantly only setup vite in development and after
  // setting up all the other routes so the catch-all route
  // doesn't interfere with the other routes
  if (app.get("env") === "development") {
    await setupVite(app, server);
  } else {
    serveStatic(app);
  }

  // ALWAYS serve the app on the port specified in the environment variable PORT
  // Other ports are firewalled. Default to 5000 if not specified.
  // this serves both the API and the client.
  // It is the only port that is not firewalled.
  const port = parseInt(process.env.PORT || '5000', 10);
  server.listen({
    port,
    host: "0.0.0.0",
    reusePort: true,
  }, () => {
    log(`serving on port ${port}`);
  });
})();
