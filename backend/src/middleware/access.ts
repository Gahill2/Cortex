import type { NextFunction, Request, Response } from "express";
import { env } from "../config/env.js";
import { HttpError } from "../utils/http-error.js";

/** Parse a comma/whitespace separated list of emails into a lowercase set. */
export function parseEmailList(raw: string | undefined): Set<string> {
  return new Set(
    (raw ?? "")
      .split(/[\s,;]+/)
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean)
  );
}

const isProduction = () => (process.env.NODE_ENV ?? env.NODE_ENV) === "production";

function adminEmails(): Set<string> {
  const admins = parseEmailList(process.env.CORTEX_ADMIN_EMAILS ?? env.CORTEX_ADMIN_EMAILS);
  if (admins.size > 0) return admins;
  // Zero-config default: the mailbox that sends sign-in codes (SMTP_USER) is the owner's,
  // so treat it as the admin until CORTEX_ADMIN_EMAILS is set.
  return parseEmailList(process.env.SMTP_USER ?? env.SMTP_USER);
}

function allowedEmails(): Set<string> {
  return parseEmailList(process.env.CORTEX_ALLOWED_EMAILS ?? env.CORTEX_ALLOWED_EMAILS);
}

/**
 * Admins: emails in CORTEX_ADMIN_EMAILS. Outside production, an empty list makes
 * everyone admin so local development keeps working.
 */
export function isAdminEmail(email: string | undefined | null): boolean {
  const admins = adminEmails();
  if (admins.size === 0) return !isProduction();
  return Boolean(email) && admins.has(email!.trim().toLowerCase());
}

/**
 * Who may sign in: admins, CORTEX_ALLOWED_EMAILS, and the configured demo user.
 * Outside production, if neither list is set, anyone may sign in (dev convenience).
 * In production, an unset list allows only admins (and the demo user).
 */
export function isSignInAllowed(email: string | undefined | null): boolean {
  if (!email) return false;
  const normalized = email.trim().toLowerCase();
  const admins = adminEmails();
  const allowed = allowedEmails();
  if (admins.size === 0 && allowed.size === 0 && !isProduction()) return true;
  const demo = env.CORTEX_DEMO_USER_EMAIL?.trim().toLowerCase();
  if (demo && normalized === demo) return true;
  return admins.has(normalized) || allowed.has(normalized);
}

/** Use after requireAuth. Blocks non-admin users from owner-only features. */
export const requireAdmin = (req: Request, _res: Response, next: NextFunction): void => {
  if (!req.auth) {
    throw new HttpError(401, "Missing bearer token");
  }
  if (!isAdminEmail(req.auth.email)) {
    throw new HttpError(
      403,
      adminEmails().size === 0
        ? "Admin access is not configured. Set CORTEX_ADMIN_EMAILS on the server."
        : "This feature is limited to Cortex admins."
    );
  }
  next();
};
