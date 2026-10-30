// POST /api/auth/login
import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";

import {
  loadRoute,
  callRoute,
  resetAll,
  prismaMock,
  emailSpies,
} from "../helpers/harness.mjs";
import { hashPassword } from "../../src/lib/auth.js";

const route = await loadRoute("auth/login");

const PASSWORD = "correct-horse-battery";

async function makeUser(overrides = {}) {
  return {
    id: "user-1",
    email: "buyer@example.com",
    password: await hashPassword(PASSWORD),
    role: "BUYER",
    phone: "01700000000",
    twoFactorEnabled: false,
    devices: [],
    profile: { id: "p1" },
    ...overrides,
  };
}

describe("POST /api/auth/login", () => {
  beforeEach(() => resetAll());

  it("returns 400 when required fields are missing", async () => {
    const res = await callRoute(route.POST, {
      method: "POST",
      body: { email: "a@b.com", password: "x" },
    });
    assert.equal(res.status, 400);
    assert.match(res.body.error, /required/i);
  });

  it("returns 401 for an unknown user", async () => {
    prismaMock.user.findUnique.mockResolvedValue(null);

    const res = await callRoute(route.POST, {
      method: "POST",
      body: { email: "nope@example.com", password: PASSWORD, phone: "017" },
    });

    assert.equal(res.status, 401);
    assert.match(res.body.error, /Invalid email or password/i);
  });

  it("returns 401 for a wrong password", async () => {
    prismaMock.user.findUnique.mockResolvedValue(await makeUser());

    const res = await callRoute(route.POST, {
      method: "POST",
      body: { email: "buyer@example.com", password: "wrong", phone: "017" },
    });

    assert.equal(res.status, 401);
    assert.match(res.body.error, /Invalid email or password/i);
  });

  it("returns a token on a valid non-2FA login and never leaks the password", async () => {
    prismaMock.user.findUnique.mockResolvedValue(await makeUser());

    const res = await callRoute(route.POST, {
      method: "POST",
      headers: { "user-agent": "agent-1" },
      body: {
        email: "buyer@example.com",
        password: PASSWORD,
        phone: "01700000000",
      },
    });

    assert.equal(res.status, 200);
    assert.ok(res.body.token);
    assert.equal(res.body.user.email, "buyer@example.com");
    assert.equal(res.body.user.password, undefined);
    assert.equal(res.body.requires2FA, undefined);
  });

  it("registers the device and rejects a third distinct device with 403", async () => {
    prismaMock.user.findUnique
      // first call: the login lookup
      .mockResolvedValueOnce(await makeUser())
      // second call: device-limit lookup -> already two devices
      .mockResolvedValueOnce({
        devices: [{ userAgent: "a" }, { userAgent: "b" }],
      });

    const res = await callRoute(route.POST, {
      method: "POST",
      headers: { "user-agent": "brand-new-device" },
      body: {
        email: "buyer@example.com",
        password: PASSWORD,
        phone: "01700000000",
      },
    });

    assert.equal(res.status, 403);
    assert.match(res.body.error, /maximum of 2 allowed devices/i);
  });

  it("refreshes the device entry when the same device logs in again", async () => {
    prismaMock.user.findUnique
      .mockResolvedValueOnce(await makeUser())
      .mockResolvedValueOnce({
        devices: [{ userAgent: "known-agent", lastLoginAt: "old" }],
      });

    const res = await callRoute(route.POST, {
      method: "POST",
      headers: { "user-agent": "known-agent" },
      body: {
        email: "buyer@example.com",
        password: PASSWORD,
        phone: "01700000000",
      },
    });

    assert.equal(res.status, 200);
    // Two updates: device refresh + lat/lng/phone sync.
    assert.ok(prismaMock.user.update.callCount() >= 1);
  });

  it("returns requires2FA and a temp token when 2FA is enabled", async () => {
    prismaMock.user.findUnique.mockResolvedValue(
      await makeUser({ twoFactorEnabled: true }),
    );

    const res = await callRoute(route.POST, {
      method: "POST",
      body: {
        email: "buyer@example.com",
        password: PASSWORD,
        phone: "01700000000",
      },
    });

    assert.equal(res.status, 200);
    assert.equal(res.body.requires2FA, true);
    assert.ok(res.body.tempToken);
    assert.equal(emailSpies.send2FACode.callCount(), 1);
    assert.equal(res.body.user.password, undefined);
  });

  it("returns 500 when the database throws", async () => {
    prismaMock.user.findUnique.mockRejectedValue(new Error("boom"));

    const res = await callRoute(route.POST, {
      method: "POST",
      body: { email: "a@b.com", password: PASSWORD, phone: "017" },
    });

    assert.equal(res.status, 500);
    assert.match(res.body.error, /Failed to login/i);
  });
});
