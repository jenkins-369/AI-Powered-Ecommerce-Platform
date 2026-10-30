// POST/DELETE /api/users/2fa and POST /api/users/2fa/verify
import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";

import {
  loadRoute,
  callRoute,
  resetAll,
  prismaMock,
  emailSpies,
  actors,
  authToken,
} from "../helpers/harness.mjs";

const route = await loadRoute("users/2fa");
const verifyRoute = await loadRoute("users/2fa/verify");

describe("POST /api/users/2fa (enable)", () => {
  beforeEach(() => resetAll());

  it("requires authentication", async () => {
    const res = await callRoute(route.POST, { method: "POST" });

    assert.equal(res.status, 401);
    assert.match(res.body.error, /Authentication required/i);
  });

  it("rejects an invalid token", async () => {
    const res = await callRoute(route.POST, { method: "POST", token: "bad" });

    assert.equal(res.status, 401);
    assert.match(res.body.error, /Invalid token/i);
  });

  it("returns 404 when the user no longer exists", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.user.findUnique.mockResolvedValue(null);

    const res = await callRoute(route.POST, { method: "POST", token });

    assert.equal(res.status, 404);
    assert.match(res.body.error, /User not found/i);
  });

  it("returns 400 when 2FA is already enabled", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.user.findUnique.mockResolvedValue({
      id: actors.buyer.id,
      email: actors.buyer.email,
      twoFactorEnabled: true,
    });

    const res = await callRoute(route.POST, { method: "POST", token });

    assert.equal(res.status, 400);
    assert.match(res.body.error, /already enabled/i);
    assert.equal(emailSpies.send2FACode.callCount(), 0);
  });

  it("stores a fresh code and emails it", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.user.findUnique.mockResolvedValue({
      id: actors.buyer.id,
      email: actors.buyer.email,
      twoFactorEnabled: false,
    });

    const res = await callRoute(route.POST, { method: "POST", token });

    assert.equal(res.status, 200);
    assert.equal(res.body.email, actors.buyer.email);
    assert.match(res.body.message, /code sent/i);

    const update = prismaMock.user.update.lastCall()[0];
    assert.match(update.data.twoFactorCode, /^\d{6}$/);
    assert.ok(update.data.twoFactorExpires instanceof Date);
    assert.equal(emailSpies.send2FACode.firstArg(), actors.buyer.email);
  });

  it("returns 500 when persistence fails", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.user.findUnique.mockRejectedValue(new Error("db"));

    const res = await callRoute(route.POST, { method: "POST", token });

    assert.equal(res.status, 500);
    assert.match(res.body.error, /Failed to enable 2FA/i);
  });
});

describe("POST /api/users/2fa/verify", () => {
  beforeEach(() => resetAll());

  it("requires authentication", async () => {
    const res = await callRoute(verifyRoute.POST, { method: "POST" });

    assert.equal(res.status, 401);
  });

  it("requires the verification code", async () => {
    const token = await authToken(actors.buyer);
    const res = await callRoute(verifyRoute.POST, {
      method: "POST",
      token,
      body: {},
    });

    assert.equal(res.status, 400);
    assert.match(res.body.error, /code is required/i);
  });

  it("returns 404 when the user no longer exists", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.user.findUnique.mockResolvedValue(null);

    const res = await callRoute(verifyRoute.POST, {
      method: "POST",
      token,
      body: { code: "123456" },
    });

    assert.equal(res.status, 404);
  });

  it("returns 400 when 2FA is already enabled", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.user.findUnique.mockResolvedValue({
      id: actors.buyer.id,
      twoFactorEnabled: true,
    });

    const res = await callRoute(verifyRoute.POST, {
      method: "POST",
      token,
      body: { code: "123456" },
    });

    assert.equal(res.status, 400);
    assert.match(res.body.error, /already enabled/i);
  });

  it("returns 400 when there is no active 2FA session", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.user.findUnique.mockResolvedValue({
      id: actors.buyer.id,
      twoFactorEnabled: false,
      twoFactorCode: null,
      twoFactorExpires: null,
    });

    const res = await callRoute(verifyRoute.POST, {
      method: "POST",
      token,
      body: { code: "123456" },
    });

    assert.equal(res.status, 400);
    assert.match(res.body.error, /No active 2FA session/i);
  });

  it("returns 400 when the code has expired", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.user.findUnique.mockResolvedValue({
      id: actors.buyer.id,
      twoFactorEnabled: false,
      twoFactorCode: "123456",
      twoFactorExpires: new Date(Date.now() - 60_000),
    });

    const res = await callRoute(verifyRoute.POST, {
      method: "POST",
      token,
      body: { code: "123456" },
    });

    assert.equal(res.status, 400);
    assert.match(res.body.error, /expired/i);
  });

  it("returns 400 for a wrong code", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.user.findUnique.mockResolvedValue({
      id: actors.buyer.id,
      twoFactorEnabled: false,
      twoFactorCode: "123456",
      twoFactorExpires: new Date(Date.now() + 60_000),
    });

    const res = await callRoute(verifyRoute.POST, {
      method: "POST",
      token,
      body: { code: "999999" },
    });

    assert.equal(res.status, 400);
    assert.match(res.body.error, /Invalid verification code/i);
  });

  it("enables 2FA and clears the one-time code on success", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.user.findUnique.mockResolvedValue({
      id: actors.buyer.id,
      twoFactorEnabled: false,
      twoFactorCode: "123456",
      twoFactorExpires: new Date(Date.now() + 60_000),
    });

    const res = await callRoute(verifyRoute.POST, {
      method: "POST",
      token,
      body: { code: "123456" },
    });

    assert.equal(res.status, 200);
    assert.match(res.body.message, /enabled successfully/i);

    const update = prismaMock.user.update.lastCall()[0];
    assert.equal(update.data.twoFactorEnabled, true);
    assert.equal(update.data.twoFactorCode, null);
    assert.equal(update.data.twoFactorExpires, null);
  });
});

describe("DELETE /api/users/2fa (disable)", () => {
  beforeEach(() => resetAll());

  it("requires authentication", async () => {
    const res = await callRoute(route.DELETE, { method: "DELETE" });
    assert.equal(res.status, 401);
  });

  it("returns 404 when the user no longer exists", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.user.findUnique.mockResolvedValue(null);

    const res = await callRoute(route.DELETE, { method: "DELETE", token });
    assert.equal(res.status, 404);
  });

  it("returns 400 when 2FA is not enabled", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.user.findUnique.mockResolvedValue({
      id: actors.buyer.id,
      twoFactorEnabled: false,
    });

    const res = await callRoute(route.DELETE, { method: "DELETE", token });

    assert.equal(res.status, 400);
    assert.match(res.body.error, /not enabled/i);
  });

  it("disables 2FA and clears the code", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.user.findUnique.mockResolvedValue({
      id: actors.buyer.id,
      twoFactorEnabled: true,
    });

    const res = await callRoute(route.DELETE, { method: "DELETE", token });

    assert.equal(res.status, 200);
    assert.match(res.body.message, /disabled successfully/i);

    const update = prismaMock.user.update.lastCall()[0];
    assert.equal(update.data.twoFactorEnabled, false);
    assert.equal(update.data.twoFactorCode, null);
  });

  it("returns 500 when the update fails", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.user.findUnique.mockRejectedValue(new Error("db"));

    const res = await callRoute(route.DELETE, { method: "DELETE", token });

    assert.equal(res.status, 500);
    assert.match(res.body.error, /Failed to disable 2FA/i);
  });
});

