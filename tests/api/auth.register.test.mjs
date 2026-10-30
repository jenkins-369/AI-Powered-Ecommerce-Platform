// POST /api/auth/register
import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";

import {
  loadRoute,
  callRoute,
  resetAll,
  prismaMock,
  emailSpies,
} from "../helpers/harness.mjs";

const route = await loadRoute("auth/register");

describe("POST /api/auth/register", () => {
  beforeEach(() => resetAll());

  it("returns 400 when email or password is missing", async () => {
    const res = await callRoute(route.POST, {
      method: "POST",
      body: { email: "a@b.com" },
    });
    assert.equal(res.status, 400);
    assert.match(res.body.error, /required/i);
    assert.equal(prismaMock.user.findUnique.callCount(), 0);
  });

  it("returns 409 when the email is already registered", async () => {
    prismaMock.user.findUnique.mockResolvedValue({ id: "existing" });

    const res = await callRoute(route.POST, {
      method: "POST",
      body: { email: "dup@example.com", password: "password123" },
    });

    assert.equal(res.status, 409);
    assert.match(res.body.error, /already exists/i);
    assert.equal(prismaMock.user.create.callCount(), 0);
  });

  it("creates the user, sends a 2FA code and returns a temp token by default", async () => {
    prismaMock.user.findUnique.mockResolvedValue(null);
    prismaMock.user.create.mockResolvedValue({
      id: "user-9",
      email: "new@example.com",
      name: "New User",
      role: "BUYER",
      password: "hashed",
      twoFactorEnabled: true,
      profile: { id: "p1" },
    });

    const res = await callRoute(route.POST, {
      method: "POST",
      path: "/api/auth/register",
      headers: { "user-agent": "jest-agent" },
      body: {
        email: "new@example.com",
        password: "password123",
        name: "New User",
        role: "buyer",
      },
    });

    assert.equal(res.status, 201);
    assert.equal(res.body.requires2FA, true);
    assert.equal(res.body.email, "new@example.com");
    assert.ok(res.body.tempToken, "expected a temporary 2FA token");
    assert.equal(res.body.user.password, undefined, "password must not leak");

    // Role normalised to uppercase and 2FA code persisted.
    const createArgs = prismaMock.user.create.lastCall()[0];
    assert.equal(createArgs.data.role, "BUYER");
    assert.equal(createArgs.data.twoFactorEnabled, true);
    assert.equal(createArgs.data.devices.length, 1);
    assert.equal(createArgs.data.devices[0].userAgent, "jest-agent");

    assert.equal(prismaMock.user.update.callCount(), 1);
    assert.equal(emailSpies.send2FACode.callCount(), 1);
    assert.equal(emailSpies.send2FACode.firstArg(), "new@example.com");
  });

  it("returns a full access token when 2FA is disabled", async () => {
    prismaMock.user.findUnique.mockResolvedValue(null);
    prismaMock.user.create.mockResolvedValue({
      id: "user-10",
      email: "plain@example.com",
      role: "SELLER",
      password: "hashed",
      twoFactorEnabled: false,
    });

    const res = await callRoute(route.POST, {
      method: "POST",
      body: {
        email: "plain@example.com",
        password: "password123",
        role: "SELLER",
        enable2FA: false,
      },
    });

    assert.equal(res.status, 201);
    assert.ok(res.body.token, "expected an access token");
    assert.equal(res.body.requires2FA, undefined);
    assert.equal(emailSpies.send2FACode.callCount(), 0);
  });

  it("returns 500 when persistence fails", async () => {
    prismaMock.user.findUnique.mockRejectedValue(new Error("db down"));

    const res = await callRoute(route.POST, {
      method: "POST",
      body: { email: "x@y.com", password: "password123" },
    });

    assert.equal(res.status, 500);
    assert.match(res.body.error, /Failed to register/i);
  });
});
