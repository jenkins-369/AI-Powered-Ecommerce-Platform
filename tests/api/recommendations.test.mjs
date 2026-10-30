// GET/POST/PUT/DELETE /api/recommendations
import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";

import {
  loadRoute,
  callRoute,
  resetAll,
  prismaMock,
  aiSpies,
  actors,
  authToken,
} from "../helpers/harness.mjs";

const route = await loadRoute("recommendations");

describe("GET /api/recommendations", () => {
  beforeEach(() => resetAll());

  it("is public and returns paginated recommendations", async () => {
    prismaMock.productRecommendation.count.mockResolvedValue(1);
    prismaMock.productRecommendation.findMany.mockResolvedValue([
      { id: "r1", score: 0.9 },
    ]);

    const res = await callRoute(route.GET, { query: { page: 1, limit: 10 } });

    assert.equal(res.status, 200);
    assert.equal(res.body.recommendations.length, 1);
    assert.deepEqual(res.body.pagination, {
      page: 1,
      limit: 10,
      total: 1,
      totalPages: 1,
    });

    const args = prismaMock.productRecommendation.findMany.lastCall()[0];
    assert.deepEqual(args.orderBy, { score: "desc" });
    assert.equal(args.skip, 0);
    assert.equal(args.take, 10);
  });

  it("uses the authenticated user's id when no userId is supplied", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.productRecommendation.count.mockResolvedValue(0);
    prismaMock.productRecommendation.findMany.mockResolvedValue([]);

    await callRoute(route.GET, { token });

    assert.deepEqual(
      prismaMock.productRecommendation.findMany.lastCall()[0].where,
      { userId: actors.buyer.id },
    );
  });

  it("resolves an email to a userId and applies score + search filters", async () => {
    prismaMock.user.findFirst.mockResolvedValue({ id: "u-9" });
    prismaMock.productRecommendation.count.mockResolvedValue(0);
    prismaMock.productRecommendation.findMany.mockResolvedValue([]);

    await callRoute(route.GET, {
      query: { email: "buyer", minScore: "0.5", maxScore: "1", search: "rice" },
    });

    const where = prismaMock.productRecommendation.findMany.lastCall()[0].where;
    assert.equal(where.userId, "u-9");
    assert.deepEqual(where.score, { gte: 0.5, lte: 1 });
    assert.ok(Array.isArray(where.OR));
  });

  it("uses a sentinel id when the email does not match any user", async () => {
    prismaMock.user.findFirst.mockResolvedValue(null);
    prismaMock.productRecommendation.count.mockResolvedValue(0);
    prismaMock.productRecommendation.findMany.mockResolvedValue([]);

    await callRoute(route.GET, { query: { email: "nobody" } });

    assert.equal(
      prismaMock.productRecommendation.findMany.lastCall()[0].where.userId,
      "__no_match__",
    );
  });

  it("returns 500 when the query fails", async () => {
    prismaMock.productRecommendation.count.mockRejectedValue(new Error("db"));

    const res = await callRoute(route.GET);

    assert.equal(res.status, 500);
    assert.match(res.body.error, /Failed to fetch recommendations/i);
  });
});

describe("POST /api/recommendations", () => {
  beforeEach(() => resetAll());

  it("requires authentication", async () => {
    const res = await callRoute(route.POST, { method: "POST", body: {} });
    assert.equal(res.status, 401);
  });

  it("rejects non-admins with 403", async () => {
    const token = await authToken(actors.buyer);
    const res = await callRoute(route.POST, {
      method: "POST",
      token,
      body: { userId: "u1", productId: "p1", recommendedProductId: "p2", score: 1 },
    });

    assert.equal(res.status, 403);
    assert.match(res.body.error, /Admin access required/i);
  });

  it("creates a single manual recommendation for an admin", async () => {
    const token = await authToken(actors.admin);
    prismaMock.productRecommendation.create.mockResolvedValue({ id: "rec1" });

    const res = await callRoute(route.POST, {
      method: "POST",
      token,
      body: {
        userId: "u1",
        productId: "p1",
        recommendedProductId: "p2",
        score: "0.8",
        reason: "similar",
      },
    });

    assert.equal(res.status, 201);
    assert.equal(res.body.id, "rec1");

    const create = prismaMock.productRecommendation.create.lastCall()[0];
    assert.equal(create.data.userId, "u1");
    assert.equal(create.data.score, 0.8);
    assert.equal(create.data.reason, "similar");
  });

  it("validates the manual payload", async () => {
    const token = await authToken(actors.admin);

    const res = await callRoute(route.POST, {
      method: "POST",
      token,
      body: { userId: "u1", productId: "p1" },
    });

    assert.equal(res.status, 400);
    assert.match(res.body.error, /score are required/i);
    assert.equal(prismaMock.productRecommendation.create.callCount(), 0);
  });

  it("returns 500 when the create fails", async () => {
    const token = await authToken(actors.admin);
    prismaMock.productRecommendation.create.mockRejectedValue(new Error("db"));

    const res = await callRoute(route.POST, {
      method: "POST",
      token,
      body: {
        userId: "u1",
        productId: "p1",
        recommendedProductId: "p2",
        score: 0.5,
      },
    });

    assert.equal(res.status, 500);
    assert.match(res.body.error, /Failed to create recommendation/i);
  });
});

describe("POST /api/recommendations (AI generation)", () => {
  beforeEach(() => resetAll());

  it("requires userId or email for AI generation", async () => {
    const token = await authToken(actors.admin);

    const res = await callRoute(route.POST, {
      method: "POST",
      token,
      body: { generateAI: true },
    });

    assert.equal(res.status, 400);
    assert.match(res.body.error, /userId or email is required/i);
  });

  it("generates recommendation pairs from browsing history and returns a count", async () => {
    const token = await authToken(actors.admin);
    prismaMock.userProfile.findUnique.mockResolvedValue({
      browsingHistory: ["p1"],
      purchaseHistory: [["p2"]],
    });
    prismaMock.searchHistory.findMany.mockResolvedValue([{ query: "rice" }]);

    prismaMock.product.findMany
      // browsed products
      .mockResolvedValueOnce([{ id: "p1", name: "Rice", description: "grain" }])
      // search matched products
      .mockResolvedValueOnce([{ id: "p9", name: "Rice Flour", description: "" }])
      // all active products
      .mockResolvedValueOnce([
        { id: "p2", name: "Dal", description: "lentil" },
        { id: "p3", name: "Oil", description: "cooking" },
      ]);

    aiSpies.generateRecommendations.mockResolvedValue([
      { productId: "p2", score: 0.9, reason: "similar" },
      { productId: "p3", score: 0.7, reason: "also bought" },
    ]);

    const res = await callRoute(route.POST, {
      method: "POST",
      token,
      body: { generateAI: true, userId: "u1" },
    });

    assert.equal(res.status, 201);
    assert.match(res.body.message, /generation started/i);
    // p1 -> p2, p1 -> p3, p9 -> p2, p9 -> p3
    assert.equal(res.body.count, 4);
    assert.equal(aiSpies.generateRecommendations.callCount(), 2);

    const [, viewed, all] = aiSpies.generateRecommendations.lastCall();
    assert.equal(viewed.length, 1);
    assert.equal(all.length, 2);
  });

  it("resolves the target user from an email", async () => {
    const token = await authToken(actors.admin);
    prismaMock.user.findFirst.mockResolvedValue({ id: "u-7" });
    prismaMock.userProfile.findUnique.mockResolvedValue(null);
    prismaMock.searchHistory.findMany.mockResolvedValue([]);
    prismaMock.product.findMany.mockResolvedValue([]);

    const res = await callRoute(route.POST, {
      method: "POST",
      token,
      body: { generateAI: true, email: "buyer@example.com" },
    });

    assert.equal(res.status, 201);
    assert.equal(res.body.count, 0);
    assert.equal(
      prismaMock.userProfile.findUnique.lastCall()[0].where.userId,
      "u-7",
    );
  });

  it("returns 400 when the email cannot be resolved", async () => {
    const token = await authToken(actors.admin);
    prismaMock.user.findFirst.mockResolvedValue(null);

    const res = await callRoute(route.POST, {
      method: "POST",
      token,
      body: { generateAI: true, email: "ghost@example.com" },
    });

    assert.equal(res.status, 400);
    assert.match(res.body.error, /userId or email is required/i);
  });
});

describe("PUT /api/recommendations", () => {
  beforeEach(() => resetAll());

  it("requires authentication", async () => {
    const res = await callRoute(route.PUT, { method: "PUT", body: {} });
    assert.equal(res.status, 401);
  });

  it("rejects non-admins with 403", async () => {
    const token = await authToken(actors.buyer);
    const res = await callRoute(route.PUT, {
      method: "PUT",
      token,
      body: { id: "r1", score: 1 },
    });

    assert.equal(res.status, 403);
  });

  it("requires a recommendation id", async () => {
    const token = await authToken(actors.admin);
    const res = await callRoute(route.PUT, {
      method: "PUT",
      token,
      body: { score: 1 },
    });

    assert.equal(res.status, 400);
    assert.match(res.body.error, /ID is required/i);
  });

  it("updates the score and reason for an admin", async () => {
    const token = await authToken(actors.admin);
    prismaMock.productRecommendation.update.mockResolvedValue({ id: "r1" });

    const res = await callRoute(route.PUT, {
      method: "PUT",
      token,
      body: { id: "r1", score: "0.42", reason: "manual" },
    });

    assert.equal(res.status, 200);
    const update = prismaMock.productRecommendation.update.lastCall()[0];
    assert.equal(update.where.id, "r1");
    assert.equal(update.data.score, 0.42);
    assert.equal(update.data.reason, "manual");
  });

  it("maps a Prisma P2025 error to 404", async () => {
    const token = await authToken(actors.admin);
    const notFound = new Error("not found");
    notFound.code = "P2025";
    prismaMock.productRecommendation.update.mockRejectedValue(notFound);

    const res = await callRoute(route.PUT, {
      method: "PUT",
      token,
      body: { id: "ghost", score: 1 },
    });

    assert.equal(res.status, 404);
    assert.match(res.body.error, /not found/i);
  });
});

describe("DELETE /api/recommendations", () => {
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
      query: { id: "r1" },
    });

    assert.equal(res.status, 403);
  });

  it("requires a recommendation id", async () => {
    const token = await authToken(actors.admin);
    const res = await callRoute(route.DELETE, { method: "DELETE", token });

    assert.equal(res.status, 400);
    assert.match(res.body.error, /ID is required/i);
  });

  it("deletes the recommendation for an admin", async () => {
    const token = await authToken(actors.admin);

    const res = await callRoute(route.DELETE, {
      method: "DELETE",
      token,
      query: { id: "r1" },
    });

    assert.equal(res.status, 200);
    assert.match(res.body.message, /deleted successfully/i);
    assert.equal(
      prismaMock.productRecommendation.delete.lastCall()[0].where.id,
      "r1",
    );
  });

  it("maps a Prisma P2025 error to 404", async () => {
    const token = await authToken(actors.admin);
    const notFound = new Error("not found");
    notFound.code = "P2025";
    prismaMock.productRecommendation.delete.mockRejectedValue(notFound);

    const res = await callRoute(route.DELETE, {
      method: "DELETE",
      token,
      query: { id: "ghost" },
    });

    assert.equal(res.status, 404);
  });
});

