import passport from "passport";
import session from "express-session";
import type { Express, RequestHandler } from "express";
import connectPg from "connect-pg-simple";
import {
  createHmac,
  randomBytes,
  scrypt as scryptCallback,
  timingSafeEqual,
} from "crypto";
import { promisify } from "util";
import type { User } from "@shared/schema";
import { Strategy as GoogleStrategy } from "passport-google-oauth20";

const scrypt = promisify(scryptCallback);
const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;
const WISP_TOKEN_TTL_SECONDS = 120;

function signBrowserWispPayload(payload: string) {
  const secret = process.env.SESSION_SECRET;
  if (!secret) throw new Error("SESSION_SECRET is required to sign browser tokens");
  return createHmac("sha256", secret).update(payload).digest();
}

export function createBrowserWispToken(userId: string) {
  const payload = Buffer.from(JSON.stringify({
    userId,
    expiresAt: Math.floor(Date.now() / 1000) + WISP_TOKEN_TTL_SECONDS,
  })).toString("base64url");
  return `${payload}.${signBrowserWispPayload(payload).toString("base64url")}`;
}

export function verifyBrowserWispToken(token: string): string | undefined {
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra) return undefined;

  const expected = signBrowserWispPayload(payload);
  const supplied = Buffer.from(signature, "base64url");
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
    return undefined;
  }

  try {
    const parsed: unknown = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      !("userId" in parsed) ||
      typeof parsed.userId !== "string" ||
      !parsed.userId ||
      !("expiresAt" in parsed) ||
      typeof parsed.expiresAt !== "number"
    ) {
      return undefined;
    }
    const now = Math.floor(Date.now() / 1000);
    if (parsed.expiresAt <= now || parsed.expiresAt > now + WISP_TOKEN_TTL_SECONDS) {
      return undefined;
    }
    return parsed.userId;
  } catch {
    return undefined;
  }
}

export function isGoogleAuthConfigured() {
  return Boolean(
    process.env.GOOGLE_CLIENT_ID?.trim() &&
    process.env.GOOGLE_CLIENT_SECRET?.trim(),
  );
}

export function getSession() {
  const sessionTtl = 7 * 24 * 60 * 60 * 1000; // 1 week
  const pgStore = connectPg(session);
  const sessionStore = new pgStore({
    conString: process.env.DATABASE_URL,
    createTableIfMissing: false,
    ttl: sessionTtl,
    tableName: "sessions",
  });
  return session({
    secret: process.env.SESSION_SECRET!,
    store: sessionStore,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      secure: true,
      maxAge: sessionTtl,
    },
  });
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString("hex");
  const derivedKey = (await scrypt(password, salt, 64)) as Buffer;
  return `${salt}:${derivedKey.toString("hex")}`;
}

export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  const [salt, key] = storedHash.split(":");
  if (!salt || !key) return false;
  const derivedKey = (await scrypt(password, salt, 64)) as Buffer;
  const storedKey = Buffer.from(key, "hex");
  return storedKey.length === derivedKey.length && timingSafeEqual(storedKey, derivedKey);
}

export function createLocalSessionUser(user: User) {
  return {
    localAuth: true,
    claims: { sub: user.id, username: user.username },
    expires_at: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS,
  };
}

export async function setupAuth(app: Express) {
  app.set("trust proxy", 1);
  const sessionMiddleware = getSession();
  app.set("sessionMiddleware", sessionMiddleware);
  app.use(sessionMiddleware);
  app.use(passport.initialize());
  app.use(passport.session());

  passport.serializeUser((user: Express.User, cb) => cb(null, user));
  passport.deserializeUser((user: Express.User, cb) => cb(null, user));

  if (isGoogleAuthConfigured()) {
    passport.use(
      new GoogleStrategy(
        {
          clientID: process.env.GOOGLE_CLIENT_ID!.trim(),
          clientSecret: process.env.GOOGLE_CLIENT_SECRET!.trim(),
          callbackURL:
            process.env.GOOGLE_CALLBACK_URL?.trim() ||
            "https://ahs-chat.onrender.com/api/auth/google/callback",
          state: true,
        },
        (_accessToken, _refreshToken, profile, done) => done(null, profile),
      ),
    );
  }

  app.get("/api/logout", (req, res, next) => {
    req.logout((error) => {
      if (error) return next(error);
      res.redirect("/");
    });
  });
}

export const isAuthenticated: RequestHandler = (req, res, next) => {
  const user = req.user as ReturnType<typeof createLocalSessionUser> | undefined;

  if (
    !req.isAuthenticated() ||
    user?.localAuth !== true ||
    !user.claims.sub ||
    !user.expires_at
  ) {
    return res.status(401).json({ message: "Unauthorized" });
  }

  const now = Math.floor(Date.now() / 1000);
  if (now > user.expires_at) {
    return res.status(401).json({ message: "Unauthorized" });
  }

  return next();
};
