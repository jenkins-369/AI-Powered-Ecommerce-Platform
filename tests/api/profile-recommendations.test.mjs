// GET /api/users/profile/recommendations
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

const route = await loadRoute("users/profile/recommendations");

describe("GET /api/users/profile/recommendations", () => {
  beforeEach(() => resetAll());

  it("requires authentication", async () => {
    const res = await callRoute(route.GET);

    assert.equal(res.status, 401);
    assert.match(res.body.error, /Authentication required/i);
  });

  it("rejects an invalid token", async () => {
    const res = await callRoute(route.GET, { token: "bad" });

    assert.equal(res.status, 401);
    assert.match(res.body.error, /Invalid token/i);
  });

  it("returns an empty list when the user has no browsing history", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.userProfile.findUnique.mockResolvedValue(null);
    prismaMock.product.findMany.mockResolvedValue([]);
    aiSpies.generateRecommendations.mockResolvedValue([]);

    const res = await callRoute(route.GET, { token });

    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { recommendations: [] });

    // One query for the candidate catalogue + one for the (empty) recommendation ids.
    assert.equal(prismaMock.product.findMany.callCount(), 2);
    assert.deepEqual(prismaMock.product.findMany.calls[0][0].where, {
      status: "ACTIVE",
      sellerId: { not: actors.buyer.id },
    });
    assert.deepEqual(prismaMock.product.findMany.lastCall()[0].where, {
      id: { in: [] },
    });
  });

  it("feeds browsing history to the AI and returns the recommended products", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.userProfile.findUnique.mockResolvedValue({
      browsingHistory: ["p1", "p2"],
    });

    prismaMock.product.findMany
      // viewed products
      .mockResolvedValueOnce([
        { id: "p1", name: "Rice", description: "grain" },
        { id: "p2", name: "Dal", description: "lentil" },
      ])
      // all active products (excluding own)
      .mockResolvedValueOnce([
        { id: "p3", name: "Oil", description: "cooking", price: 200 },
      ])
      // final batch fetch of recommended products
      .mockResolvedValueOnce([{ id: "p3", name: "Oil", category: null }]);

    aiSpies.generateRecommendations.mockResolvedValue([
      { productId: "p3", score: 0.9, reason: "similar" },
    ]);

    const res = await callRoute(route.GET, { token });

    assert.equal(res.status, 200);
    assert.deepEqual(res.body.recommendations, [{ id: "p3", name: "Oil", category: null }]);

    const [userId, viewed, all] = aiSpies.generateRecommendations.lastCall();
    assert.equal(userId, actors.buyer.id);
    assert.deepEqual(
      viewed.map((p) => p.id),
      ["p1", "p2"],
    );
    assert.equal(all.length, 1);

    // Final fetch is scoped to the recommended product ids only.
    const lastArgs = prismaMock.product.findMany.lastCall()[0];
    assert.deepEqual(lastArgs.where, { id: { in: ["p3"] } });
  });

  it("returns 500 when a dependent query fails", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.userProfile.findUnique.mockRejectedValue(new Error("db"));

    const res = await callRoute(route.GET, { token });

    assert.equal(res.status, 500);
    assert.match(res.body.error, /Failed to get recommendations/i);
  });
});
