import type { NextFunction, Request, Response } from "express";
import { verifyAccessToken } from "../utils/jwt.js";
import { HttpError } from "../utils/http-error.js";
import { isSignInAllowed } from "./access.js";

/** Desktop app identity issued only via /desktop-token (localhost + CORTEX_DESKTOP_SECRET). */
const DESKTOP_EMAIL = "local@cortex.app";

declare module "express-serve-static-core" {
  interface Request {
    auth?: {
      userId: string;
      email: string;
      organizationId?: string;
    };
  }
}

export const requireAuth = (req: Request, _res: Response, next: NextFunction): void => {
  const authHeader = req.header("authorization");
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    throw new HttpError(401, "Missing bearer token");
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    throw new HttpError(401, "Missing bearer token");
  }

  try {
    req.auth = verifyAccessToken(token);
  } catch {
    throw new HttpError(401, "Invalid or expired session token");
  }
  // Removing someone from the allowlist revokes their existing sessions too.
  if (req.auth.email !== DESKTOP_EMAIL && !isSignInAllowed(req.auth.email)) {
    throw new HttpError(401, "Account is not allowed to sign in");
  }
  next();
};
