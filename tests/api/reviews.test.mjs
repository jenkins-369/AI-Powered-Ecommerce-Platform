// GET/POST/PUT/DELETE /api/reviews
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

const route = await loadRoute("reviews");

describe("GET /api/reviews", () => {
  beforeEach(() => resetAll());

  it("requires authentication when no productId is supplied", async () => {
    const res = await callRoute(route.GET);
    assert.equal(res.status, 401);
    assert.match(res.body.error, /Authentication required/i);
  });

  it("is public when filtering by productId", async () => {
    prismaMock.review.findMany.mockResolvedValue([]);
    prismaMock.review.count.mockResolvedValue(0);

    const res = await callRoute(route.GET, { query: { productId: "p1" } });

    assert.equal(res.status, 200);
    assert.deepEqual(res.body.reviews, []);
    assert.deepEqual(prismaMock.review.findMany.lastCall()[0].where, {
      productId: "p1",
    });
  });

  it("scopes a seller to reviews of their own products", async () => {
    const token = await authToken(actors.seller);
    prismaMock.review.findMany.mockResolvedValue([]);
    prismaMock.review.count.mockResolvedValue(0);

    await callRoute(route.GET, { token });

    assert.deepEqual(prismaMock.review.findMany.lastCall()[0].where, {
      product: { sellerId: actors.seller.id },
    });
  });

  it("maps reviews into the client contract and masks negative content", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.review.findMany.mockResolvedValue([
      {
        id: "r1",
        userId: actors.buyer.id,
        productId: "p1",
        rating: 2,
        title: "Bad",
        content: "awful product",
        sentiment: "NEGATIVE",
        sentimentScore: -0.9,
        isFake: false,
        fakeScore: 0.1,
        isVerified: true,
        helpfulCount: 3,
        response: null,
        images: [],
        createdAt: new Date(),
        updatedAt: new Date(),
        user: { id: actors.buyer.id, name: "B" },
        product: { id: "p1", name: "Rice" },
      },
    ]);
    prismaMock.review.count.mockResolvedValue(1);
    aiSpies.maskBadWords.mockResolvedValue("***** product");

    const res = await callRoute(route.GET, { token });

    assert.equal(res.status, 200);
    const review = res.body.reviews[0];
    assert.equal(review.comment, "***** product");
    assert.equal(review.content, "***** product");
    assert.equal(review.isVerifiedPurchase, true);
    assert.equal(review.isFlagged, false);
    assert.equal(review.aiAnalysis.sentiment, "NEGATIVE");
    assert.equal(review.aiAnalysis.confidence, 0.9);
    // Negative review -> masking invoked for title and content.
    assert.equal(aiSpies.maskBadWords.callCount(), 2);
  });

  it("returns 500 when the query fails", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.review.findMany.mockRejectedValue(new Error("db"));

    const res = await callRoute(route.GET, { token });
    assert.equal(res.status, 500);
    assert.match(res.body.error, /Failed to fetch reviews/i);
  });
});

describe("POST /api/reviews", () => {
  beforeEach(() => resetAll());

  it("requires authentication", async () => {
    const res = await callRoute(route.POST, { method: "POST", body: {} });
    assert.equal(res.status, 401);
  });

  it("validates the productId and rating", async () => {
    const token = await authToken(actors.buyer);
    const res = await callRoute(route.POST, {
      method: "POST",
      token,
      body: { productId: "p1" },
    });
    assert.equal(res.status, 400);
    assert.match(res.body.error, /Product ID and rating/i);
  });

  it("rejects an out-of-range rating", async () => {
    const token = await authToken(actors.buyer);
    const res = await callRoute(route.POST, {
      method: "POST",
      token,
      body: { productId: "p1", rating: 9 },
    });
    assert.equal(res.status, 400);
    assert.match(res.body.error, /between 1 and 5/i);
  });

  it("returns 404 when the product does not exist", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.product.findUnique.mockResolvedValue(null);

    const res = await callRoute(route.POST, {
      method: "POST",
      token,
      body: { productId: "ghost", rating: 5 },
    });

    assert.equal(res.status, 404);
  });

  it("prevents duplicate reviews for the same product", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.product.findUnique.mockResolvedValue({ id: "p1" });
    prismaMock.review.findFirst.mockResolvedValue({ id: "existing" });

    const res = await callRoute(route.POST, {
      method: "POST",
      token,
      body: { productId: "p1", rating: 5 },
    });

    assert.equal(res.status, 409);
    assert.match(res.body.error, /already reviewed/i);
  });

  it("creates a verified review enriched with AI analysis", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.product.findUnique.mockResolvedValue({ id: "p1" });
    prismaMock.review.findFirst.mockResolvedValue(null);
    prismaMock.order.findFirst.mockResolvedValue({ id: "o1" });
    prismaMock.review.create.mockResolvedValue({
      id: "r1",
      rating: 5,
      sentiment: "POSITIVE",
      isFake: false,
      fakeScore: 0.02,
    });

    const res = await callRoute(route.POST, {
      method: "POST",
      token,
      body: { productId: "p1", rating: 5, title: "Great", content: "Loved it" },
    });

    assert.equal(res.status, 201);
    assert.equal(res.body.id, "r1");
    assert.equal(res.body.isFlagged, false);
    assert.equal(res.body.aiAnalysis.sentiment, "POSITIVE");
    assert.equal(res.body.aiAnalysis.confidence, 0.98);

    const create = prismaMock.review.create.lastCall()[0];
    assert.equal(create.data.isVerified, true);
    assert.equal(create.data.sentiment, "POSITIVE");
    assert.equal(aiSpies.analyzeSentiment.callCount(), 1);
    assert.equal(aiSpies.detectFakeReview.callCount(), 1);
  });

  it("marks an unverified review when the buyer never ordered", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.product.findUnique.mockResolvedValue({ id: "p1" });
    prismaMock.review.findFirst.mockResolvedValue(null);
    prismaMock.order.findFirst.mockResolvedValue(null);
    prismaMock.review.create.mockResolvedValue({ id: "r2", isFake: false });

    await callRoute(route.POST, {
      method: "POST",
      token,
      body: { productId: "p1", rating: 4, title: "OK", content: "Fine" },
    });

    assert.equal(prismaMock.review.create.lastCall()[0].data.isVerified, false);
  });
});

describe("PUT /api/reviews", () => {
  beforeEach(() => resetAll());

  it("requires authentication", async () => {
    const res = await callRoute(route.PUT, { method: "PUT", body: {} });
    assert.equal(res.status, 401);
  });

  it("requires a reviewId", async () => {
    const token = await authToken(actors.buyer);
    const res = await callRoute(route.PUT, {
      method: "PUT",
      token,
      body: { rating: 4 },
    });

    assert.equal(res.status, 400);
    assert.match(res.body.error, /Review ID is required/i);
  });

  it("returns 404 for an unknown review", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.review.findUnique.mockResolvedValue(null);

    const res = await callRoute(route.PUT, {
      method: "PUT",
      token,
      body: { reviewId: "ghost", rating: 4 },
    });

    assert.equal(res.status, 404);
    assert.match(res.body.error, /Review not found/i);
  });

  it("returns 403 when another buyer tries to update", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.review.findUnique.mockResolvedValue({
      id: "r1",
      userId: "someone-else",
      content: "old",
      sentiment: "POSITIVE",
      sentimentScore: 0.9,
      fakeScore: 0.1,
    });

    const res = await callRoute(route.PUT, {
      method: "PUT",
      token,
      body: { reviewId: "r1", content: "new" },
    });

    assert.equal(res.status, 403);
    assert.match(res.body.error, /Not authorized/i);
    assert.equal(prismaMock.review.update.callCount(), 0);
  });

  it("re-analyses the content when it changes", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.review.findUnique.mockResolvedValue({
      id: "r1",
      userId: actors.buyer.id,
      content: "old",
      sentiment: "POSITIVE",
      sentimentScore: 0.9,
      fakeScore: 0.1,
    });
    prismaMock.review.update.mockResolvedValue({
      id: "r1",
      content: "new",
      isFake: false,
      sentiment: "POSITIVE",
      fakeScore: 0.02,
    });

    const res = await callRoute(route.PUT, {
      method: "PUT",
      token,
      body: { reviewId: "r1", rating: 5, content: "new" },
    });

    assert.equal(res.status, 200);
    assert.equal(res.body.aiAnalysis.sentiment, "POSITIVE");
    assert.equal(res.body.aiAnalysis.confidence, 0.98);
    assert.equal(aiSpies.analyzeSentiment.callCount(), 1);
    assert.equal(aiSpies.detectFakeReview.callCount(), 1);

    const update = prismaMock.review.update.lastCall()[0];
    assert.equal(update.where.id, "r1");
    assert.equal(update.data.content, "new");
    assert.equal(update.data.sentimentScore, 0.98);
  });

  it("skips re-analysis when the content is unchanged", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.review.findUnique.mockResolvedValue({
      id: "r1",
      userId: actors.buyer.id,
      content: "same",
      sentiment: "POSITIVE",
      sentimentScore: 0.9,
      fakeScore: 0.1,
    });
    prismaMock.review.update.mockResolvedValue({ id: "r1", isFake: false });

    await callRoute(route.PUT, {
      method: "PUT",
      token,
      body: { reviewId: "r1", rating: 3, content: "same" },
    });

    assert.equal(aiSpies.analyzeSentiment.callCount(), 0);
    assert.equal(
      prismaMock.review.update.lastCall()[0].data.sentimentScore,
      0.9,
    );
  });

  it("returns 500 when the update fails", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.review.findUnique.mockRejectedValue(new Error("db"));

    const res = await callRoute(route.PUT, {
      method: "PUT",
      token,
      body: { reviewId: "r1", rating: 4 },
    });

    assert.equal(res.status, 500);
    assert.match(res.body.error, /Failed to update review/i);
  });
});

describe("DELETE /api/reviews", () => {
  beforeEach(() => resetAll());

  it("requires authentication", async () => {
    const res = await callRoute(route.DELETE, { method: "DELETE" });
    assert.equal(res.status, 401);
  });

  it("requires a reviewId", async () => {
    const token = await authToken(actors.buyer);
    const res = await callRoute(route.DELETE, { method: "DELETE", token });

    assert.equal(res.status, 400);
    assert.match(res.body.error, /Review ID is required/i);
  });

  it("returns 404 for an unknown review", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.review.findUnique.mockResolvedValue(null);

    const res = await callRoute(route.DELETE, {
      method: "DELETE",
      token,
      query: { reviewId: "ghost" },
    });

    assert.equal(res.status, 404);
  });

  it("returns 403 when another buyer tries to delete", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.review.findUnique.mockResolvedValue({
      id: "r1",
      userId: "someone-else",
    });

    const res = await callRoute(route.DELETE, {
      method: "DELETE",
      token,
      query: { reviewId: "r1" },
    });

    assert.equal(res.status, 403);
    assert.equal(prismaMock.review.delete.callCount(), 0);
  });

  it("lets the review owner delete it", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.review.findUnique.mockResolvedValue({
      id: "r1",
      userId: actors.buyer.id,
    });

    const res = await callRoute(route.DELETE, {
      method: "DELETE",
      token,
      query: { reviewId: "r1" },
    });

    assert.equal(res.status, 200);
    assert.match(res.body.message, /deleted successfully/i);
    assert.equal(prismaMock.review.delete.lastCall()[0].where.id, "r1");
  });

  it("lets an admin delete any review", async () => {
    const token = await authToken(actors.admin);
    prismaMock.review.findUnique.mockResolvedValue({
      id: "r1",
      userId: "someone-else",
    });

    const res = await callRoute(route.DELETE, {
      method: "DELETE",
      token,
      query: { reviewId: "r1" },
    });

    assert.equal(res.status, 200);
  });

  it("returns 500 when the delete fails", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.review.findUnique.mockRejectedValue(new Error("db"));

    const res = await callRoute(route.DELETE, {
      method: "DELETE",
      token,
      query: { reviewId: "r1" },
    });

    assert.equal(res.status, 500);
    assert.match(res.body.error, /Failed to delete review/i);
  });
});

