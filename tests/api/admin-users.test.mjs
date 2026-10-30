// GET/PUT/DELETE /api/admin/users
import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";

import {
  loadRoute,
  callRoute,
  resetAll,
  prismaMock,
  actors,
  authToken,
} from "../helpers/harness.mjs";

const route = await loadRoute("admin/users");

describe("GET /api/admin/users", () => {
  beforeEach(() => resetAll());

  it("requires authentication", async () => {
    const res = await callRoute(route.GET);

    assert.equal(res.status, 401);
    assert.match(res.body.error, /Authentication required/i);
  });

  it("rejects non-admins with 403", async () => {
    const token = await authToken(actors.buyer);
    const res = await callRoute(route.GET, { token });

    assert.equal(res.status, 403);
    assert.match(res.body.error, /Admin access required/i);
  });

  it("returns a paginated user list with a null churn prediction placeholder", async () => {
    const token = await authToken(actors.admin);
    prismaMock.user.findMany.mockResolvedValue([
      { id: "u1", role: "SELLER", profile: null },
    ]);
    prismaMock.user.count.mockResolvedValue(1);

    const res = await callRoute(route.GET, { token });

    assert.equal(res.status, 200);
    assert.equal(res.body.users[0].churnPrediction, null);
    assert.deepEqual(res.body.pagination, {
      page: 1,
      limit: 20,
      total: 1,
      totalPages: 1,
    });
  });

  it("filters by role and paginates", async () => {
    const token = await authToken(actors.admin);
    prismaMock.user.findMany.mockResolvedValue([]);
    prismaMock.user.count.mockResolvedValue(0);

    await callRoute(route.GET, {
      token,
      query: { role: "BUYER", page: "2", limit: "10" },
    });

    const args = prismaMock.user.findMany.lastCall()[0];
    assert.deepEqual(args.where, { role: "BUYER" });
    assert.equal(args.skip, 10);
    assert.equal(args.take, 10);
  });

  it("returns 500 when the query fails", async () => {
    const token = await authToken(actors.admin);
    prismaMock.user.count.mockRejectedValue(new Error("db"));

    const res = await callRoute(route.GET, { token });

    assert.equal(res.status, 500);
    assert.match(res.body.error, /Failed to fetch users/i);
  });
});

describe("PUT /api/admin/users", () => {
  beforeEach(() => resetAll());

  it("requires authentication", async () => {
    const res = await callRoute(route.PUT, { method: "PUT", body: {} });
    assert.equal(res.status, 401);
  });

  it("rejects non-admins with 403", async () => {
    const token = await authToken(actors.seller);
    const res = await callRoute(route.PUT, {
      method: "PUT",
      token,
      body: { userId: "u1", action: "verify" },
    });

    assert.equal(res.status, 403);
  });

  it("requires userId and action", async () => {
    const token = await authToken(actors.admin);
    const res = await callRoute(route.PUT, {
      method: "PUT",
      token,
      body: { userId: "u1" },
    });

    assert.equal(res.status, 400);
    assert.match(res.body.error, /action are required/i);
  });

  it("requires a role for the updateRole action", async () => {
    const token = await authToken(actors.admin);
    const res = await callRoute(route.PUT, {
      method: "PUT",
      token,
      body: { userId: "u1", action: "updateRole", data: {} },
    });

    assert.equal(res.status, 400);
    assert.match(res.body.error, /Role is required/i);
  });

  it("updates the role", async () => {
    const token = await authToken(actors.admin);

    const res = await callRoute(route.PUT, {
      method: "PUT",
      token,
      body: { userId: "u1", action: "updateRole", data: { role: "SELLER" } },
    });

    assert.equal(res.status, 200);
    const args = prismaMock.user.update.lastCall()[0];
    assert.equal(args.where.id, "u1");
    assert.deepEqual(args.data, { role: "SELLER" });
  });

  it("verifies and unverifies a user", async () => {
    const token = await authToken(actors.admin);

    await callRoute(route.PUT, {
      method: "PUT",
      token,
      body: { userId: "u1", action: "verify" },
    });
    assert.deepEqual(prismaMock.user.update.lastCall()[0].data, {
      isVerified: true,
    });

    await callRoute(route.PUT, {
      method: "PUT",
      token,
      body: { userId: "u1", action: "unverify" },
    });
    assert.deepEqual(prismaMock.user.update.lastCall()[0].data, {
      isVerified: false,
    });
  });

  it("downgrades a user's role when banned", async () => {
    const token = await authToken(actors.admin);

    await callRoute(route.PUT, {
      method: "PUT",
      token,
      body: { userId: "u1", action: "ban" },
    });

    assert.deepEqual(prismaMock.user.update.lastCall()[0].data, {
      role: "BUYER",
    });
  });

  it("hard-deletes a user via the delete action", async () => {
    const token = await authToken(actors.admin);

    await callRoute(route.PUT, {
      method: "PUT",
      token,
      body: { userId: "u1", action: "delete" },
    });

    assert.equal(prismaMock.user.delete.lastCall()[0].where.id, "u1");
  });

  it("rejects an unknown action", async () => {
    const token = await authToken(actors.admin);
    const res = await callRoute(route.PUT, {
      method: "PUT",
      token,
      body: { userId: "u1", action: "explode" },
    });

    assert.equal(res.status, 400);
    assert.match(res.body.error, /Invalid action/i);
  });
});

describe("DELETE /api/admin/users", () => {
  beforeEach(() => resetAll());

  it("requires authentication", async () => {
    const res = await callRoute(route.DELETE, { method: "DELETE" });
    assert.equal(res.status, 401);
  });

  it("rejects non-admins with 403", async () => {
    const token = await authToken(actors.buyer);
    const res = await callRoute(route.DELETE, {
      method: "DELETE",
      token,
      query: { id: "u1" },
    });

    assert.equal(res.status, 403);
  });

  it("requires a user id", async () => {
    const token = await authToken(actors.admin);
    const res = await callRoute(route.DELETE, { method: "DELETE", token });

    assert.equal(res.status, 400);
    assert.match(res.body.error, /User ID is required/i);
  });

  it("prevents an admin from deleting their own account", async () => {
    const token = await authToken(actors.admin);
    const res = await callRoute(route.DELETE, {
      method: "DELETE",
      token,
      query: { id: actors.admin.id },
    });

    assert.equal(res.status, 400);
    assert.match(res.body.error, /Cannot delete your own account/i);
    assert.equal(prismaMock.user.delete.callCount(), 0);
  });

  it("returns 404 for an unknown user", async () => {
    const token = await authToken(actors.admin);
    prismaMock.user.findUnique.mockResolvedValue(null);

    const res = await callRoute(route.DELETE, {
      method: "DELETE",
      token,
      query: { id: "ghost" },
    });

    assert.equal(res.status, 404);
  });

  it("deletes the user", async () => {
    const token = await authToken(actors.admin);
    prismaMock.user.findUnique.mockResolvedValue({
      id: "u1",
      _count: { orders: 0, products: 0, reviews: 0 },
    });

    const res = await callRoute(route.DELETE, {
      method: "DELETE",
      token,
      query: { id: "u1" },
    });

    assert.equal(res.status, 200);
    assert.match(res.body.message, /deleted successfully/i);
    assert.equal(prismaMock.user.delete.lastCall()[0].where.id, "u1");
  });
});
