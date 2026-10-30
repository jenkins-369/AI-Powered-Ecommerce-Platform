// GET /api/admin/churn-predictions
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

const route = await loadRoute("admin/churn-predictions");

describe("GET /api/admin/churn-predictions", () => {
  beforeEach(() => resetAll());

  it("requires authentication", async () => {
    const res = await callRoute(route.GET);

    assert.equal(res.status, 401);
    assert.match(res.body.error, /Authentication required/i);
  });

  it("rejects non-admins with 403", async () => {
    const token = await authToken(actors.seller);
    const res = await callRoute(route.GET, { token });

    assert.equal(res.status, 403);
  });

  it("returns paginated predictions with their user merged in", async () => {
    const token = await authToken(actors.admin);
    prismaMock.churnPrediction.count.mockResolvedValue(1);
    prismaMock.churnPrediction.findMany.mockResolvedValue([
      { id: "cp1", userId: "u1", churnScore: 0.9, riskLevel: "HIGH" },
    ]);
    prismaMock.user.findMany.mockResolvedValue([
      { id: "u1", name: "Buyer", email: "b@example.com" },
    ]);

    const res = await callRoute(route.GET, { token });

    assert.equal(res.status, 200);
    assert.equal(res.body.predictions[0].user.email, "b@example.com");
    assert.deepEqual(res.body.pagination, {
      page: 1,
      limit: 20,
      total: 1,
      totalPages: 1,
    });
    assert.deepEqual(prismaMock.churnPrediction.findMany.lastCall()[0].orderBy, {
      churnScore: "desc",
    });
  });

  it("builds filters for risk level and score range", async () => {
    const token = await authToken(actors.admin);
    prismaMock.churnPrediction.count.mockResolvedValue(0);
    prismaMock.churnPrediction.findMany.mockResolvedValue([]);
    prismaMock.user.findMany.mockResolvedValue([]);

    await callRoute(route.GET, {
      token,
      query: { riskLevel: "HIGH", minScore: "0.4", maxScore: "1" },
    });

    const where = prismaMock.churnPrediction.findMany.lastCall()[0].where;
    assert.equal(where.riskLevel, "HIGH");
    assert.deepEqual(where.churnScore, { gte: 0.4, lte: 1 });
  });

  it("resolves an email filter to a userId", async () => {
    const token = await authToken(actors.admin);
    prismaMock.user.findFirst.mockResolvedValue({ id: "u-3" });
    prismaMock.churnPrediction.count.mockResolvedValue(0);
    prismaMock.churnPrediction.findMany.mockResolvedValue([]);
    prismaMock.user.findMany.mockResolvedValue([]);

    await callRoute(route.GET, { token, query: { email: "buyer" } });

    assert.equal(
      prismaMock.churnPrediction.findMany.lastCall()[0].where.userId,
      "u-3",
    );
  });

  it("uses a sentinel id when the email matches nobody", async () => {
    const token = await authToken(actors.admin);
    prismaMock.user.findFirst.mockResolvedValue(null);
    prismaMock.churnPrediction.count.mockResolvedValue(0);
    prismaMock.churnPrediction.findMany.mockResolvedValue([]);
    prismaMock.user.findMany.mockResolvedValue([]);

    await callRoute(route.GET, { token, query: { email: "ghost" } });

    assert.equal(
      prismaMock.churnPrediction.findMany.lastCall()[0].where.userId,
      "__no_match__",
    );
  });

  it("returns 500 when the query fails", async () => {
    const token = await authToken(actors.admin);
    prismaMock.churnPrediction.count.mockRejectedValue(new Error("db"));

    const res = await callRoute(route.GET, { token });

    assert.equal(res.status, 500);
    assert.match(res.body.error, /Failed to fetch churn predictions/i);
  });
});
