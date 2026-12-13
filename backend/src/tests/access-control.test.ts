import type { Express } from "express";
import request from "supertest";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { resetRateLimitBuckets } from "../middleware/rate-limit.js";
import { isAdminEmail, isSignInAllowed, parseEmailList } from "../middleware/access.js";

let app: Express;
let signAccessToken: (p: { userId: string; email: string }) => string;

beforeAll(async () => {
  ({ app } = await import("../app.js"));
  ({ signAccessToken } = await import("../utils/jwt.js"));
});

beforeEach(() => {
  resetRateLimitBuckets();
});

afterEach(() => {
  process.env.NODE_ENV = "test";
  delete process.env.CORTEX_ADMIN_EMAILS;
  delete process.env.CORTEX_ALLOWED_EMAILS;
  delete process.env.SMTP_USER;
});

describe("access helpers", () => {
  it("parses email lists case-insensitively", () => {
    expect([...parseEmailList(" A@x.com, b@Y.com;c@z.com ")]).toEqual(["a@x.com", "b@y.com", "c@z.com"]);
  });

  it("allows everyone outside production when nothing is configured", () => {
    expect(isSignInAllowed("anyone@example.com")).toBe(true);
    expect(isAdminEmail("anyone@example.com")).toBe(true);
  });

  it("denies unknown emails and admin in production when nothing is configured", () => {
    process.env.NODE_ENV = "production";
    expect(isSignInAllowed("anyone@example.com")).toBe(false);
    expect(isAdminEmail("anyone@example.com")).toBe(false);
  });

  it("falls back to SMTP_USER as admin when no admin list is set", () => {
    process.env.NODE_ENV = "production";
    process.env.SMTP_USER = "Owner@Gmail.com";
    expect(isAdminEmail("owner@gmail.com")).toBe(true);
    expect(isSignInAllowed("owner@gmail.com")).toBe(true);
    expect(isAdminEmail("someone@else.com")).toBe(false);
  });

  it("uses the admin and allow lists", () => {
    process.env.NODE_ENV = "production";
    process.env.CORTEX_ADMIN_EMAILS = "owner@example.com";
    process.env.CORTEX_ALLOWED_EMAILS = "friend@example.com";
    expect(isSignInAllowed("Owner@Example.com")).toBe(true);
    expect(isSignInAllowed("friend@example.com")).toBe(true);
    expect(isSignInAllowed("stranger@example.com")).toBe(false);
    expect(isAdminEmail("owner@example.com")).toBe(true);
    expect(isAdminEmail("friend@example.com")).toBe(false);
  });
});

describe("route enforcement", () => {
  beforeEach(() => {
    process.env.CORTEX_ADMIN_EMAILS = "owner@example.com";
    process.env.CORTEX_ALLOWED_EMAILS = "friend@example.com";
  });

  const bearer = (email: string) => `Bearer ${signAccessToken({ userId: email, email })}`;

  it("blocks non-admins from Homelab and shared Nextcloud", async () => {
    for (const path of ["/api/homelab/overview", "/api/cloud/status"]) {
      const res = await request(app).get(path).set("authorization", bearer("friend@example.com"));
      expect(res.status).toBe(403);
    }
  });

  it("lets admins past the admin gate", async () => {
    const res = await request(app).get("/api/cloud/status").set("authorization", bearer("owner@example.com"));
    expect(res.status).not.toBe(403);
    expect(res.status).not.toBe(401);
  });

  it("rejects tokens for emails no longer allowed", async () => {
    const res = await request(app).get("/api/auth/session").set("authorization", bearer("stranger@example.com"));
    expect(res.status).toBe(401);
  });

  it("reports isAdmin on the session", async () => {
    const res = await request(app).get("/api/auth/session").set("authorization", bearer("friend@example.com"));
    expect(res.status).toBe(200);
    expect(res.body.user.isAdmin).toBe(false);
  });

  it("does not issue OTP codes or accept them for unlisted emails", async () => {
    const send = await request(app).post("/api/auth/send-otp").send({ email: "stranger@example.com" });
    expect(send.status).toBe(200);
    expect(send.body.devOtpCode).toBeUndefined();
    const verify = await request(app)
      .post("/api/auth/verify-otp")
      .send({ email: "stranger@example.com", code: "123456" });
    expect(verify.status).toBe(401);
  });
});
