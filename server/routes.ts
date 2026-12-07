import express, { type Express, Response } from "express";
import { createServer, type Server } from "http";
import { Server as SocketServer, type Socket } from "socket.io";
import passport from "passport";
import { storage } from "./storage";
import {
  setupAuth,
  isAuthenticated,
  createLocalSessionUser,
  hashPassword,
  verifyPassword,
  isGoogleAuthConfigured,
  createBrowserWispToken,
  verifyBrowserWispToken,
} from "./auth";
import type { Profile as GoogleProfile } from "passport-google-oauth20";
import { server as wisp, logging as wispLogging } from "@mercuryworkshop/wisp-js/server";
import {
  insertServerMessageSchema,
  insertDmMessageSchema,
  sendTitanBotMessageSchema,
  createDmConversationSchema,
  createChannelSchema,
  createGroupChatSchema,
  updateGroupChatSchema,
  updateGroupChatMemberSchema,
  insertGroupChatMessageSchema,
  respondToDmRequestSchema,
  updateFriendNicknameSchema,
  updateUsernameSchema,
  updateCustomStatusSchema,
  updateDisplayNameSchema,
  updateDoNotDisturbSchema,
  updateAppearanceSchema,
  updateChannelSchema,
  updateAdminSchema,
  updateOwnerSchema,
  resetMemberPasswordSchema,
  banUserSchema,
  localSignupSchema,
  localLoginSchema,
  updateRealNameSchema,
  updateEmailSchema,
  favoriteGifInputSchema,
  siteAnnouncementInputSchema,
  createRuleSuggestionSchema,
  reviewRuleSuggestionSchema,
  createContributionSuggestionSchema,
  reviewContributionSuggestionSchema,
  customRoleInputSchema,
  memberCustomRolesInputSchema,
  ruleContentSchema,
  createPollSchema,
  voteOnPollSchema,
  messagePaginationSchema,
  toggleMessageReactionSchema,
  isValidUsername,
} from "@shared/schema";
import {
  isInlineAttachment,
  MAX_ATTACHMENT_BYTES,
  MAX_AVATAR_BYTES,
  UPLOAD_ROOT,
  getUpload,
  removeUpload,
  saveUpload,
} from "./fileUploads";
import { appendStaffAuditLog, getStaffAuditLogs } from "./staffAuditLog";
import {
  getGroqApiKeys,
  getGroqModel,
  GroqFailoverError,
  requestGroqCompletion,
} from "./groq";
import { consumeAuthHandoff, createAuthHandoff } from "./authHandoff";

const SERVER_ROOM = "server:main";
const STAFF_ROOM = "server:main:staff";
const OWNER_ROOM = "server:main:owners";
const MAX_VOICE_ROOM_SIZE = 8;
const connectedUsers = new Map<string, string>();
const MAX_BROWSER_WISP_CONNECTIONS_PER_USER = 3;
const browserWispConnectionsByUserId = new Map<string, number>();

function isStaffChannel(channelName: string) {
  return channelName.trim().toLowerCase() === "staff";
}

function isAuditLogChannel(channelName: string) {
  return channelName.trim().toLowerCase() === "audit-log";
}

function isPrivateStaffChannel(channelName: string) {
  return isStaffChannel(channelName) || isAuditLogChannel(channelName);
}

function getMessageContentForAudit(
  message: Awaited<ReturnType<typeof storage.getMessageForAudit>>,
) {
  if (!message) return undefined;
  return [
    message.content.trim(),
    message.pollData
      ? `Poll: ${message.pollData.question}\nOptions: ${message.pollData.options.join(", ")}`
      : "",
    message.attachmentName ? `Attachment: ${message.attachmentName}` : "",
  ].filter(Boolean).join("\n\n") || "[No text or attachment content]";
}

function publicUser(user: any, viewer?: { id: string; isOwner: boolean }) {
  const { passwordHash: _passwordHash, email, ...safeUser } = user;
  const canViewRealName = viewer?.isOwner || viewer?.id === user.id;
  return {
    ...safeUser,
    email: viewer?.isOwner || viewer?.id === user.id ? email : null,
    firstName: canViewRealName ? safeUser.firstName : null,
    lastName: canViewRealName ? safeUser.lastName : null,
    status: safeUser.status === "online" ? "online" : "offline",
  };
}

function userIdFromRequest(req: any): string {
  return req.user.claims.sub;
}

async function activeUser(req: any, res: Response, requireRealName = true) {
  const userId = userIdFromRequest(req);
  const user = await storage.getUser(userId);
  if (!user) {
    res.status(401).json({ message: "User not found" });
    return undefined;
  }
  if (await storage.isUserBanned(userId)) {
    res.status(403).json({ message: "You are banned from this server" });
    return undefined;
  }
  if (requireRealName && (!user.firstName?.trim() || !user.lastName?.trim())) {
    res.status(428).json({ message: "Complete your real name before continuing" });
    return undefined;
  }
  return user;
}

async function adminUser(req: any, res: Response) {
  const user = await activeUser(req, res);
  if (!user) return undefined;
  if (!user.isAdmin) {
    res.status(403).json({ message: "Admin permission required" });
    return undefined;
  }
  return user;
}

function sendError(res: Response, error: any, fallback: string, status = 400) {
  console.error(fallback, error);
  res.status(status).json({ message: error?.message || fallback });
}

interface GifSearchResult {
  id: string;
  title: string;
  url: string;
  previewUrl: string;
  width: number;
  height: number;
}

function isGifCdnUrl(url: URL) {
  return (
    url.protocol === "https:" &&
    (url.hostname === "media.tenor.com" ||
      url.hostname === "media.giphy.com" ||
      /^media\d+\.giphy\.com$/i.test(url.hostname))
  );
}

function isAllowedFavoriteGifUrl(value: string) {
  if (/^\/uploads\/[a-z]+\/[^/?#]+$/.test(value)) return true;
  try {
    const url = new URL(value);
    return url.protocol === "https:" &&
      (isGifCdnUrl(url) || /\.gif$/i.test(url.pathname));
  } catch {
    return false;
  }
}

export async function registerRoutes(app: Express): Promise<Server> {
  await setupAuth(app);
  wisp.options.allow_direct_ip = false;
  wisp.options.allow_private_ips = false;
  wisp.options.allow_loopback_ips = false;
  wisp.options.allow_udp_streams = false;
  wisp.options.allow_tcp_streams = true;
  wisp.options.port_whitelist = [80, 443];
  wisp.options.stream_limit_per_host = 16;
  wisp.options.stream_limit_total = 64;
  wispLogging.set_level(wispLogging.ERROR);

  app.get("/api/browser/wisp-token", isAuthenticated, async (req: any, res: Response) => {
    try {
      res.set("Cache-Control", "no-store");
      const actor = await activeUser(req, res, false);
      if (!actor) return;
      res.json({ token: createBrowserWispToken(actor.id) });
    } catch (error) {
      sendError(res, error, "Failed to authorize browser connection", 500);
    }
  });

  app.get("/api/auth/google/status", (_req, res) => {
    res.set("Cache-Control", "no-store");
    res.json({ enabled: isGoogleAuthConfigured() });
  });

  app.get("/api/auth/google", (req, res, next) => {
    if (!isGoogleAuthConfigured()) {
      return res.redirect("/login?error=google_not_configured");
    }
    passport.authenticate("google", {
      scope: ["email", "profile"],
    })(req, res, next);
  });

  app.get("/api/auth/google/callback", (req: any, res, next) => {
    passport.authenticate(
      "google",
      { session: false },
      async (error: Error | null, authenticatedUser?: Express.User | false) => {
        if (error || !authenticatedUser) {
          if (error) console.error("Google sign-in failed", error);
          return res.redirect("/login?error=google_failed");
        }

        try {
          const profile = authenticatedUser as GoogleProfile;
          const email = profile.emails?.find((item) => item.verified)?.value?.trim().toLowerCase();
          if (
            !email ||
            !/^(?:[^@.]+(?:\.[^@.]+)*\.\d+@mypisd\.net|[^@]+@pisd\.edu)$/i.test(email)
          ) {
            return res.redirect("/login?error=google_school_email_required");
          }

          const user = await storage.getUserByEmail(email);
          if (!user) return res.redirect("/login?error=google_account_not_found");
          if (await storage.isUserBanned(user.id)) {
            return res.redirect("/login?error=google_account_banned");
          }

          req.login(createLocalSessionUser(user), (loginError: Error | null) => {
            if (loginError) {
              console.error("Failed to create Google sign-in session", loginError);
              return res.redirect("/login?error=google_failed");
            }
            res.redirect("/");
          });
        } catch (callbackError) {
          console.error("Failed to complete Google sign-in", callbackError);
          res.redirect("/login?error=google_failed");
        }
      },
    )(req, res, next);
  });

  app.get("/api/rules", async (_req, res: Response) => {
    try {
      res.set("Cache-Control", "no-store");
      res.json(await storage.getPublishedRules());
    } catch (error) {
      sendError(res, error, "Failed to fetch published rules", 500);
    }
  });

  app.post("/api/rules", isAuthenticated, async (req: any, res: Response) => {
    try {
      const actor = await activeUser(req, res, false);
      if (!actor) return;
      if (!actor.isOwner) return res.status(403).json({ message: "Owner permission required" });
      const parsed = ruleContentSchema.parse(req.body);
      res.status(201).json(await storage.createPublishedRule(parsed.content));
    } catch (error) {
      sendError(res, error, "Failed to add rule");
    }
  });

  app.patch("/api/rules/:ruleId", isAuthenticated, async (req: any, res: Response) => {
    try {
      const actor = await activeUser(req, res, false);
      if (!actor) return;
      if (!actor.isOwner) return res.status(403).json({ message: "Owner permission required" });
      const parsed = ruleContentSchema.parse(req.body);
      const updated = await storage.updatePublishedRule(req.params.ruleId, parsed.content);
      if (!updated) return res.status(404).json({ message: "Rule not found" });
      res.json(updated);
    } catch (error) {
      sendError(res, error, "Failed to update rule");
    }
  });

  app.delete("/api/rules/:ruleId", isAuthenticated, async (req: any, res: Response) => {
    try {
      const actor = await activeUser(req, res, false);
      if (!actor) return;
      if (!actor.isOwner) return res.status(403).json({ message: "Owner permission required" });
      const deleted = await storage.deletePublishedRule(req.params.ruleId);
      if (!deleted) return res.status(404).json({ message: "Rule not found" });
      res.json({ deleted: true });
    } catch (error) {
      sendError(res, error, "Failed to delete rule", 500);
    }
  });

  app.get("/api/rule-suggestions/mine", isAuthenticated, async (req: any, res: Response) => {
    try {
      const actor = await activeUser(req, res, false);
      if (!actor) return;
      res.set("Cache-Control", "no-store");
      res.json(await storage.getRuleSuggestionsByUser(actor.id));
    } catch (error) {
      sendError(res, error, "Failed to fetch your rule suggestions", 500);
    }
  });

  app.get("/api/rule-suggestions/notices", isAuthenticated, async (req: any, res: Response) => {
    try {
      const actor = await activeUser(req, res, false);
      if (!actor) return;
      res.set("Cache-Control", "no-store");
      res.json(await storage.getRuleSuggestionNotices(actor.id));
    } catch (error) {
      sendError(res, error, "Failed to fetch rule suggestion decisions", 500);
    }
  });

  app.post("/api/rule-suggestions", isAuthenticated, async (req: any, res: Response) => {
    try {
      const actor = await activeUser(req, res, false);
      if (!actor) return;
      const parsed = createRuleSuggestionSchema.parse(req.body);
      const suggestion = await storage.createRuleSuggestion(actor.id, parsed.suggestion);
      ioFor(app)?.to(OWNER_ROOM).emit("suggestions:created");
      res.status(201).json(suggestion);
    } catch (error) {
      sendError(res, error, "Failed to submit rule suggestion");
    }
  });

  app.post(
    "/api/rule-suggestions/:suggestionId/dismiss",
    isAuthenticated,
    async (req: any, res: Response) => {
      try {
        const actor = await activeUser(req, res, false);
        if (!actor) return;
        const dismissed = await storage.dismissRuleSuggestionNotice(actor.id, req.params.suggestionId);
        if (!dismissed) {
          return res.status(404).json({ message: "Rule suggestion notice not found" });
        }
        res.json({ dismissed: true });
      } catch (error) {
        sendError(res, error, "Failed to dismiss rule suggestion notice", 500);
      }
    },
  );

  app.get("/api/rule-suggestions/pending", isAuthenticated, async (req: any, res: Response) => {
    try {
      const actor = await activeUser(req, res, false);
      if (!actor) return;
      if (!actor.isOwner) return res.status(403).json({ message: "Owner permission required" });
      res.set("Cache-Control", "no-store");
      res.json(await storage.getPendingRuleSuggestions());
    } catch (error) {
      sendError(res, error, "Failed to fetch pending rule suggestions", 500);
    }
  });

  app.get("/api/suggestions/pending-count", isAuthenticated, async (req: any, res: Response) => {
    try {
      const actor = await activeUser(req, res, false);
      if (!actor) return;
      if (!actor.isOwner) return res.status(403).json({ message: "Owner permission required" });
      res.set("Cache-Control", "no-store");
      const counts = await storage.getPendingSuggestionCounts();
      res.json({
        ...counts,
        total: counts.ruleSuggestions + counts.contributionSuggestions,
      });
    } catch (error) {
      sendError(res, error, "Failed to fetch pending suggestion counts", 500);
    }
  });

  app.patch(
    "/api/rule-suggestions/:suggestionId",
    isAuthenticated,
    async (req: any, res: Response) => {
      try {
        const actor = await activeUser(req, res, false);
        if (!actor) return;
        if (!actor.isOwner) return res.status(403).json({ message: "Owner permission required" });
        const parsed = reviewRuleSuggestionSchema.parse(req.body);
        const reviewed = await storage.reviewRuleSuggestion(
          req.params.suggestionId,
          parsed.status,
          parsed.reason,
          parsed.approvedText || null,
        );
        if (!reviewed) {
          return res.status(409).json({ message: "This suggestion has already been reviewed" });
        }
        res.json(reviewed);
      } catch (error) {
        sendError(res, error, "Failed to review rule suggestion");
      }
    },
  );

  app.post(
    "/api/rule-suggestions/:suggestionId/unapprove",
    isAuthenticated,
    async (req: any, res: Response) => {
      try {
        const actor = await activeUser(req, res, false);
        if (!actor) return;
        if (!actor.isOwner) return res.status(403).json({ message: "Owner permission required" });
        const unapproved = await storage.unapproveRuleSuggestion(req.params.suggestionId);
        if (!unapproved) {
          return res.status(409).json({ message: "This suggestion is not currently approved" });
        }
        res.json(unapproved);
      } catch (error) {
        sendError(res, error, "Failed to unapprove rule suggestion");
      }
    },
  );

  app.get("/api/contribution-suggestions/mine", isAuthenticated, async (req: any, res: Response) => {
    try {
      const actor = await activeUser(req, res, false);
      if (!actor) return;
      res.set("Cache-Control", "no-store");
      res.json(await storage.getContributionSuggestionsByUser(actor.id));
    } catch (error) {
      sendError(res, error, "Failed to fetch your website suggestions", 500);
    }
  });

  app.get("/api/contribution-suggestions/notices", isAuthenticated, async (req: any, res: Response) => {
    try {
      const actor = await activeUser(req, res, false);
      if (!actor) return;
      res.set("Cache-Control", "no-store");
      res.json(await storage.getContributionSuggestionNotices(actor.id));
    } catch (error) {
      sendError(res, error, "Failed to fetch website suggestion decisions", 500);
    }
  });

  app.post("/api/contribution-suggestions", isAuthenticated, async (req: any, res: Response) => {
    try {
      const actor = await activeUser(req, res, false);
      if (!actor) return;
      const parsed = createContributionSuggestionSchema.parse(req.body);
      const suggestion = await storage.createContributionSuggestion(actor.id, parsed.suggestion);
      ioFor(app)?.to(OWNER_ROOM).emit("suggestions:created");
      res.status(201).json(suggestion);
    } catch (error) {
      sendError(res, error, "Failed to submit website suggestion");
    }
  });

  app.post(
    "/api/contribution-suggestions/:suggestionId/dismiss",
    isAuthenticated,
    async (req: any, res: Response) => {
      try {
        const actor = await activeUser(req, res, false);
        if (!actor) return;
        const dismissed = await storage.dismissContributionSuggestionNotice(
          actor.id,
          req.params.suggestionId,
        );
        if (!dismissed) {
          return res.status(404).json({ message: "Website suggestion notice not found" });
        }
        res.json({ dismissed: true });
      } catch (error) {
        sendError(res, error, "Failed to dismiss website suggestion notice", 500);
      }
    },
  );

  app.get("/api/contribution-suggestions/pending", isAuthenticated, async (req: any, res: Response) => {
    try {
      const actor = await activeUser(req, res, false);
      if (!actor) return;
      if (!actor.isOwner) return res.status(403).json({ message: "Owner permission required" });
      res.set("Cache-Control", "no-store");
      res.json(await storage.getPendingContributionSuggestions());
    } catch (error) {
      sendError(res, error, "Failed to fetch pending website suggestions", 500);
    }
  });

  app.patch(
    "/api/contribution-suggestions/:suggestionId",
    isAuthenticated,
    async (req: any, res: Response) => {
      try {
        const actor = await activeUser(req, res, false);
        if (!actor) return;
        if (!actor.isOwner) return res.status(403).json({ message: "Owner permission required" });
        const parsed = reviewContributionSuggestionSchema.parse(req.body);
        const reviewed = await storage.reviewContributionSuggestion(
          req.params.suggestionId,
          parsed.status,
          parsed.reason,
        );
        if (!reviewed) {
          return res.status(409).json({ message: "This suggestion has already been reviewed" });
        }
        res.json(reviewed);
      } catch (error) {
        sendError(res, error, "Failed to review website suggestion");
      }
    },
  );

  app.get("/api/site-announcement", async (_req, res: Response) => {
    try {
      res.set("Cache-Control", "no-store");
      res.json((await storage.getSiteAnnouncement()) || null);
    } catch (error) {
      sendError(res, error, "Failed to fetch site announcement", 500);
    }
  });

  app.get("/api/favorite-gifs", isAuthenticated, async (req: any, res: Response) => {
    try {
      const actor = await activeUser(req, res, false);
      if (!actor) return;
      res.json(await storage.getFavoriteGifs(actor.id));
    } catch (error) {
      sendError(res, error, "Failed to fetch favorite GIFs", 500);
    }
  });

  app.post("/api/favorite-gifs", isAuthenticated, async (req: any, res: Response) => {
    try {
      const actor = await activeUser(req, res, false);
      if (!actor) return;
      const favorite = favoriteGifInputSchema.parse(req.body);
      if (
        !isAllowedFavoriteGifUrl(favorite.url) ||
        !isAllowedFavoriteGifUrl(favorite.previewUrl)
      ) {
        return res.status(400).json({ message: "Only GIF image URLs can be favorited" });
      }
      if (
        favorite.url.startsWith("/uploads/") &&
        (
          favorite.attachmentMimeType?.toLowerCase() !== "image/gif" ||
          !favorite.attachmentName ||
          !favorite.attachmentSize
        )
      ) {
        return res.status(400).json({ message: "Uploaded GIF details are required" });
      }
      const saved = await storage.addFavoriteGif(actor.id, favorite);
      res.status(201).json(saved);
    } catch (error: any) {
      sendError(res, error, "Failed to favorite GIF");
    }
  });

  app.delete("/api/favorite-gifs/:favoriteId", isAuthenticated, async (req: any, res: Response) => {
    try {
      const actor = await activeUser(req, res, false);
      if (!actor) return;
      const removed = await storage.removeFavoriteGif(actor.id, req.params.favoriteId);
      if (!removed) return res.status(404).json({ message: "Favorite GIF not found" });
      res.json({ removed: true });
    } catch (error) {
      sendError(res, error, "Failed to remove favorite GIF", 500);
    }
  });

  app.post("/api/site-announcement", isAuthenticated, async (req: any, res: Response) => {
    try {
      const actor = await activeUser(req, res, false);
      if (!actor) return;
      if (!actor.isOwner || actor.username?.toLowerCase() !== "codecoems") {
        return res.status(403).json({ message: "Only the site owner can publish announcements" });
      }
      const { message } = siteAnnouncementInputSchema.parse(req.body);
      const announcement = await storage.publishSiteAnnouncement(message);
      await recordStaffAuditLog(app, {
        action: "site_announcement_published",
        actorName: actor.username || "Owner",
        actorId: actor.id,
        summary: "Published a site announcement",
        details: message,
      });
      res.json(announcement);
    } catch (error: any) {
      sendError(res, error, "Failed to publish site announcement");
    }
  });

  app.delete("/api/site-announcement", isAuthenticated, async (req: any, res: Response) => {
    try {
      const actor = await activeUser(req, res, false);
      if (!actor) return;
      if (!actor.isOwner || actor.username?.toLowerCase() !== "codecoems") {
        return res.status(403).json({ message: "Only the site owner can clear announcements" });
      }
      const cleared = await storage.clearSiteAnnouncement();
      if (cleared) {
        await recordStaffAuditLog(app, {
          action: "site_announcement_cleared",
          actorName: actor.username || "Owner",
          actorId: actor.id,
          summary: "Cleared the active site announcement",
        });
      }
      res.json({ cleared });
    } catch (error: any) {
      sendError(res, error, "Failed to clear site announcement");
    }
  });

  app.get("/uploads/:kind/:fileName", async (req, res, next) => {
    try {
      const upload = await getUpload(`${req.params.kind}/${req.params.fileName}`);
      if (!upload) return next();
      res.set({
        "Content-Type": upload.mimeType,
        "Content-Length": String(upload.size),
        "Cache-Control": "public, max-age=3600",
        "X-Content-Type-Options": "nosniff",
        "Content-Disposition": `${isInlineAttachment(upload.mimeType) ? "inline" : "attachment"}; filename="${upload.originalName}"`,
      });
      res.send(upload.data);
    } catch (error) {
      sendError(res, error, "Failed to fetch upload", 500);
    }
  });
  app.use("/uploads", express.static(UPLOAD_ROOT, { maxAge: "1h" }));

  app.get("/api/auth/username-available", async (req: any, res: Response) => {
    const username = String(req.query.username || "").trim();
    if (!isValidUsername(username)) {
      return res.json({
        available: false,
        reason: "Use 3-20 letters or numbers from any language, or underscores.",
      });
    }
    const existing = await storage.getUserByUsername(username);
    res.json({
      available: !existing,
      reason: existing ? "That username is already taken." : "Username is available.",
    });
  });

  app.post("/api/auth/handoff", isAuthenticated, async (req: any, res: Response) => {
    try {
      res.set("Cache-Control", "no-store");
      const requestOrigin = `${req.protocol}://${req.get("host")}`;
      if (req.get("origin") !== requestOrigin) {
        return res.status(403).json({ message: "Auth handoff must be requested from this site" });
      }
      const actor = await activeUser(req, res, false);
      if (!actor) return;
      res.json({ token: await createAuthHandoff(actor.id) });
    } catch (error) {
      sendError(res, error, "Failed to start sign-in transfer", 500);
    }
  });

  app.post("/api/auth/handoff/redeem", async (req: any, res: Response) => {
    try {
      res.set("Cache-Control", "no-store");
      if (req.get("origin") !== "https://ahs-chat.onrender.com") {
        return res.status(403).json({ message: "Sign-in transfers are only accepted on the main website" });
      }
      const token = req.body?.token;
      if (typeof token !== "string" || !/^[a-f0-9]{64}$/i.test(token)) {
        return res.status(400).json({ message: "Invalid or expired sign-in transfer" });
      }
      const userId = await consumeAuthHandoff(token);
      if (!userId) {
        return res.status(401).json({ message: "This sign-in transfer has expired or was already used" });
      }
      const user = await storage.getUser(userId);
      if (!user || await storage.isUserBanned(userId)) {
        return res.status(403).json({ message: "This account cannot sign in to the main website" });
      }
      await new Promise<void>((resolve, reject) => {
        req.login(createLocalSessionUser(user), (error: any) =>
          error ? reject(error) : resolve(),
        );
      });
      res.json(publicUser(user, user));
    } catch (error) {
      sendError(res, error, "Failed to complete sign-in transfer", 500);
    }
  });

  app.post("/api/auth/local/signup", async (req: any, res: Response) => {
    try {
      const parsed = localSignupSchema.parse(req.body);
      const existing = await storage.getUserByUsername(parsed.username);
      if (existing) {
        return res.status(409).json({ message: "That username is already taken" });
      }
      const existingEmail = await storage.getUserByEmail(parsed.email);
      if (existingEmail) {
        return res.status(409).json({ message: "That email is already associated with an account" });
      }
      const user = await storage.createLocalUser(
        parsed.username,
        parsed.email,
        await hashPassword(parsed.password),
        parsed.firstName,
        parsed.lastName,
      );
      await new Promise<void>((resolve, reject) => {
        req.login(createLocalSessionUser(user), (error: any) =>
          error ? reject(error) : resolve(),
        );
      });
      res.status(201).json(publicUser(user, user));
    } catch (error: any) {
      sendError(res, error, "Failed to create account");
    }
  });

  app.post("/api/auth/local/login", async (req: any, res: Response) => {
    try {
      const parsed = localLoginSchema.parse(req.body);
      const user = parsed.username.includes("@")
        ? await storage.getUserByEmail(parsed.username)
        : await storage.getUserByUsername(parsed.username);
      if (!user?.passwordHash || !(await verifyPassword(parsed.password, user.passwordHash))) {
        return res.status(401).json({ message: "Incorrect username/email or password" });
      }
      if (await storage.isUserBanned(user.id)) {
        return res.status(403).json({ message: "You are banned from this server" });
      }
      await new Promise<void>((resolve, reject) => {
        req.login(createLocalSessionUser(user), (error: any) =>
          error ? reject(error) : resolve(),
        );
      });
      res.json(publicUser(user, user));
    } catch (error: any) {
      sendError(res, error, "Failed to sign in");
    }
  });

  app.get("/api/auth/user", isAuthenticated, async (req: any, res: Response) => {
    try {
      await storage.ensureServer();
      const user = await activeUser(req, res, false);
      if (user) res.json(publicUser(user, user));
    } catch (error) {
      sendError(res, error, "Failed to fetch user", 500);
    }
  });

  app.patch("/api/profile/real-name", isAuthenticated, async (req: any, res: Response) => {
    try {
      const actor = await activeUser(req, res, false);
      if (!actor) return;
      const parsed = updateRealNameSchema.parse(req.body);
      const user = await storage.updateRealName(actor.id, parsed.firstName, parsed.lastName);
      ioFor(app)?.to(SERVER_ROOM).emit("member:updated", publicUser(user));
      res.json(publicUser(user, user));
    } catch (error: any) {
      sendError(res, error, "Failed to save real name");
    }
  });

  app.patch("/api/profile/email", isAuthenticated, async (req: any, res: Response) => {
    try {
      const actor = await activeUser(req, res, false);
      if (!actor) return;
      const parsed = updateEmailSchema.parse(req.body);
      const existing = await storage.getUserByEmail(parsed.email);
      if (existing && existing.id !== actor.id) {
        return res.status(409).json({ message: "That email is already associated with an account" });
      }
      const user = await storage.updateEmail(actor.id, parsed.email);
      ioFor(app)?.to(SERVER_ROOM).emit("member:updated", publicUser(user));
      res.json(publicUser(user, user));
    } catch (error: any) {
      sendError(res, error, "Failed to save email");
    }
  });

  app.post("/api/username", isAuthenticated, async (req: any, res: Response) => {
    try {
      const actor = await activeUser(req, res);
      if (!actor) return;
      const parsed = updateUsernameSchema.parse(req.body);
      const existing = await storage.getUserByUsername(parsed.username);
      if (existing && existing.id !== actor.id) {
        return res.status(400).json({ message: "Username already taken" });
      }
      res.json(publicUser(await storage.updateUsername(actor.id, parsed.username), actor));
    } catch (error: any) {
      sendError(res, error, "Failed to update username");
    }
  });

  app.post("/api/profile/avatar", isAuthenticated, async (req: any, res: Response) => {
    try {
      const actor = await activeUser(req, res);
      if (!actor) return;
      const upload = await saveUpload(req.body?.dataUrl, "profile-picture", {
        kind: "avatar",
        maxBytes: MAX_AVATAR_BYTES,
      });
      const user = await storage.updateProfileImage(actor.id, upload.url);
      await removeUpload(actor.profileImageUrl);
      ioFor(app)?.to(SERVER_ROOM).emit("member:updated", publicUser(user));
      res.json(publicUser(user, actor));
    } catch (error: any) {
      sendError(res, error, "Failed to update profile picture");
    }
  });

  app.patch("/api/profile/status", isAuthenticated, async (req: any, res: Response) => {
    try {
      const actor = await activeUser(req, res);
      if (!actor) return;
      const parsed = updateCustomStatusSchema.parse(req.body);
      const user = await storage.updateCustomStatus(actor.id, parsed.customStatus || null);
      ioFor(app)?.to(SERVER_ROOM).emit("member:updated", publicUser(user));
      res.json(publicUser(user, actor));
    } catch (error: any) {
      sendError(res, error, "Failed to update status");
    }
  });

  app.patch("/api/profile/display-name", isAuthenticated, async (req: any, res: Response) => {
    try {
      const actor = await activeUser(req, res);
      if (!actor) return;
      const parsed = updateDisplayNameSchema.parse(req.body);
      const user = await storage.updateDisplayName(actor.id, parsed.displayName || null);
      ioFor(app)?.to(SERVER_ROOM).emit("member:updated", publicUser(user));
      res.json(publicUser(user, actor));
    } catch (error) {
      sendError(res, error, "Failed to update display name");
    }
  });

  app.patch("/api/profile/do-not-disturb", isAuthenticated, async (req: any, res: Response) => {
    try {
      const actor = await activeUser(req, res);
      if (!actor) return;
      const parsed = updateDoNotDisturbSchema.parse(req.body);
      const user = await storage.updateDoNotDisturb(actor.id, parsed.enabled);
      ioFor(app)?.to(SERVER_ROOM).emit("member:updated", publicUser(user));
      res.json(publicUser(user, actor));
    } catch (error: any) {
      sendError(res, error, "Failed to update Do Not Disturb");
    }
  });

  app.patch("/api/profile/appearance", isAuthenticated, async (req: any, res: Response) => {
    try {
      const actor = await activeUser(req, res);
      if (!actor) return;
      const parsed = updateAppearanceSchema.parse(req.body);
      const user = await storage.updateAppearance(
        actor.id,
        parsed.themeColor,
        parsed.usernameColor,
      );
      ioFor(app)?.to(SERVER_ROOM).emit("member:updated", publicUser(user));
      res.json(publicUser(user, actor));
    } catch (error: any) {
      sendError(res, error, "Failed to update appearance");
    }
  });

  app.post("/api/uploads", isAuthenticated, async (req: any, res: Response) => {
    try {
      if (!(await activeUser(req, res))) return;
      const upload = await saveUpload(req.body?.dataUrl, req.body?.fileName, {
        kind: "attachment",
        maxBytes: MAX_ATTACHMENT_BYTES,
      });
      res.status(201).json(upload);
    } catch (error: any) {
      sendError(res, error, "Failed to upload file");
    }
  });

  app.get("/api/gifs/search", isAuthenticated, async (req: any, res: Response) => {
    try {
      if (!(await activeUser(req, res))) return;
      const query = String(req.query.q || "").trim().slice(0, 100);
      let cursor: { tenorPos?: string | null; giphyOffset?: number | null } | undefined;
      if (req.query.cursor) {
        try {
          const parsedCursor = JSON.parse(String(req.query.cursor));
          if (
            !parsedCursor ||
            typeof parsedCursor !== "object" ||
            (parsedCursor.tenorPos != null && typeof parsedCursor.tenorPos !== "string") ||
            (parsedCursor.giphyOffset != null &&
              (!Number.isInteger(parsedCursor.giphyOffset) || parsedCursor.giphyOffset < 0))
          ) {
            return res.status(400).json({ message: "Invalid GIF search cursor" });
          }
          cursor = parsedCursor;
        } catch {
          return res.status(400).json({ message: "Invalid GIF search cursor" });
        }
      }
      const providers: Array<{
        name: "Tenor" | "GIPHY";
        search: () => Promise<{ gifs: GifSearchResult[]; next: string | number | null }>;
      }> = [];
      const tenorApiKey = process.env.TENOR_API_KEY;
      const giphyApiKey = process.env.GIPHY_API_KEY;

      if (tenorApiKey) {
        providers.push({
          name: "Tenor",
          search: async () => {
            if (cursor && cursor.tenorPos == null) return { gifs: [], next: null };
            const endpoint = query
              ? "https://tenor.googleapis.com/v2/search"
              : "https://tenor.googleapis.com/v2/featured";
            const url = new URL(endpoint);
            url.searchParams.set("key", tenorApiKey);
            url.searchParams.set("client_key", "ahs-chat");
            url.searchParams.set("limit", "24");
            url.searchParams.set("media_filter", "gif,tinygif");
            if (query) url.searchParams.set("q", query);
            if (cursor?.tenorPos) url.searchParams.set("pos", cursor.tenorPos);

            const response = await fetch(url);
            if (!response.ok) throw new Error(`Tenor returned ${response.status}`);
            const responseText = await response.text();
            let payload: {
              results?: Array<{
                id?: string;
                content_description?: string;
                media_formats?: Record<string, { url?: string; dims?: [number, number] }>;
              }>;
              next?: string;
            };
            try {
              payload = JSON.parse(responseText);
            } catch {
              throw new Error("Tenor returned a non-JSON response");
            }
            const gifs = (payload.results || []).flatMap((result) => {
              const formats = result.media_formats || {};
              const media = formats.gif || formats.mediumgif || formats.tinygif;
              const preview = formats.tinygif || media;
              if (!result.id || !media?.url || !preview?.url) return [];
              return [{
                id: `tenor:${result.id}`,
                title: result.content_description || "Tenor GIF",
                url: media.url,
                previewUrl: preview.url,
                width: media.dims?.[0] || 240,
                height: media.dims?.[1] || 180,
              }];
            });
            return { gifs, next: payload.next || null };
          },
        });
      }

      if (giphyApiKey) {
        providers.push({
          name: "GIPHY",
          search: async () => {
            if (cursor && cursor.giphyOffset == null) return { gifs: [], next: null };
            const offset = cursor?.giphyOffset ?? 0;
            const url = new URL(
              query
                ? "https://api.giphy.com/v1/gifs/search"
                : "https://api.giphy.com/v1/gifs/trending",
            );
            url.searchParams.set("api_key", giphyApiKey);
            url.searchParams.set("limit", "24");
            url.searchParams.set("offset", String(offset));
            url.searchParams.set("rating", "g");
            if (query) url.searchParams.set("q", query);

            const response = await fetch(url);
            if (!response.ok) throw new Error(`GIPHY returned ${response.status}`);
            const responseText = await response.text();
            let payload: {
              data?: Array<{
                id?: string;
                title?: string;
                images?: Record<string, {
                  url?: string;
                  width?: string;
                  height?: string;
                }>;
              }>;
              pagination?: { total_count?: number; offset?: number; count?: number };
            };
            try {
              payload = JSON.parse(responseText);
            } catch {
              throw new Error("GIPHY returned a non-JSON response");
            }
            const gifs = (payload.data || []).flatMap((result) => {
              const media = result.images?.original;
              const preview = result.images?.fixed_width_small || result.images?.fixed_width || media;
              if (!result.id || !media?.url || !preview?.url) return [];
              return [{
                id: `giphy:${result.id}`,
                title: result.title || "GIPHY GIF",
                url: media.url,
                previewUrl: preview.url,
                width: Number(media.width) || 240,
                height: Number(media.height) || 180,
              }];
            });
            const count = payload.pagination?.count ?? gifs.length;
            const next =
              offset + count < (payload.pagination?.total_count ?? offset + count)
                ? offset + count
                : null;
            return { gifs, next };
          },
        });
      }

      if (providers.length === 0) {
        return res.status(503).json({
          message: "GIF search is not configured. Set TENOR_API_KEY or GIPHY_API_KEY.",
        });
      }

      const outcomes = await Promise.all(
        providers.map(async (provider) => {
          try {
            return { provider: provider.name, ...await provider.search() };
          } catch (error) {
            return {
              provider: provider.name,
              error: error instanceof Error ? error.message : "Unknown provider error",
            };
          }
        }),
      );
      const gifs = outcomes.flatMap((outcome) => "gifs" in outcome ? outcome.gifs : []);
      const failures = outcomes.flatMap((outcome) =>
        "error" in outcome ? [`${outcome.provider}: ${outcome.error}`] : [],
      );
      if (gifs.length === 0 && failures.length > 0) {
        throw new Error(failures.join("; "));
      }
      const tenorOutcome = outcomes.find((outcome) => outcome.provider === "Tenor");
      const giphyOutcome = outcomes.find((outcome) => outcome.provider === "GIPHY");
      res.json({
        gifs,
        providers: outcomes.filter((outcome) => "gifs" in outcome).map((outcome) => outcome.provider),
        cursor: {
          tenorPos:
            tenorOutcome && "next" in tenorOutcome && typeof tenorOutcome.next === "string"
              ? tenorOutcome.next
              : null,
          giphyOffset:
            giphyOutcome && "next" in giphyOutcome && typeof giphyOutcome.next === "number"
              ? giphyOutcome.next
              : null,
        },
        warning: failures.length > 0 ? `Some GIF providers failed: ${failures.join("; ")}` : undefined,
      });
    } catch (error: any) {
      sendError(res, error, "Failed to search GIFs", 502);
    }
  });

  app.post("/api/gifs/import", isAuthenticated, async (req: any, res: Response) => {
    try {
      if (!(await activeUser(req, res))) return;
      const sourceUrl = new URL(String(req.body?.url || ""));
      if (!isGifCdnUrl(sourceUrl)) {
        return res.status(400).json({ message: "Only GIFs from Tenor or GIPHY can be imported" });
      }

      const response = await fetch(sourceUrl);
      if (!response.ok) throw new Error(`GIF provider returned ${response.status}`);
      if (!isGifCdnUrl(new URL(response.url))) {
        return res.status(400).json({ message: "GIF provider redirected to an unsupported host" });
      }
      const contentType = (response.headers.get("content-type") || "").split(";")[0].toLowerCase();
      if (!["image/gif", "image/webp", "image/jpeg", "image/png"].includes(contentType)) {
        return res.status(400).json({ message: "That GIF result is not an image" });
      }
      const buffer = Buffer.from(await response.arrayBuffer());
      if (buffer.length === 0 || buffer.length > MAX_ATTACHMENT_BYTES) {
        return res.status(400).json({ message: "That GIF is larger than 8 MB" });
      }
      const extension = contentType === "image/jpeg" ? "jpg" : contentType.split("/")[1];
      const dataUrl = `data:${contentType};base64,${buffer.toString("base64")}`;
      const upload = await saveUpload(dataUrl, `gif.${extension}`, {
        kind: "attachment",
        maxBytes: MAX_ATTACHMENT_BYTES,
      });
      res.status(201).json(upload);
    } catch (error: any) {
      sendError(res, error, "Failed to import GIF");
    }
  });

  app.get("/api/server", isAuthenticated, async (req: any, res: Response) => {
    try {
      const actor = await activeUser(req, res);
      if (!actor) return;
      const server = await storage.ensureServer();
      const [channels, members] = await Promise.all([
        storage.getChannels(),
        storage.getMembers(),
      ]);
      res.json({
        server,
        channels: actor.isAdmin
          ? channels
          : channels.filter((channel) => !isPrivateStaffChannel(channel.name)),
        members: members.map((member) => publicUser(member, actor)),
      });
    } catch (error) {
      sendError(res, error, "Failed to fetch server", 500);
    }
  });

  app.get("/api/server/roles", isAuthenticated, async (req: any, res: Response) => {
    try {
      const actor = await activeUser(req, res, false);
      if (!actor) return;
      if (!actor.isOwner) return res.status(403).json({ message: "Owner permission required" });
      res.set("Cache-Control", "no-store");
      res.json(await storage.getCustomRoles());
    } catch (error) {
      sendError(res, error, "Failed to fetch roles", 500);
    }
  });

  app.post("/api/server/roles", isAuthenticated, async (req: any, res: Response) => {
    try {
      const actor = await activeUser(req, res, false);
      if (!actor) return;
      if (!actor.isOwner) return res.status(403).json({ message: "Owner permission required" });
      const parsed = customRoleInputSchema.parse(req.body);
      res.status(201).json(await storage.createCustomRole(parsed.name, parsed.color));
    } catch (error) {
      sendError(res, error, "Failed to create role");
    }
  });

  app.delete("/api/server/roles/:roleId", isAuthenticated, async (req: any, res: Response) => {
    try {
      const actor = await activeUser(req, res, false);
      if (!actor) return;
      if (!actor.isOwner) return res.status(403).json({ message: "Owner permission required" });
      const deleted = await storage.deleteCustomRole(req.params.roleId);
      if (!deleted) return res.status(404).json({ message: "Role not found" });
      res.json({ deleted: true });
    } catch (error) {
      sendError(res, error, "Failed to delete role", 500);
    }
  });

  app.put(
    "/api/server/members/:userId/roles",
    isAuthenticated,
    async (req: any, res: Response) => {
      try {
        const actor = await activeUser(req, res, false);
        if (!actor) return;
        if (!actor.isOwner) return res.status(403).json({ message: "Owner permission required" });
        const target = await storage.getUser(req.params.userId);
        if (!target) return res.status(404).json({ message: "Member not found" });
        const parsed = memberCustomRolesInputSchema.parse(req.body);
        const roles = await storage.getCustomRoles();
        const validRoleIds = new Set(roles.map((role) => role.id));
        if (parsed.roleIds.some((roleId) => !validRoleIds.has(roleId))) {
          return res.status(400).json({ message: "One or more selected roles no longer exist" });
        }
        await storage.setMemberCustomRoles(target.id, parsed.roleIds);
        res.json({ roles: roles.filter((role) => parsed.roleIds.includes(role.id)) });
      } catch (error) {
        sendError(res, error, "Failed to assign roles");
      }
    },
  );

  app.get("/api/dms", isAuthenticated, async (req: any, res: Response) => {
    try {
      const actor = await activeUser(req, res);
      if (!actor) return;
      res.json(await storage.getDmConversations(actor.id, actor.isOwner));
    } catch (error) {
      sendError(res, error, "Failed to fetch direct messages", 500);
    }
  });

  app.get("/api/titan-bot/messages", isAuthenticated, async (req: any, res: Response) => {
    try {
      const actor = await activeUser(req, res);
      if (!actor) return;
      res.json(await storage.getTitanBotMessages(actor.id));
    } catch (error) {
      sendError(res, error, "Failed to fetch Titan Bot messages", 500);
    }
  });

  app.post("/api/titan-bot/messages", isAuthenticated, async (req: any, res: Response) => {
    try {
      const actor = await activeUser(req, res);
      if (!actor) return;
      const { content } = sendTitanBotMessageSchema.parse(req.body);
      const apiKeys = getGroqApiKeys();
      if (!apiKeys.length) {
        return res.status(503).json({
          message: "Titan Bot is not set up yet. Configure GROQ_API_KEYS or GROQ_API_KEY on the server.",
        });
      }

      const history = await storage.getTitanBotMessages(actor.id, 20);
      let completion: Awaited<ReturnType<typeof requestGroqCompletion>>;
      try {
        completion = await requestGroqCompletion(
          apiKeys,
          getGroqModel(),
          [
            {
              role: "system",
              content:
                "You are Titan Bot, a friendly, helpful assistant for students at Titans Academy. Keep replies clear, casual, and age-appropriate. Avoid emojis; only use one when it adds real meaning to the response, and never add one just for decoration or at the end by default. Format responses with Markdown when useful. Write simple arithmetic with readable symbols; for complex equations, use valid LaTeX between \\( and \\) or \\[ and \\] instead of showing the syntax as plain text. You do not have access to school schedules, grades, student records, or private chats. Never ask for passwords, verification codes, or sensitive personal information. If you do not know something, say so.",
            },
            ...history.map((message) => ({
              role: message.role,
              content: message.content,
            })),
            { role: "user", content },
          ],
        );
      } catch (error) {
        if (!(error instanceof GroqFailoverError)) throw error;
        console.error("Titan Bot exhausted Groq failover options", {
          attempts: error.attempts,
          failures: error.failures,
        });
        if (error.failures.some(({ status }) => status === 429 || status === 498)) {
          return res.status(503).json({
            message: "Titan Bot is busy because Groq is rate-limiting requests. Try again shortly.",
          });
        }
        if (
          error.failures.length > 0 &&
          error.failures.every(({ status }) => status === 400 || status === 404)
        ) {
          return res.status(503).json({
            message: "Titan Bot couldn't use any configured Groq models. Check GROQ_MODELS or GROQ_MODEL.",
          });
        }
        if (
          error.failures.length > 0 &&
          error.failures.every(({ status }) => status === 401 || status === 403)
        ) {
          return res.status(503).json({
            message: "Titan Bot couldn't authenticate with any configured Groq API keys. Check GROQ_API_KEYS.",
          });
        }
        return res.status(502).json({
          message: "Titan Bot couldn't get a response from Groq using the configured keys and models. Please try again.",
        });
      }
      const reply = completion.choices?.[0]?.message?.content?.trim();
      if (!reply) {
        console.error("Titan Bot provider returned an empty response");
        return res.status(502).json({
          message: "Titan Bot couldn't create a reply. Please try again.",
        });
      }

      const userMessage = await storage.createTitanBotMessage(actor.id, "user", content);
      const botMessage = await storage.createTitanBotMessage(actor.id, "assistant", reply);
      res.json({ userMessage, botMessage });
    } catch (error: any) {
      sendError(res, error, "Failed to send Titan Bot message");
    }
  });

  app.put("/api/friends/:friendId/nickname", isAuthenticated, async (req: any, res: Response) => {
    try {
      const actor = await activeUser(req, res);
      if (!actor) return;
      const { nickname } = updateFriendNicknameSchema.parse(req.body);
      await storage.setFriendNickname(actor.id, req.params.friendId, nickname);
      res.json({ nickname: nickname || null });
    } catch (error: any) {
      sendError(res, error, "Failed to update friend nickname");
    }
  });

  app.get("/api/group-chats", isAuthenticated, async (req: any, res: Response) => {
    try {
      const actor = await activeUser(req, res);
      if (!actor) return;
      res.json(await storage.getGroupChats(actor.id));
    } catch (error) {
      sendError(res, error, "Failed to fetch group chats", 500);
    }
  });

  app.post("/api/group-chats", isAuthenticated, async (req: any, res: Response) => {
    try {
      const actor = await activeUser(req, res);
      if (!actor) return;
      const parsed = createGroupChatSchema.parse(req.body);
      const groupChat = await storage.createGroupChat(actor.id, parsed.name, parsed.memberIds);
      for (const member of groupChat.members) {
        ioFor(app)?.to(`user:${member.id}`).emit("group-chat:updated", {
          groupChatId: groupChat.id,
        });
      }
      await recordStaffAuditLog(app, {
        action: "group_created",
        actorId: actor.id,
        actorName: actor.username || actor.firstName || "Member",
        summary: `created group chat "${groupChat.name}"`,
        details: `Group ID: ${groupChat.id}\nMembers: ${groupChat.members.map((member) => member.username || member.id).join(", ")}`,
        targetId: groupChat.id,
        targetName: groupChat.name,
      });
      res.status(201).json(groupChat);
    } catch (error: any) {
      sendError(res, error, "Failed to create group chat");
    }
  });

  app.post("/api/group-chats/:groupChatId/members", isAuthenticated, async (req: any, res: Response) => {
    try {
      const actor = await activeUser(req, res);
      if (!actor) return;
      const { memberId } = updateGroupChatMemberSchema.parse(req.body);
      const groupChat = await storage.getGroupChat(req.params.groupChatId, actor.id);
      if (!groupChat) return res.status(404).json({ message: "Group chat not found" });
      if (groupChat.creatorId !== actor.id) {
        return res.status(403).json({ message: "Only the group creator can manage members" });
      }
      const updated = await storage.addGroupChatMember(groupChat.id, actor.id, memberId);
      if (!updated) return res.status(404).json({ message: "Group chat not found" });
      for (const member of updated.members) {
        ioFor(app)?.to(`user:${member.id}`).emit("group-chat:updated", {
          groupChatId: updated.id,
        });
      }
      const addedMember = updated.members.find((member) => member.id === memberId);
      await recordStaffAuditLog(app, {
        action: "group_member_added",
        actorId: actor.id,
        actorName: actor.username || actor.firstName || "Member",
        summary: `added ${addedMember?.username || memberId} to group chat "${updated.name}"`,
        details: `Group ID: ${updated.id}\nMember ID: ${memberId}`,
        targetId: updated.id,
        targetName: updated.name,
      });
      res.json(updated);
    } catch (error: any) {
      sendError(res, error, "Failed to add group chat member");
    }
  });

  app.delete("/api/group-chats/:groupChatId/members/:memberId", isAuthenticated, async (req: any, res: Response) => {
    try {
      const actor = await activeUser(req, res);
      if (!actor) return;
      const groupChat = await storage.getGroupChat(req.params.groupChatId, actor.id);
      if (!groupChat) return res.status(404).json({ message: "Group chat not found" });
      if (groupChat.creatorId !== actor.id) {
        return res.status(403).json({ message: "Only the group creator can manage members" });
      }
      const updated = await storage.removeGroupChatMember(
        groupChat.id,
        actor.id,
        req.params.memberId,
      );
      if (!updated) return res.status(404).json({ message: "Group chat not found" });
      const removedSocketId = connectedUsers.get(req.params.memberId);
      const removedSocket = removedSocketId
        ? ioFor(app)?.sockets.sockets.get(removedSocketId)
        : undefined;
      const removedVoiceRoom = removedSocket?.data.voiceRoom as
        | { roomType: "channel" | "group" | "dm"; roomId: string }
        | undefined;
      if (removedSocket && removedVoiceRoom?.roomType === "group" && removedVoiceRoom.roomId === groupChat.id) {
        endVoiceRoom(removedSocket, "You were removed from this group voice chat.");
      }
      for (const member of groupChat.members) {
        ioFor(app)?.to(`user:${member.id}`).emit("group-chat:updated", {
          groupChatId: updated.id,
        });
      }
      const removedMember = groupChat.members.find((member) => member.id === req.params.memberId);
      await recordStaffAuditLog(app, {
        action: "group_member_removed",
        actorId: actor.id,
        actorName: actor.username || actor.firstName || "Member",
        summary: `removed ${removedMember?.username || req.params.memberId} from group chat "${groupChat.name}"`,
        details: `Group ID: ${groupChat.id}\nMember ID: ${req.params.memberId}`,
        targetId: groupChat.id,
        targetName: groupChat.name,
      });
      res.json(updated);
    } catch (error: any) {
      sendError(res, error, "Failed to remove group chat member");
    }
  });

  app.patch("/api/group-chats/:groupChatId", isAuthenticated, async (req: any, res: Response) => {
    try {
      const actor = await activeUser(req, res);
      if (!actor) return;
      const { name } = updateGroupChatSchema.parse(req.body);
      const groupChat = await storage.getGroupChat(req.params.groupChatId, actor.id);
      if (!groupChat) return res.status(404).json({ message: "Group chat not found" });
      if (groupChat.creatorId !== actor.id) {
        return res.status(403).json({ message: "Only the group creator can edit this group" });
      }
      const updated = await storage.updateGroupChatName(groupChat.id, actor.id, name);
      if (!updated) return res.status(404).json({ message: "Group chat not found" });
      for (const member of updated.members) {
        ioFor(app)?.to(`user:${member.id}`).emit("group-chat:updated", {
          groupChatId: updated.id,
        });
      }
      await recordStaffAuditLog(app, {
        action: "group_updated",
        actorId: actor.id,
        actorName: actor.username || actor.firstName || "Member",
        summary: `renamed group chat "${groupChat.name}" to "${updated.name}"`,
        details: `Group ID: ${groupChat.id}\nPrevious name: ${groupChat.name}\nNew name: ${updated.name}`,
        targetId: groupChat.id,
        targetName: updated.name,
      });
      res.json(updated);
    } catch (error: any) {
      sendError(res, error, "Failed to update group chat");
    }
  });

  app.post("/api/group-chats/:groupChatId/avatar", isAuthenticated, async (req: any, res: Response) => {
    try {
      const actor = await activeUser(req, res);
      if (!actor) return;
      const groupChat = await storage.getGroupChat(req.params.groupChatId, actor.id);
      if (!groupChat) return res.status(404).json({ message: "Group chat not found" });
      if (groupChat.creatorId !== actor.id) {
        return res.status(403).json({ message: "Only the group creator can edit this group" });
      }
      const upload = await saveUpload(req.body?.dataUrl, "group-picture", {
        kind: "avatar",
        maxBytes: MAX_AVATAR_BYTES,
      });
      const updated = await storage.updateGroupChatProfileImage(
        groupChat.id,
        actor.id,
        upload.url,
      );
      if (!updated) {
        await removeUpload(upload.url);
        return res.status(404).json({ message: "Group chat not found" });
      }
      await removeUpload(groupChat.profileImageUrl);
      for (const member of updated.members) {
        ioFor(app)?.to(`user:${member.id}`).emit("group-chat:updated", {
          groupChatId: updated.id,
        });
      }
      await recordStaffAuditLog(app, {
        action: "group_avatar_updated",
        actorId: actor.id,
        actorName: actor.username || actor.firstName || "Member",
        summary: `changed the picture for group chat "${updated.name}"`,
        details: `Group ID: ${updated.id}`,
        targetId: updated.id,
        targetName: updated.name,
      });
      res.json(updated);
    } catch (error: any) {
      sendError(res, error, "Failed to update group picture");
    }
  });

  app.delete("/api/group-chats/:groupChatId", isAuthenticated, async (req: any, res: Response) => {
    try {
      const actor = await activeUser(req, res);
      if (!actor) return;
      const groupChat = await storage.getGroupChat(req.params.groupChatId, actor.id);
      if (!groupChat) return res.status(404).json({ message: "Group chat not found" });
      if (groupChat.creatorId !== actor.id) {
        return res.status(403).json({ message: "Only the group creator can delete this group" });
      }
      if (!(await storage.deleteGroupChat(groupChat.id, actor.id))) {
        return res.status(404).json({ message: "Group chat not found" });
      }
      await removeUpload(groupChat.profileImageUrl);
      for (const member of groupChat.members) {
        ioFor(app)?.to(`user:${member.id}`).emit("group-chat:updated", {
          groupChatId: groupChat.id,
        });
      }
      const voiceRoomKey = `voice:group:${groupChat.id}`;
      const voiceRoom = ioFor(app)?.sockets.adapter.rooms.get(voiceRoomKey);
      for (const socketId of Array.from(voiceRoom || [])) {
        const voiceSocket = ioFor(app)?.sockets.sockets.get(socketId);
        if (!voiceSocket) continue;
        endVoiceRoom(voiceSocket, "This group chat was deleted.");
      }
      await recordStaffAuditLog(app, {
        action: "group_deleted",
        actorId: actor.id,
        actorName: actor.username || actor.firstName || "Member",
        summary: `deleted group chat "${groupChat.name}"`,
        details: `Group ID: ${groupChat.id}\nMembers at deletion: ${groupChat.members.map((member) => member.username || member.id).join(", ")}`,
        targetId: groupChat.id,
        targetName: groupChat.name,
      });
      res.json({ success: true });
    } catch (error: any) {
      sendError(res, error, "Failed to delete group chat");
    }
  });

  app.get("/api/group-chats/:groupChatId/messages", isAuthenticated, async (req: any, res: Response) => {
    try {
      const actor = await activeUser(req, res);
      if (!actor) return;
      const groupChat = await storage.getGroupChat(req.params.groupChatId, actor.id);
      if (!groupChat) return res.status(404).json({ message: "Group chat not found" });
      res.json(await storage.getGroupChatMessages(groupChat.id, actor.id));
    } catch (error) {
      sendError(res, error, "Failed to fetch group chat messages", 500);
    }
  });

  app.post("/api/group-chats/:groupChatId/messages", isAuthenticated, async (req: any, res: Response) => {
    try {
      const actor = await activeUser(req, res);
      if (!actor) return;
      const { content } = insertGroupChatMessageSchema.parse(req.body);
      const groupChat = await storage.getGroupChat(req.params.groupChatId, actor.id);
      if (!groupChat) return res.status(404).json({ message: "Group chat not found" });
      const message = await storage.createGroupChatMessage(groupChat.id, actor.id, content);
      for (const member of groupChat.members) {
        const nickname = member.id === actor.id
          ? null
          : await storage.getFriendNickname(member.id, actor.id);
        ioFor(app)?.to(`user:${member.id}`).emit("group-chat:message", {
          groupChatId: groupChat.id,
          message: { ...message, sender: { ...message.sender, nickname } },
        });
        ioFor(app)?.to(`user:${member.id}`).emit("group-chat:updated", {
          groupChatId: groupChat.id,
        });
      }
      res.status(201).json(message);
    } catch (error: any) {
      sendError(res, error, "Failed to send group chat message");
    }
  });

  app.post("/api/dms", isAuthenticated, async (req: any, res: Response) => {
    try {
      const actor = await activeUser(req, res);
      if (!actor) return;
      const { recipientId } = createDmConversationSchema.parse(req.body);
      const recipient = await storage.getUser(recipientId);
      if (!recipient || (await storage.isUserBanned(recipientId))) {
        return res.status(404).json({ message: "Member not found" });
      }
      const conversation = await storage.createDmConversation(
        actor.id,
        recipient.id,
        actor.isOwner,
      );
      for (const participantId of [actor.id, recipient.id]) {
        ioFor(app)?.to(`user:${participantId}`).emit("dm:updated", {
          conversationId: conversation.id,
        });
      }
      res.status(201).json(conversation);
    } catch (error: any) {
      sendError(res, error, "Failed to start direct message");
    }
  });

  app.patch("/api/dms/:conversationId/request", isAuthenticated, async (req: any, res: Response) => {
    try {
      const actor = await activeUser(req, res);
      if (!actor) return;
      const { accepted } = respondToDmRequestSchema.parse(req.body);
      const conversation = await storage.getDmConversation(
        req.params.conversationId,
        actor.id,
        actor.isOwner,
      );
      if (!conversation) return res.status(404).json({ message: "Conversation not found" });
      if (conversation.requesterId === actor.id || conversation.status !== "pending") {
        return res.status(403).json({ message: "This message request cannot be changed" });
      }
      const updated = await storage.respondToDmRequest(
        conversation.id,
        actor.id,
        accepted,
      );
      if (!updated) {
        return res.status(409).json({ message: "This message request has already been handled" });
      }
      for (const participantId of [updated.participantOneId, updated.participantTwoId]) {
        ioFor(app)?.to(`user:${participantId}`).emit("dm:updated", {
          conversationId: updated.id,
        });
      }
      res.json(updated);
    } catch (error: any) {
      sendError(res, error, "Failed to respond to message request");
    }
  });

  app.delete("/api/dms/:conversationId/request", isAuthenticated, async (req: any, res: Response) => {
    try {
      const actor = await activeUser(req, res);
      if (!actor) return;
      const updated = await storage.cancelDmRequest(req.params.conversationId, actor.id);
      if (!updated) {
        return res.status(409).json({
          message: "Only the sender can cancel a pending request",
        });
      }
      for (const participantId of [updated.participantOneId, updated.participantTwoId]) {
        ioFor(app)?.to(`user:${participantId}`).emit("dm:updated", {
          conversationId: updated.id,
        });
      }
      res.json({ cancelled: true });
    } catch (error: any) {
      sendError(res, error, "Failed to cancel message request");
    }
  });

  app.get("/api/dms/:conversationId/messages", isAuthenticated, async (req: any, res: Response) => {
    try {
      const actor = await activeUser(req, res);
      if (!actor) return;
      const pagination = messagePaginationSchema.parse(req.query);
      const conversation = await storage.getDmConversation(
        req.params.conversationId,
        actor.id,
        actor.isOwner,
      );
      if (!conversation) return res.status(404).json({ message: "Conversation not found" });
      if (conversation.status !== "accepted") {
        return res.status(403).json({ message: "Accept the message request before reading messages" });
      }
      res.json(
        await storage.getDmMessages(conversation.id, pagination, actor.id, actor.isOwner),
      );
    } catch (error) {
      sendError(res, error, "Failed to fetch direct messages", 500);
    }
  });

  app.post("/api/dms/:conversationId/messages", isAuthenticated, async (req: any, res: Response) => {
    try {
      const actor = await activeUser(req, res);
      if (!actor) return;
      const parsed = insertDmMessageSchema.parse(req.body);
      const conversation = await storage.getDmConversation(
        req.params.conversationId,
        actor.id,
        actor.isOwner,
      );
      if (!conversation) return res.status(404).json({ message: "Conversation not found" });
      if (conversation.status !== "accepted") {
        return res.status(403).json({ message: "Accept the message request before sending messages" });
      }
      if (await storage.isUserBanned(conversation.peer.id)) {
        return res.status(403).json({ message: "This member cannot receive messages" });
      }
      if (
        parsed.replyToId &&
        !(await storage.getDmMessageInConversation(parsed.replyToId, conversation.id))
      ) {
        return res.status(400).json({ message: "The message you are replying to was not found" });
      }
      const message = await storage.createDmMessage(conversation.id, actor.id, parsed);
      const peer = await storage.getUser(conversation.peer.id);
      for (const participantId of [conversation.participantOneId, conversation.participantTwoId]) {
        const participantCanViewName = participantId === actor.id || Boolean(
          participantId === conversation.peer.id && peer?.isOwner,
        );
        let participantMessage = message;
        if (participantId !== actor.id) {
          const senderNickname = await storage.getFriendNickname(participantId, actor.id);
          participantMessage = {
            ...message,
            sender: { ...message.sender, nickname: senderNickname },
          };
          if (message.reply) {
            const replySender = await storage.getUser(message.reply.senderId);
            const replyNickname = await storage.getFriendNickname(
              participantId,
              message.reply.senderId,
            );
            participantMessage = {
              ...participantMessage,
              reply: {
                ...message.reply,
                senderName: replyNickname || replySender?.username || "Member",
              },
            };
          }
        }
        if (!participantCanViewName) {
          participantMessage = {
            ...participantMessage,
            sender: { ...participantMessage.sender, firstName: null },
          };
        }
        ioFor(app)?.to(`user:${participantId}`).emit("dm:message", {
          conversationId: conversation.id,
          message: participantMessage,
        });
        ioFor(app)?.to(`user:${participantId}`).emit("dm:updated", {
          conversationId: conversation.id,
        });
      }
      res.status(201).json(message);
    } catch (error: any) {
      sendError(res, error, "Failed to send direct message");
    }
  });

  app.post("/api/dms/:conversationId/messages/:messageId/reactions", isAuthenticated, async (req: any, res: Response) => {
    try {
      const actor = await activeUser(req, res);
      if (!actor) return;
      const parsed = toggleMessageReactionSchema.parse(req.body);
      const conversation = await storage.getDmConversation(
        req.params.conversationId,
        actor.id,
        actor.isOwner,
      );
      if (!conversation || conversation.status !== "accepted") {
        return res.status(404).json({ message: "Conversation not found" });
      }
      const result = await storage.toggleDmMessageReaction(
        conversation.id,
        req.params.messageId,
        actor.id,
        parsed.emoji,
      );
      const count = result.reactions.find((reaction) => reaction.emoji === parsed.emoji)?.count || 0;
      const payload = {
        conversationId: conversation.id,
        messageId: req.params.messageId,
        emoji: parsed.emoji,
        count,
        userId: actor.id,
        added: result.added,
        reactionDetails: result.reactions.map(({ emoji, count, users = [] }) => ({
          emoji,
          count,
          users,
        })),
      };
      for (const participantId of [conversation.participantOneId, conversation.participantTwoId]) {
        ioFor(app)?.to(`user:${participantId}`).emit("dm:reaction", payload);
      }
      res.json(result);
    } catch (error: any) {
      sendError(res, error, "Failed to update direct message reaction");
    }
  });

  app.post("/api/channels", isAuthenticated, async (req: any, res: Response) => {
    try {
      const actor = await adminUser(req, res);
      if (!actor) return;
      const parsed = createChannelSchema.parse(req.body);
      if (isStaffChannel(parsed.name) || isAuditLogChannel(parsed.name)) {
        return res.status(400).json({ message: "This staff channel name is reserved" });
      }
      const channel = await storage.createChannel(parsed.name, parsed.description, parsed.type);
      ioFor(app)?.to(SERVER_ROOM).emit("channel:created", channel);
      await recordStaffAuditLog(app, {
        action: "channel_created",
        actorId: actor.id,
        actorName: actor.username || actor.firstName || "Member",
        summary: `created ${channel.type === "voice" ? "voice channel" : `#${channel.name}`}`,
        details: `Type: ${channel.type}\nDescription: ${channel.description || "(none)"}`,
        targetId: channel.id,
        targetName: channel.name,
        channelId: channel.id,
        channelName: channel.name,
      });
      res.status(201).json(channel);
    } catch (error: any) {
      sendError(res, error, "Failed to create channel");
    }
  });

  app.patch("/api/channels/:channelId", isAuthenticated, async (req: any, res: Response) => {
    try {
      const actor = await adminUser(req, res);
      if (!actor) return;
      const parsed = updateChannelSchema.parse(req.body);
      const channel = await storage.getChannel(req.params.channelId);
      if (!channel || channel.serverId !== "main") {
        return res.status(404).json({ message: "Channel not found" });
      }
      if (
        isPrivateStaffChannel(channel.name) ||
        isStaffChannel(parsed.name) ||
        isAuditLogChannel(parsed.name)
      ) {
        return res.status(400).json({ message: "This staff channel cannot be renamed" });
      }
      if (
        channel.name.toLowerCase() === "general" &&
        parsed.name.toLowerCase() !== "general"
      ) {
        return res.status(400).json({ message: "The default general channel must keep its name" });
      }
      const updated = await storage.updateChannel(
        channel.id,
        parsed.name,
        parsed.description,
      );
      ioFor(app)?.to(SERVER_ROOM).emit("channel:updated", updated);
      await recordStaffAuditLog(app, {
        action: "channel_updated",
        actorId: actor.id,
        actorName: actor.username || actor.firstName || "Member",
        summary: `updated #${updated.name}`,
        details: [
          `Previous name: #${channel.name}`,
          `New name: #${updated.name}`,
          `Previous description: ${channel.description || "(none)"}`,
          `New description: ${updated.description || "(none)"}`,
        ].join("\n"),
        targetId: channel.id,
        targetName: updated.name,
        channelId: channel.id,
        channelName: updated.name,
      });
      res.json(updated);
    } catch (error: any) {
      sendError(res, error, "Failed to update channel");
    }
  });

  app.delete("/api/channels/:channelId", isAuthenticated, async (req: any, res: Response) => {
    try {
      const actor = await adminUser(req, res);
      if (!actor) return;
      const channel = await storage.getChannel(req.params.channelId);
      if (!channel || channel.serverId !== "main") {
        return res.status(404).json({ message: "Channel not found" });
      }
      if (isPrivateStaffChannel(channel.name)) {
        return res.status(400).json({ message: "This staff channel cannot be deleted" });
      }
      await storage.deleteChannel(channel.id);
      const voiceRoomKey = `voice:channel:${channel.id}`;
      const voiceRoom = ioFor(app)?.sockets.adapter.rooms.get(voiceRoomKey);
      for (const socketId of Array.from(voiceRoom || [])) {
        const voiceSocket = ioFor(app)?.sockets.sockets.get(socketId);
        if (voiceSocket) endVoiceRoom(voiceSocket, "This channel was deleted.");
      }
      ioFor(app)?.to(SERVER_ROOM).emit("channel:deleted", { channelId: channel.id });
      await recordStaffAuditLog(app, {
        action: "channel_deleted",
        actorId: actor.id,
        actorName: actor.username || actor.firstName || "Member",
        summary: `deleted #${channel.name}`,
        details: `Description: ${channel.description || "(none)"}\nThe channel and its messages were deleted.`,
        targetId: channel.id,
        targetName: channel.name,
        channelId: channel.id,
        channelName: channel.name,
      });
      res.json({ success: true });
    } catch (error: any) {
      sendError(res, error, "Failed to delete channel");
    }
  });

  app.patch(
    "/api/server/members/:userId/admin",
    isAuthenticated,
    async (req: any, res: Response) => {
      try {
        const actor = await adminUser(req, res);
        if (!actor) return;
        if (!actor.isOwner) {
          return res.status(403).json({
            message: "Only owners can manage admin access",
          });
        }
        const target = await storage.getUser(req.params.userId);
        if (!target) return res.status(404).json({ message: "Member not found" });
        if (target.isOwner) {
          return res.status(400).json({ message: "The owner cannot be changed" });
        }
        const parsed = updateAdminSchema.parse(req.body);
        const user = await storage.updateAdmin(target.id, parsed.isAdmin);
        const targetSocketId = connectedUsers.get(target.id);
        const targetSocket = targetSocketId
          ? ioFor(app)?.sockets.sockets.get(targetSocketId)
          : undefined;
        if (parsed.isAdmin) targetSocket?.join(STAFF_ROOM);
        else targetSocket?.leave(STAFF_ROOM);
        if (!parsed.isAdmin && targetSocket) {
          const voiceRoom = targetSocket.data.voiceRoom as
            | { roomType: "channel" | "group" | "dm"; roomId: string }
            | undefined;
          const voiceChannel = voiceRoom?.roomType === "channel"
            ? await storage.getChannel(voiceRoom.roomId)
            : undefined;
          if (voiceChannel && isPrivateStaffChannel(voiceChannel.name)) {
            endVoiceRoom(targetSocket, "Admin access is required for this voice room.");
          }
        }
        ioFor(app)?.to(SERVER_ROOM).emit("member:updated", publicUser(user));
        await recordStaffAuditLog(app, {
          action: "admin_permission_changed",
          actorId: actor.id,
          actorName: actor.username || actor.firstName || "Member",
          summary: `${parsed.isAdmin ? "granted" : "removed"} admin access for ${target.username || target.firstName}`,
          details: `Target member ID: ${target.id}\nPrevious admin access: ${target.isAdmin}\nNew admin access: ${parsed.isAdmin}`,
          targetId: target.id,
          targetName: target.username || target.firstName || "Member",
        });
        res.json(publicUser(user, actor));
      } catch (error: any) {
        sendError(res, error, "Failed to update admin permission");
      }
    },
  );

  app.patch(
    "/api/server/members/:userId/owner",
    isAuthenticated,
    async (req: any, res: Response) => {
      try {
        const actor = await adminUser(req, res);
        if (!actor) return;
        if (!actor.isOwner || actor.username?.toLowerCase() !== "codecoems") {
          return res.status(403).json({
            message: "Only CodeCoems can assign owner access",
          });
        }
        const target = await storage.getUser(req.params.userId);
        if (!target) return res.status(404).json({ message: "Member not found" });
        if (target.username?.toLowerCase() === "codecoems") {
          return res.status(400).json({ message: "CodeCoems must remain an owner" });
        }
        const parsed = updateOwnerSchema.parse(req.body);
        const updatedUser = await storage.updateOwner(target.id, parsed.isOwner);
        const targetSocketId = connectedUsers.get(target.id);
        const targetSocket = targetSocketId
          ? ioFor(app)?.sockets.sockets.get(targetSocketId)
          : undefined;
        if (updatedUser.isAdmin) targetSocket?.join(STAFF_ROOM);
        else targetSocket?.leave(STAFF_ROOM);
        if (!updatedUser.isAdmin && targetSocket) {
          const voiceRoom = targetSocket.data.voiceRoom as
            | { roomType: "channel" | "group" | "dm"; roomId: string }
            | undefined;
          const voiceChannel = voiceRoom?.roomType === "channel"
            ? await storage.getChannel(voiceRoom.roomId)
            : undefined;
          if (voiceChannel && isPrivateStaffChannel(voiceChannel.name)) {
            endVoiceRoom(targetSocket, "Admin access is required for this voice room.");
          }
        }
        if (updatedUser.isOwner) targetSocket?.join(OWNER_ROOM);
        else targetSocket?.leave(OWNER_ROOM);
        ioFor(app)?.to(SERVER_ROOM).emit("member:updated", publicUser(updatedUser));
        await recordStaffAuditLog(app, {
          action: "owner_permission_changed",
          actorId: actor.id,
          actorName: actor.username || actor.firstName || "Member",
          summary: `${parsed.isOwner ? "granted" : "removed"} owner access for ${target.username || target.firstName}`,
          details: `Target member ID: ${target.id}\nPrevious owner access: ${target.isOwner}\nNew owner access: ${parsed.isOwner}`,
          targetId: target.id,
          targetName: target.username || target.firstName || "Member",
        });
        res.json(publicUser(updatedUser, actor));
      } catch (error: any) {
        sendError(res, error, "Failed to update owner permission");
      }
    },
  );

  app.patch(
    "/api/server/members/:userId/name",
    isAuthenticated,
    async (req: any, res: Response) => {
      try {
        const actor = await adminUser(req, res);
        if (!actor) return;
        const target = await storage.getUser(req.params.userId);
        if (!target) return res.status(404).json({ message: "Member not found" });
        if (target.isOwner && !actor.isOwner) {
          return res.status(403).json({ message: "Only the owner can rename the owner" });
        }
        const parsed = updateUsernameSchema.parse(req.body);
        const existing = await storage.getUserByUsername(parsed.username);
        if (existing && existing.id !== target.id) {
          return res.status(400).json({ message: "Username already taken" });
        }
        const user = await storage.updateUsername(target.id, parsed.username);
        ioFor(app)?.to(SERVER_ROOM).emit("member:updated", publicUser(user));
        await recordStaffAuditLog(app, {
          action: "member_renamed",
          actorId: actor.id,
          actorName: actor.username || actor.firstName || "Member",
          summary: `renamed ${target.username || target.firstName} to ${user.username}`,
          details: `Target member ID: ${target.id}`,
          targetId: target.id,
          targetName: user.username || user.firstName || "Member",
        });
        res.json(publicUser(user, actor));
      } catch (error: any) {
        sendError(res, error, "Failed to change member name");
      }
    },
  );

  app.put(
    "/api/server/members/:userId/password",
    isAuthenticated,
    async (req: any, res: Response) => {
      try {
        const actor = await activeUser(req, res, false);
        if (!actor) return;
        if (!actor.isOwner) {
          return res.status(403).json({ message: "Only the owner can reset member passwords" });
        }
        const target = await storage.getUser(req.params.userId);
        if (!target) return res.status(404).json({ message: "Member not found" });
        if (target.isOwner) {
          return res.status(400).json({ message: "Owner passwords cannot be reset here" });
        }

        const { password } = resetMemberPasswordSchema.parse(req.body);
        const passwordHash = await hashPassword(password);
        const updated = await storage.resetMemberPassword(target.id, passwordHash);
        if (!updated) return res.status(404).json({ message: "Member not found" });

        ioFor(app)?.sockets.sockets.forEach((socket) => {
          if (socket.data.userId === target.id) socket.disconnect(true);
        });
        await recordStaffAuditLog(app, {
          action: "member_password_reset",
          actorId: actor.id,
          actorName: actor.username || actor.firstName || "Owner",
          summary: `reset the password for ${target.username || target.firstName || "a member"}`,
          details: `Target member ID: ${target.id}\nAll active sessions were invalidated.`,
          targetId: target.id,
          targetName: target.username || target.firstName || "Member",
        });
        res.json({ success: true });
      } catch (error: any) {
        sendError(res, error, "Failed to reset member password");
      }
    },
  );

  app.post(
    "/api/server/members/:userId/ban",
    isAuthenticated,
    async (req: any, res: Response) => {
      try {
        const actor = await adminUser(req, res);
        if (!actor) return;
        const target = await storage.getUser(req.params.userId);
        if (!target) return res.status(404).json({ message: "Member not found" });
        if (target.id === actor.id || target.isOwner) {
          return res.status(400).json({ message: "You cannot ban this member" });
        }
        const parsed = banUserSchema.parse(req.body || {});
        await storage.banUser(target.id, actor.id, parsed.reason);
        const targetSocket = connectedUsers.get(target.id);
        if (targetSocket) {
          ioFor(app)?.to(targetSocket).emit("server:banned");
        }
        ioFor(app)?.to(SERVER_ROOM).emit("member:updated", publicUser({
          ...target,
          isBanned: true,
          banReason: parsed.reason || null,
        }));
        await recordStaffAuditLog(app, {
          action: "member_banned",
          actorId: actor.id,
          actorName: actor.username || actor.firstName || "Member",
          summary: `banned ${target.username || target.firstName}`,
          details: `Target member ID: ${target.id}\nReason: ${parsed.reason?.trim() || "(none provided)"}`,
          targetId: target.id,
          targetName: target.username || target.firstName || "Member",
        });
        res.json({ success: true });
      } catch (error: any) {
        sendError(res, error, "Failed to ban member");
      }
    },
  );

  app.delete(
    "/api/server/members/:userId/ban",
    isAuthenticated,
    async (req: any, res: Response) => {
      try {
        const actor = await adminUser(req, res);
        if (!actor) return;
        const target = await storage.getUser(req.params.userId);
        if (!target) return res.status(404).json({ message: "Member not found" });
        await storage.unbanUser(req.params.userId);
        ioFor(app)?.to(SERVER_ROOM).emit("member:updated", {
          userId: req.params.userId,
          isBanned: false,
        });
        await recordStaffAuditLog(app, {
          action: "member_unbanned",
          actorId: actor.id,
          actorName: actor.username || actor.firstName || "Member",
          summary: `unbanned ${target.username || target.firstName}`,
          details: `Target member ID: ${target.id}`,
          targetId: target.id,
          targetName: target.username || target.firstName || "Member",
        });
        res.json({ success: true });
      } catch (error: any) {
        sendError(res, error, "Failed to unban member");
      }
    },
  );

  app.get(
    "/api/channels/:channelId/audit-logs",
    isAuthenticated,
    async (req: any, res: Response) => {
      try {
        const actor = await adminUser(req, res);
        if (!actor) return;
        const channel = await storage.getChannel(req.params.channelId);
        if (
          !channel ||
          channel.serverId !== "main" ||
          (!isStaffChannel(channel.name) && !isAuditLogChannel(channel.name))
        ) {
          return res.status(404).json({ message: "Channel not found" });
        }
        const auditLogs = await getStaffAuditLogs();
        const logsWithDeletedContent = await Promise.all(auditLogs.map(async (entry) => {
          if (entry.action !== "message_deleted" || entry.deletedContent || !entry.messageId) {
            return entry;
          }
          const message = await storage.getMessageForAudit(entry.messageId);
          if (!message) return entry;
          const sender = await storage.getUser(message.senderId);
          return {
            ...entry,
            deletedSenderName:
              entry.deletedSenderName || sender?.username || sender?.firstName || undefined,
            deletedContent: getMessageContentForAudit(message),
          };
        }));
        res.json(logsWithDeletedContent);
      } catch (error) {
        sendError(res, error, "Failed to fetch staff audit logs", 500);
      }
    },
  );

  app.get(
    "/api/channels/:channelId/messages",
    isAuthenticated,
    async (req: any, res: Response) => {
      try {
        const actor = await activeUser(req, res);
        if (!actor) return;
        const pagination = messagePaginationSchema.parse(req.query);
        const channel = await storage.getChannel(req.params.channelId);
        if (
          !channel ||
          channel.serverId !== "main" ||
          channel.type !== "text" ||
          (isPrivateStaffChannel(channel.name) && !actor.isAdmin)
        ) {
          return res.status(404).json({ message: "Text channel not found" });
        }
        res.json(
          await storage.getChannelMessages(
            channel.id,
            pagination,
            actor.id,
            actor.isAdmin,
          ),
        );
      } catch (error) {
        sendError(res, error, "Failed to fetch messages", 500);
      }
    },
  );

  app.post(
    "/api/channels/:channelId/polls",
    isAuthenticated,
    async (req: any, res: Response) => {
      try {
        const actor = await adminUser(req, res);
        if (!actor) return;
        const channel = await storage.getChannel(req.params.channelId);
        if (
          !channel ||
          channel.serverId !== "main" ||
          channel.name.trim().toLowerCase() !== "polls"
        ) {
          return res.status(404).json({ message: "Polls can only be created in the polls channel" });
        }
        const parsed = createPollSchema.parse(req.body);
        const message = await storage.createPoll(channel.id, actor.id, {
          question: parsed.question,
          options: parsed.options,
          allowMultiple: parsed.allowMultiple,
        }, actor.isAdmin);
        ioFor(app)?.to(SERVER_ROOM).emit("message:receive", message);
        await recordStaffAuditLog(app, {
          action: "poll_created",
          actorId: actor.id,
          actorName: actor.username || actor.firstName || "Member",
          summary: `created a poll in #${channel.name}`,
          details: [
            `Question: ${message.pollData?.question || parsed.question}`,
            `Options: ${(message.pollData?.options || parsed.options).join(", ")}`,
            `Multiple selections allowed: ${message.pollData?.allowMultiple ?? parsed.allowMultiple}`,
          ].join("\n"),
          targetId: message.id,
          targetName: message.pollData?.question || parsed.question,
          channelId: channel.id,
          channelName: channel.name,
          messageId: message.id,
        });
        res.status(201).json(message);
      } catch (error) {
        sendError(res, error, "Failed to create poll");
      }
    },
  );

  app.post(
    "/api/polls/:messageId/votes",
    isAuthenticated,
    async (req: any, res: Response) => {
      try {
        const actor = await activeUser(req, res);
        if (!actor) return;
        const messageId = req.params.messageId;
        const channel = await storage.getChannelForMessage(messageId);
        if (
          !channel ||
          channel.serverId !== "main" ||
          channel.name.trim().toLowerCase() !== "polls"
        ) {
          return res.status(404).json({ message: "Poll not found" });
        }
        const parsed = voteOnPollSchema.parse(req.body);
        const message = await storage.voteOnPoll(
          messageId,
          actor.id,
          parsed.optionIndexes,
          actor.isAdmin,
        );
        ioFor(app)?.to(SERVER_ROOM).emit("poll:updated", {
          channelId: message.channelId,
          messageId: message.id,
          counts: message.pollResults?.counts || [],
          totalVoters: message.pollResults?.totalVoters || 0,
        });
        res.json(message);
      } catch (error) {
        sendError(res, error, "Failed to vote on poll");
      }
    },
  );

  app.post(
    "/api/messages/:messageId/reactions",
    isAuthenticated,
    async (req: any, res: Response) => {
      try {
        const actor = await activeUser(req, res);
        if (!actor) return;
        const parsed = toggleMessageReactionSchema.parse(req.body);
        const channel = await storage.getChannelForMessage(req.params.messageId);
        if (
          !channel ||
          channel.serverId !== "main" ||
          (isPrivateStaffChannel(channel.name) && !actor.isAdmin)
        ) {
          return res.status(404).json({ message: "Message not found" });
        }
        const sourceMessage = await storage.getMessageForAudit(req.params.messageId);
        const messageSender = sourceMessage
          ? await storage.getUser(sourceMessage.senderId)
          : undefined;
        const result = await storage.toggleMessageReaction(
          req.params.messageId,
          actor.id,
          parsed.emoji,
        );
        await recordStaffAuditLog(app, {
          action: result.added ? "reaction_added" : "reaction_removed",
          actorId: actor.id,
          actorName: actor.username || actor.firstName || "Member",
          summary: `${result.added ? "added" : "removed"} ${parsed.emoji} ${
            result.added ? "reaction to" : "reaction from"
          } a message in #${channel.name}`,
          details: getMessageContentForAudit(sourceMessage),
          targetId: req.params.messageId,
          targetName: messageSender?.username || messageSender?.firstName || undefined,
          channelId: channel.id,
          channelName: channel.name,
          messageId: req.params.messageId,
          messageSenderName: messageSender?.username || messageSender?.firstName || undefined,
          emoji: parsed.emoji,
        });
        const count = result.reactions.find((reaction) => reaction.emoji === parsed.emoji)?.count || 0;
        ioFor(app)?.to(isStaffChannel(channel.name) ? STAFF_ROOM : SERVER_ROOM).emit("message:reaction", {
          channelId: channel.id,
          messageId: req.params.messageId,
          emoji: parsed.emoji,
          count,
          userId: actor.id,
          added: result.added,
          reactionDetails: result.reactions.map(({ emoji, count, users = [] }) => ({
            emoji,
            count,
            users,
          })),
        });
        res.json(result);
      } catch (error: any) {
        sendError(res, error, "Failed to update message reaction");
      }
    },
  );

  app.delete(
    "/api/messages/:messageId",
    isAuthenticated,
    async (req: any, res: Response) => {
      try {
        const actor = await adminUser(req, res);
        if (!actor) return;
        const channel = await storage.getChannelForMessage(req.params.messageId);
        if (!channel) return res.status(404).json({ message: "Message not found" });
        const deletedMessage = await storage.getMessageForAudit(req.params.messageId);
        const deletedSender = deletedMessage
          ? await storage.getUser(deletedMessage.senderId)
          : undefined;
        await storage.deleteMessage(req.params.messageId, actor.id);
        await recordStaffAuditLog(app, {
          action: "message_deleted",
          actorId: actor.id,
          actorName: actor.username || actor.firstName || "Member",
          summary: `deleted a message${deletedSender ? ` from ${deletedSender.username || deletedSender.firstName}` : ""} in #${channel.name}`,
          targetId: req.params.messageId,
          targetName: deletedSender?.username || deletedSender?.firstName || undefined,
          channelId: channel.id,
          channelName: channel.name,
          messageId: req.params.messageId,
          deletedSenderName: deletedSender?.username || deletedSender?.firstName || undefined,
          deletedContent: getMessageContentForAudit(deletedMessage),
        });
        ioFor(app)?.to(isStaffChannel(channel.name) ? STAFF_ROOM : SERVER_ROOM).emit("message:deleted", {
          messageId: req.params.messageId,
        });
        res.json({ success: true });
      } catch (error) {
        sendError(res, error, "Failed to delete message", 500);
      }
    },
  );

  const httpServer = createServer(app);
  httpServer.on("upgrade", (req, socket, head) => {
    const requestUrl = new URL(req.url || "/", "http://localhost");
    const wispPathMatch = /^\/wisp\/([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)\/$/.exec(
      requestUrl.pathname,
    );
    if (!wispPathMatch) return;

    void (async () => {
      const origin = req.headers.origin;
      const requestHost = req.headers.host;
      const userId = verifyBrowserWispToken(wispPathMatch[1]);
      let sameOrigin = false;
      try {
        sameOrigin = Boolean(
          origin &&
          requestHost &&
          new URL(origin).host.toLowerCase() === requestHost.toLowerCase(),
        );
      } catch {
        sameOrigin = false;
      }

      if (!sameOrigin || !userId) {
        socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n");
        return;
      }

      const user = await storage.getUser(userId);
      if (!user || await storage.isUserBanned(userId)) {
        socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n");
        return;
      }
      const activeConnections = browserWispConnectionsByUserId.get(userId) || 0;
      if (activeConnections >= MAX_BROWSER_WISP_CONNECTIONS_PER_USER) {
        socket.end("HTTP/1.1 429 Too Many Requests\r\nConnection: close\r\nContent-Length: 0\r\n\r\n");
        return;
      }
      browserWispConnectionsByUserId.set(userId, activeConnections + 1);
      socket.once("close", () => {
        const remainingConnections = (browserWispConnectionsByUserId.get(userId) || 1) - 1;
        if (remainingConnections > 0) {
          browserWispConnectionsByUserId.set(userId, remainingConnections);
        } else {
          browserWispConnectionsByUserId.delete(userId);
        }
      });
      wisp.routeRequest(req, socket, head);
    })().catch((error: unknown) => {
      console.error("Wisp connection authorization failed", error);
      if (!socket.destroyed) {
        socket.end("HTTP/1.1 500 Internal Server Error\r\nConnection: close\r\nContent-Length: 0\r\n\r\n");
      }
    });
  });
  const io = new SocketServer(httpServer, {
    cors: { origin: "*", methods: ["GET", "POST", "PATCH", "DELETE"] },
  });
  const sessionMiddleware = app.get("sessionMiddleware");
  if (sessionMiddleware) {
    io.engine.use(sessionMiddleware);
    io.engine.use(passport.initialize());
    io.engine.use(passport.session());
  }
  app.set("chatIo", io);

  const leaveVoiceRoom = (socket: Socket) => {
    const voiceRoom = socket.data.voiceRoom as
      | { roomKey: string; roomType: "channel" | "group" | "dm"; roomId: string }
      | undefined;
    if (!voiceRoom) return;
    socket.to(voiceRoom.roomKey).emit("voice:peer-left", {
      roomType: voiceRoom.roomType,
      roomId: voiceRoom.roomId,
      socketId: socket.id,
    });
    socket.leave(voiceRoom.roomKey);
    delete socket.data.voiceRoom;
  };
  const endVoiceRoom = (socket: Socket, message: string) => {
    const voiceRoom = socket.data.voiceRoom as
      | { roomType: "channel" | "group" | "dm"; roomId: string }
      | undefined;
    socket.emit("voice:error", { message, ...voiceRoom });
    leaveVoiceRoom(socket);
  };

  io.on("connection", (socket) => {
    socket.on("connection:ping", (acknowledge?: (response: { ok: true }) => void) => {
      acknowledge?.({ ok: true });
    });

    socket.on("user:connect", async (requestedUserId: string) => {
      const sessionUserId = (socket.request as any).user?.claims?.sub;
      if (!sessionUserId || sessionUserId !== requestedUserId) {
        socket.disconnect(true);
        return;
      }
      const userId = sessionUserId;
      const user = await storage.getUser(userId);
      if (!user || (await storage.isUserBanned(userId))) {
        socket.emit("server:banned");
        return;
      }
      connectedUsers.set(userId, socket.id);
      socket.data.userId = userId;
      socket.join(SERVER_ROOM);
      socket.join(`user:${userId}`);
      if (user.isAdmin) socket.join(STAFF_ROOM);
      if (user.isOwner) socket.join(OWNER_ROOM);
      await storage.updateUserStatus(userId, "online");
      io.to(SERVER_ROOM).emit("member:status", { userId, status: "online" });
      socket.emit("connected", { userId });
    });

    socket.on("voice:join", async (data: unknown) => {
      try {
        const userId = socket.data.userId;
        const requestRoom = data && typeof data === "object"
          ? {
              roomType: "roomType" in data ? data.roomType : undefined,
              roomId: "roomId" in data ? data.roomId : undefined,
            }
          : {};
        const emitJoinError = (message: string) => socket.emit("voice:error", {
          message,
          ...requestRoom,
        });
        if (!userId || (await storage.isUserBanned(userId))) {
          emitJoinError("Sign in again before joining voice.");
          return;
        }
        if (
          !data ||
          typeof data !== "object" ||
          !("roomType" in data) ||
          !("roomId" in data) ||
          (data.roomType !== "channel" && data.roomType !== "group" && data.roomType !== "dm") ||
          typeof data.roomId !== "string" ||
          !data.roomId ||
          data.roomId.length > 128
        ) {
          emitJoinError("That voice room is not valid.");
          return;
        }
        const { roomType, roomId } = data;
        const user = await storage.getUser(userId);
        if (!user) {
          emitJoinError("Your account could not be verified.");
          return;
        }
        if (roomType === "group") {
          const groupChat = await storage.getGroupChat(roomId, userId);
          if (!groupChat) {
            emitJoinError("You are not a member of this group chat.");
            return;
          }
        } else if (roomType === "dm") {
          const conversation = await storage.getDmConversation(roomId, userId, user.isOwner);
          if (
            !conversation ||
            conversation.status !== "accepted" ||
            conversation.peer.id === userId
          ) {
            emitJoinError("You do not have access to this voice call.");
            return;
          }
        } else {
          const channel = await storage.getChannel(roomId);
          if (
            !channel ||
            channel.serverId !== "main" ||
            channel.type !== "voice" ||
            (isPrivateStaffChannel(channel.name) && !user.isAdmin)
          ) {
            emitJoinError("You do not have access to this voice room.");
            return;
          }
        }

        leaveVoiceRoom(socket);
        const roomKey = `voice:${roomType}:${roomId}`;
        const existingSocketIds = Array.from(io.sockets.adapter.rooms.get(roomKey) || []);
        if (existingSocketIds.length >= MAX_VOICE_ROOM_SIZE) {
          emitJoinError(`This voice room is full (maximum ${MAX_VOICE_ROOM_SIZE} people).`);
          return;
        }
        const displayName = user.displayName || user.username || user.firstName || "Member";
        const peer = { socketId: socket.id, userId, displayName };
        const peers = existingSocketIds.flatMap((socketId) => {
          const peerSocket = io.sockets.sockets.get(socketId);
          const peerInfo = peerSocket?.data.voiceUser as typeof peer | undefined;
          return peerInfo ? [peerInfo] : [];
        });
        socket.data.voiceUser = peer;
        socket.data.voiceRoom = { roomKey, roomType, roomId };
        socket.join(roomKey);
        socket.emit("voice:joined", { roomType, roomId, peers });
        socket.to(roomKey).emit("voice:peer-joined", { roomType, roomId, peer });
      } catch (error) {
        console.error("Could not join voice room", error);
        socket.emit("voice:error", {
          message: "Could not join voice. Please try again.",
        });
      }
    });

    socket.on("voice:leave", () => leaveVoiceRoom(socket));

    socket.on("voice:signal", (data: unknown) => {
      const currentRoom = socket.data.voiceRoom as
      | { roomKey: string; roomType: "channel" | "group" | "dm"; roomId: string }
        | undefined;
      if (!currentRoom || !data || typeof data !== "object") return;
      const signal = data as {
        roomType?: unknown;
        roomId?: unknown;
        toSocketId?: unknown;
        description?: unknown;
        candidate?: unknown;
      };
      if (
        signal.roomType !== currentRoom.roomType ||
        signal.roomId !== currentRoom.roomId ||
        typeof signal.toSocketId !== "string" ||
        signal.toSocketId === socket.id
      ) {
        return;
      }
      const target = io.sockets.sockets.get(signal.toSocketId);
      if (!target || !target.rooms.has(currentRoom.roomKey)) return;
      if (signal.description && typeof signal.description === "object") {
        const description = signal.description as { type?: unknown; sdp?: unknown };
        if (
          (description.type !== "offer" && description.type !== "answer") ||
          typeof description.sdp !== "string" ||
          description.sdp.length > 100_000
        ) {
          return;
        }
        target.emit("voice:signal", {
          roomType: currentRoom.roomType,
          roomId: currentRoom.roomId,
          fromSocketId: socket.id,
          from: socket.data.voiceUser,
          description,
        });
        return;
      }
      if (signal.candidate && typeof signal.candidate === "object") {
        const candidate = signal.candidate as { candidate?: unknown };
        if (typeof candidate.candidate !== "string" || candidate.candidate.length > 4096) return;
        target.emit("voice:signal", {
          roomType: currentRoom.roomType,
          roomId: currentRoom.roomId,
          fromSocketId: socket.id,
          from: socket.data.voiceUser,
          candidate: signal.candidate,
        });
      }
    });

    socket.on("message:send", async (data: unknown) => {
      try {
        const userId = socket.data.userId;
        if (!userId || (await storage.isUserBanned(userId))) return;
        const parsed = insertServerMessageSchema.parse(data);
        const channel = await storage.getChannel(parsed.channelId);
        if (!channel || channel.serverId !== "main") return;
        if (channel.type !== "text") {
          socket.emit("message:error", { error: "Voice channels do not support text messages" });
          return;
        }
        const sender = await storage.getUser(userId);
        if (isAuditLogChannel(channel.name)) {
          socket.emit("message:error", { error: "The audit log channel is read-only" });
          return;
        }
        const adminOnlyChannel = ["announcements", "polls", "staff", "audit-log"].includes(
          channel.name.trim().toLowerCase(),
        );
        if (channel.name.trim().toLowerCase() === "rules") {
          socket.emit("message:error", { error: "The rules channel is read-only" });
          return;
        }
        if (!sender || (adminOnlyChannel && !sender.isAdmin)) {
          socket.emit("message:error", {
            error: adminOnlyChannel
              ? "Only admins can send messages in this channel"
              : "You do not have permission to send messages",
          });
          return;
        }
        const mentionsEveryone = parsed.mentionUserIds.includes("@everyone");
        if (mentionsEveryone && !sender.isAdmin) {
          socket.emit("message:error", {
            error: "Only admins can use @everyone",
          });
          return;
        }
        const members = await storage.getMembers();
        const validMentionUserIds = mentionsEveryone
          ? members
              .filter((member) => member.id !== userId && !member.isBanned)
              .map((member) => member.id)
          : Array.from(new Set(parsed.mentionUserIds)).filter(
              (mentionedUserId) =>
                mentionedUserId !== userId &&
                members.some((member) => member.id === mentionedUserId && !member.isBanned),
            );
        const message = await storage.createMessage({
          ...parsed,
          mentionUserIds: validMentionUserIds,
          senderId: userId,
        });
        if (adminOnlyChannel || mentionsEveryone) {
          await recordStaffAuditLog(app, {
            action: "admin_message_posted",
            actorId: sender.id,
            actorName: sender.username || sender.firstName || "Member",
            summary: `posted a message${mentionsEveryone ? " mentioning @everyone" : ""} in #${channel.name}`,
            details: [
              getMessageContentForAudit(message),
              validMentionUserIds.length
                ? `Mentioned members: ${validMentionUserIds.map((id) =>
                    members.find((member) => member.id === id)?.username || id
                  ).join(", ")}`
                : "",
            ].filter(Boolean).join("\n\n"),
            targetId: message.id,
            targetName: channel.name,
            channelId: channel.id,
            channelName: channel.name,
            messageId: message.id,
          });
        }
        io.to(isPrivateStaffChannel(channel.name) ? STAFF_ROOM : SERVER_ROOM).emit("message:receive", message);
      } catch (error) {
        console.error("Error sending message:", error);
        socket.emit("message:error", { error: "Failed to send message" });
      }
    });

    socket.on("typing:start", async ({ channelId }: { channelId: string }) => {
      const userId = socket.data.userId;
      if (!userId) return;
      const channel = await storage.getChannel(channelId);
      if (!channel || channel.type !== "text" || (isPrivateStaffChannel(channel.name) && !socket.rooms.has(STAFF_ROOM))) return;
      if (isAuditLogChannel(channel.name)) return;
      const room = isPrivateStaffChannel(channel.name) ? STAFF_ROOM : SERVER_ROOM;
      socket.to(room).emit("member:typing", { userId, channelId, typing: true });
    });

    socket.on("typing:stop", async ({ channelId }: { channelId: string }) => {
      const userId = socket.data.userId;
      if (!userId) return;
      const channel = await storage.getChannel(channelId);
      if (!channel || channel.type !== "text" || (isPrivateStaffChannel(channel.name) && !socket.rooms.has(STAFF_ROOM))) return;
      if (isAuditLogChannel(channel.name)) return;
      const room = isPrivateStaffChannel(channel.name) ? STAFF_ROOM : SERVER_ROOM;
      socket.to(room).emit("member:typing", { userId, channelId, typing: false });
    });

    socket.on("disconnect", async () => {
      leaveVoiceRoom(socket);
      const userId = socket.data.userId;
      if (!userId || connectedUsers.get(userId) !== socket.id) return;
      connectedUsers.delete(userId);
      await storage.updateUserStatus(userId, "offline");
      io.to(SERVER_ROOM).emit("member:status", { userId, status: "offline" });
    });
  });

  return httpServer;
}

function ioFor(app: Express): SocketServer | undefined {
  return app.get("chatIo") as SocketServer | undefined;
}

async function recordStaffAuditLog(
  app: Express,
  event: Parameters<typeof appendStaffAuditLog>[0],
) {
  const record = await appendStaffAuditLog(event);
  ioFor(app)?.to(STAFF_ROOM).emit("staff:audit-log", record);
  return record;
}