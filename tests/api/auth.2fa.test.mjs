// POST /api/auth/2fa/send and POST /api/auth/2fa/verify
import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";

import {
  loadRoute,
  callRoute,
  resetAll,
  prismaMock,
  emailSpies,
  authToken,
  pending2FAToken,
  actors,
} from "../helpers/harness.mjs";

const sendRoute = await loadRoute("auth/2fa/send");
const verifyRoute = await loadRoute("auth/2fa/verify");

describe("POST /api/auth/2fa/send", () => {
  beforeEach(() => resetAll());

  it("requires authentication", async () => {
    const res = await callRoute(sendRoute.POST, { method: "POST" });
    assert.equal(res.status, 401);
    assert.match(res.body.error, /Authentication required/i);
  });

  it("rejects a normal (non-pending) access token with 401", async () => {
    const token = await authToken(actors.buyer);
    const res = await callRoute(sendRoute.POST, { method: "POST", token });
    assert.equal(res.status, 401);
    assert.match(res.body.error, /Invalid or expired 2FA session/i);
  });

  it("returns 400 when 2FA is not enabled for the account", async () => {
    const token = await pending2FAToken(actors.buyer);
    prismaMock.user.findUnique.mockResolvedValue({
      id: actors.buyer.id,
      email: actors.buyer.email,
      twoFactorEnabled: false,
    });

    const res = await callRoute(sendRoute.POST, { method: "POST", token });
    assert.equal(res.status, 400);
    assert.match(res.body.error, /not enabled/i);
  });

  it("generates and emails a fresh code", async () => {
    const token = await pending2FAToken(actors.buyer);
    prismaMock.user.findUnique.mockResolvedValue({
      id: actors.buyer.id,
      email: actors.buyer.email,
      twoFactorEnabled: true,
    });

    const res = await callRoute(sendRoute.POST, { method: "POST", token });

    assert.equal(res.status, 200);
    assert.equal(res.body.email, actors.buyer.email);
    assert.equal(prismaMock.user.update.callCount(), 1);
    assert.equal(emailSpies.send2FACode.callCount(), 1);
  });
});

describe("POST /api/auth/2fa/verify", () => {
  beforeEach(() => resetAll());

  it("requires authentication", async () => {
    const res = await callRoute(verifyRoute.POST, { method: "POST" });
    assert.equal(res.status, 401);
  });

  it("returns 400 when the code is missing", async () => {
    const token = await pending2FAToken(actors.buyer);
    const res = await callRoute(verifyRoute.POST, {
      method: "POST",
      token,
      body: {},
    });
    assert.equal(res.status, 400);
    assert.match(res.body.error, /code is required/i);
  });

  it("returns 400 when no active 2FA session exists", async () => {
    const token = await pending2FAToken(actors.buyer);
    prismaMock.user.findUnique.mockResolvedValue({
      id: actors.buyer.id,
      twoFactorEnabled: true,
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
    const token = await pending2FAToken(actors.buyer);
    prismaMock.user.findUnique.mockResolvedValue({
      id: actors.buyer.id,
      twoFactorEnabled: true,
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

  it("returns 400 when the code is wrong", async () => {
    const token = await pending2FAToken(actors.buyer);
    prismaMock.user.findUnique.mockResolvedValue({
      id: actors.buyer.id,
      twoFactorEnabled: true,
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

  it("issues an access token and clears the code on success", async () => {
    const token = await pending2FAToken(actors.buyer);
    prismaMock.user.findUnique.mockResolvedValue({
      id: actors.buyer.id,
      email: actors.buyer.email,
      role: "BUYER",
      password: "hashed",
      twoFactorEnabled: true,
      twoFactorCode: "123456",
      twoFactorExpires: new Date(Date.now() + 60_000),
    });

    const res = await callRoute(verifyRoute.POST, {
      method: "POST",
      token,
      body: { code: "123456" },
    });

    assert.equal(res.status, 200);
    assert.ok(res.body.token);
    assert.equal(res.body.user.password, undefined);

    const update = prismaMock.user.update.lastCall()[0];
    assert.equal(update.data.twoFactorCode, null);
    assert.equal(update.data.twoFactorExpires, null);
  });
});
