// POST /api/auth/forgot-password and POST /api/auth/reset-password
import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";

import {
  loadRoute,
  callRoute,
  resetAll,
  prismaMock,
  emailSpies,
} from "../helpers/harness.mjs";
import { comparePassword } from "../../src/lib/auth.js";

const forgotRoute = await loadRoute("auth/forgot-password");
const resetRoute = await loadRoute("auth/reset-password");

describe("POST /api/auth/forgot-password", () => {
  beforeEach(() => resetAll());

  it("returns 400 when email is missing", async () => {
    const res = await callRoute(forgotRoute.POST, { method: "POST", body: {} });
    assert.equal(res.status, 400);
    assert.match(res.body.error, /Email is required/i);
  });

  it("returns a generic success message for unknown emails (no user enumeration)", async () => {
    prismaMock.user.findUnique.mockResolvedValue(null);

    const res = await callRoute(forgotRoute.POST, {
      method: "POST",
      body: { email: "ghost@example.com" },
    });

    assert.equal(res.status, 200);
    assert.match(res.body.message, /If an account with that email exists/i);
    assert.equal(emailSpies.sendResetPasswordEmail.callCount(), 0);
    assert.equal(prismaMock.user.update.callCount(), 0);
  });

  it("stores a reset token and emails the reset URL", async () => {
    prismaMock.user.findUnique.mockResolvedValue({
      id: "user-1",
      email: "user@example.com",
    });

    const res = await callRoute(forgotRoute.POST, {
      method: "POST",
      body: { email: "user@example.com" },
    });

    assert.equal(res.status, 200);

    const update = prismaMock.user.update.lastCall()[0];
    assert.ok(update.data.resetToken, "expected a reset token");
    assert.ok(update.data.resetTokenExpires instanceof Date);
    assert.equal(update.data.resetTokenExpires.getTime() > Date.now(), true);

    assert.equal(emailSpies.sendResetPasswordEmail.callCount(), 1);
    const [to, url] = emailSpies.sendResetPasswordEmail.lastCall();
    assert.equal(to, "user@example.com");
    assert.match(url, /\/reset-password\?token=/);
  });

  it("returns 500 when the update fails", async () => {
    prismaMock.user.findUnique.mockResolvedValue({ id: "u", email: "u@e.com" });
    prismaMock.user.update.mockRejectedValue(new Error("db error"));

    const res = await callRoute(forgotRoute.POST, {
      method: "POST",
      body: { email: "u@e.com" },
    });

    assert.equal(res.status, 500);
    assert.match(res.body.error, /Failed to process/i);
  });
});

describe("POST /api/auth/reset-password", () => {
  beforeEach(() => resetAll());

  it("returns 400 when token or password is missing", async () => {
    const res = await callRoute(resetRoute.POST, {
      method: "POST",
      body: { token: "abc" },
    });
    assert.equal(res.status, 400);
    assert.match(res.body.error, /required/i);
  });

  it("returns 400 when the new password is too short", async () => {
    const res = await callRoute(resetRoute.POST, {
      method: "POST",
      body: { token: "abc", password: "short" },
    });
    assert.equal(res.status, 400);
    assert.match(res.body.error, /at least 8 characters/i);
  });

  it("returns 400 for an unknown token", async () => {
    prismaMock.user.findFirst.mockResolvedValue(null);

    const res = await callRoute(resetRoute.POST, {
      method: "POST",
      body: { token: "nope", password: "longenough1" },
    });

    assert.equal(res.status, 400);
    assert.match(res.body.error, /Invalid or expired/i);
  });

  it("returns 400 for an expired token", async () => {
    prismaMock.user.findFirst.mockResolvedValue({
      id: "user-1",
      resetToken: "tok",
      resetTokenExpires: new Date(Date.now() - 1000),
    });

    const res = await callRoute(resetRoute.POST, {
      method: "POST",
      body: { token: "tok", password: "longenough1" },
    });

    assert.equal(res.status, 400);
    assert.match(res.body.error, /has expired/i);
  });

  it("hashes the new password and clears the token on success", async () => {
    prismaMock.user.findFirst.mockResolvedValue({
      id: "user-1",
      resetToken: "tok",
      resetTokenExpires: new Date(Date.now() + 60_000),
    });

    const res = await callRoute(resetRoute.POST, {
      method: "POST",
      body: { token: "tok", password: "brand-new-pass" },
    });

    assert.equal(res.status, 200);
    assert.match(res.body.message, /reset successfully/i);

    const update = prismaMock.user.update.lastCall()[0];
    assert.equal(update.data.resetToken, null);
    assert.equal(update.data.resetTokenExpires, null);

    // Stored hash must verify against the new plaintext password.
    const ok = await comparePassword("brand-new-pass", update.data.password);
    assert.equal(ok, true);
  });
});
