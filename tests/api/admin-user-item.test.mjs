// GET /api/admin/users/[id]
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

const route = await loadRoute("admin/users/[id]");

const ctx = (id) => paramsContext({ id });

describe("GET /api/admin/users/[id]", () => {
  beforeEach(() => resetAll());

  it("requires authentication", async () => {
    const res = await callRoute(
      route.GET,
      { path: "/api/admin/users/u1" },
      ctx("u1"),
    );

    assert.equal(res.status, 401);
    assert.match(res.body.error, /Authentication required/i);
  });

  it("rejects non-admins with 403", async () => {
    const token = await authToken(actors.seller);
    const res = await callRoute(
      route.GET,
      { path: "/api/admin/users/u1", token },
      ctx("u1"),
    );

    assert.equal(res.status, 403);
    assert.match(res.body.error, /Admin access required/i);
  });

  it("returns 404 for an unknown user", async () => {
    const token = await authToken(actors.admin);
    prismaMock.user.findUnique.mockResolvedValue(null);

    const res = await callRoute(
      route.GET,
      { path: "/api/admin/users/ghost", token },
      ctx("ghost"),
    );

    assert.equal(res.status, 404);
    assert.match(res.body.error, /User not found/i);
  });

  it("returns the user with their churn prediction attached", async () => {
    const token = await authToken(actors.admin);
    prismaMock.user.findUnique.mockResolvedValue({ id: "u1", email: "a@b.com" });
    prismaMock.churnPrediction.findUnique.mockResolvedValue({
      churnScore: 0.8,
      riskLevel: "HIGH",
    });

    const res = await callRoute(
      route.GET,
      { path: "/api/admin/users/u1", token },
      ctx("u1"),
    );

    assert.equal(res.status, 200);
    assert.equal(res.body.user.id, "u1");
    assert.equal(res.body.user.churnPrediction.riskLevel, "HIGH");
    assert.deepEqual(prismaMock.churnPrediction.findUnique.lastCall()[0].where, {
      userId: "u1",
    });
  });

  it("returns a null churn prediction when none exists", async () => {
    const token = await authToken(actors.admin);
    prismaMock.user.findUnique.mockResolvedValue({ id: "u1" });
    prismaMock.churnPrediction.findUnique.mockResolvedValue(null);

    const res = await callRoute(
      route.GET,
      { path: "/api/admin/users/u1", token },
      ctx("u1"),
    );

    assert.equal(res.status, 200);
    assert.equal(res.body.user.churnPrediction, null);
  });

  it("returns 500 when the lookup fails", async () => {
    const token = await authToken(actors.admin);
    prismaMock.user.findUnique.mockRejectedValue(new Error("db"));

    const res = await callRoute(
      route.GET,
      { path: "/api/admin/users/u1", token },
      ctx("u1"),
    );

    assert.equal(res.status, 500);
    assert.match(res.body.error, /Failed to fetch user/i);
  });
});
