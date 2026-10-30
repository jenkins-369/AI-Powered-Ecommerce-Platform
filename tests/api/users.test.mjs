// GET /api/users, GET /api/users/[id], GET/PUT /api/users/profile
import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";

import {
  loadRoute,
  callRoute,
  paramsContext,
  resetAll,
  prismaMock,
  actors,
  authToken,
} from "../helpers/harness.mjs";

const usersRoute = await loadRoute("users");
const userRoute = await loadRoute("users/[id]");
const profileRoute = await loadRoute("users/profile");

describe("GET /api/users", () => {
  beforeEach(() => resetAll());

  it("is public and lists users sorted by name", async () => {
    prismaMock.user.findMany.mockResolvedValue([{ id: "u1", name: "A" }]);

    const res = await callRoute(usersRoute.GET);

    assert.equal(res.status, 200);
    assert.deepEqual(res.body, [{ id: "u1", name: "A" }]);
    const args = prismaMock.user.findMany.lastCall()[0];
    assert.deepEqual(args.where, {});
    assert.deepEqual(args.orderBy, { name: "asc" });
  });

  it("filters by role when a role query is provided", async () => {
    prismaMock.user.findMany.mockResolvedValue([]);

    await callRoute(usersRoute.GET, { query: { role: "SELLER" } });

    assert.deepEqual(prismaMock.user.findMany.lastCall()[0].where, {
      role: "SELLER",
    });
  });

  it("returns 500 when the query fails", async () => {
    prismaMock.user.findMany.mockRejectedValue(new Error("db"));

    const res = await callRoute(usersRoute.GET);
    assert.equal(res.status, 500);
    assert.match(res.body.error, /Failed to fetch users/i);
  });
});

describe("GET /api/users/[id]", () => {
  beforeEach(() => resetAll());

  it("returns 404 for an unknown user", async () => {
    prismaMock.user.findUnique.mockResolvedValue(null);

    const res = await callRoute(
      userRoute.GET,
      { path: "/api/users/missing" },
      paramsContext({ id: "missing" }),
    );

    assert.equal(res.status, 404);
    assert.match(res.body.error, /User not found/i);
  });

  it("returns the public user shape", async () => {
    prismaMock.user.findUnique.mockResolvedValue({ id: "u1", name: "A" });

    const res = await callRoute(
      userRoute.GET,
      { path: "/api/users/u1" },
      paramsContext({ id: "u1" }),
    );

    assert.equal(res.status, 200);
    assert.equal(res.body.id, "u1");
  });
});

describe("GET /api/users/profile", () => {
  beforeEach(() => resetAll());

  it("requires authentication", async () => {
    const res = await callRoute(profileRoute.GET);
    assert.equal(res.status, 401);
  });

  it("rejects an invalid token", async () => {
    const res = await callRoute(profileRoute.GET, { token: "bad" });
    assert.equal(res.status, 401);
    assert.match(res.body.error, /Invalid token/i);
  });

  it("aggregates profile stats from orders, custom orders, wishlist and reviews", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.userProfile.findUnique.mockResolvedValue({ bio: "hi" });
    prismaMock.user.findUnique.mockResolvedValue({
      id: actors.buyer.id,
      email: actors.buyer.email,
      role: "BUYER",
    });
    prismaMock.order.count.mockResolvedValue(2);
    prismaMock.customOrder.count.mockResolvedValue(1);
    prismaMock.wishlist.count.mockResolvedValue(4);
    prismaMock.review.count.mockResolvedValue(3);
    prismaMock.order.aggregate.mockResolvedValue({ _sum: { total: 100 } });
    prismaMock.customOrder.aggregate.mockResolvedValue({
      _sum: { total: 50 },
    });

    const res = await callRoute(profileRoute.GET, { token });

    assert.equal(res.status, 200);
    assert.equal(res.body.id, actors.buyer.id);
    assert.equal(res.body.profile.orders, 3); // 2 regular + 1 custom
    assert.equal(res.body.profile.wishlist, 4);
    assert.equal(res.body.profile.reviews, 3);
    assert.equal(res.body.profile.totalSpent, 150);
  });

  it("returns 500 when a dependent query fails", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.userProfile.findUnique.mockRejectedValue(new Error("db"));

    const res = await callRoute(profileRoute.GET, { token });
    assert.equal(res.status, 500);
    assert.match(res.body.error, /Failed to fetch profile/i);
  });
});

describe("PUT /api/users/profile", () => {
  beforeEach(() => resetAll());

  it("requires authentication", async () => {
    const res = await callRoute(profileRoute.PUT, { method: "PUT", body: {} });
    assert.equal(res.status, 401);
  });

  it("validates the password-change payload", async () => {
    const token = await authToken(actors.buyer);

    const res = await callRoute(profileRoute.PUT, {
      method: "PUT",
      token,
      body: { action: "changePassword", currentPassword: "old" },
    });

    assert.equal(res.status, 400);
    assert.match(res.body.error, /Current and new password/i);
  });

  it("rejects an incorrect current password", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.user.findUnique.mockResolvedValue({
      id: actors.buyer.id,
      password: "not-a-valid-hash",
    });

    const res = await callRoute(profileRoute.PUT, {
      method: "PUT",
      token,
      body: {
        action: "changePassword",
        currentPassword: "wrong",
        newPassword: "brand-new-pass",
      },
    });

    assert.equal(res.status, 400);
    assert.match(res.body.error, /Current password is incorrect/i);
  });

  it("updates the profile and upserts the profile record", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.user.update.mockResolvedValue({
      id: actors.buyer.id,
      email: "new@example.com",
      name: "New Name",
    });
    prismaMock.userProfile.upsert.mockResolvedValue({ bio: "hello" });
    prismaMock.order.count.mockResolvedValue(0);
    prismaMock.customOrder.count.mockResolvedValue(0);
    prismaMock.wishlist.count.mockResolvedValue(0);
    prismaMock.review.count.mockResolvedValue(0);
    prismaMock.order.aggregate.mockResolvedValue({ _sum: { total: null } });
    prismaMock.customOrder.aggregate.mockResolvedValue({
      _sum: { total: null },
    });

    const res = await callRoute(profileRoute.PUT, {
      method: "PUT",
      token,
      body: {
        name: "New Name",
        email: "new@example.com",
        bio: "hello",
        division: "Dhaka",
        district: "Dhaka",
        postalCode: "1207",
      },
    });

    assert.equal(res.status, 200);
    assert.equal(res.body.name, "New Name");
    assert.equal(res.body.profile.bio, "hello");
    assert.equal(res.body.profile.totalSpent, 0);

    const upsert = prismaMock.userProfile.upsert.lastCall()[0];
    assert.equal(upsert.where.userId, actors.buyer.id);
    assert.equal(upsert.update.division, "Dhaka");
    assert.deepEqual(upsert.create.interests, []);
  });
});

