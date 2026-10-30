// GET /api/search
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

const route = await loadRoute("search");

/** Await the fire-and-forget setImmediate used for search-history writes. */
const flushBackground = () => new Promise((resolve) => setTimeout(resolve, 10));

describe("GET /api/search", () => {
  beforeEach(() => resetAll());

  it("is public and returns the catalogue when no query is supplied", async () => {
    prismaMock.product.findMany.mockResolvedValue([
      { id: "p1", name: "Rice", price: 50, reviews: [] },
    ]);
    prismaMock.product.count.mockResolvedValue(1);

    const res = await callRoute(route.GET, { query: { page: 2, limit: 5 } });

    assert.equal(res.status, 200);
    assert.equal(res.body.products.length, 1);
    assert.equal(res.body.products[0].averageRating, 0);
    assert.deepEqual(res.body.pagination, {
      page: 2,
      limit: 5,
      total: 1,
      totalPages: 1,
    });
    // No query -> `aiPowered` is null (false || null from searchParams.get).
    assert.equal(res.body.aiPowered, null);

    const args = prismaMock.product.findMany.lastCall()[0];
    assert.equal(args.skip, 5);
    assert.equal(args.take, 5);
    assert.deepEqual(prismaMock.product.count.lastCall()[0].where, {
      status: "ACTIVE",
      price: { gte: 0 },
    });
  });

  it("returns name suggestions when suggestions=true", async () => {
    prismaMock.product.findMany.mockResolvedValue([{ name: "Basmati Rice" }]);

    const res = await callRoute(route.GET, {
      query: { suggestions: "true", q: "rice" },
    });

    assert.equal(res.status, 200);
    assert.deepEqual(res.body.suggestions, ["Basmati Rice"]);

    const args = prismaMock.product.findMany.lastCall()[0];
    assert.deepEqual(args.select, { name: true });
    assert.equal(args.take, 100);
  });

  it("ranks semantic candidates by embedding similarity", async () => {
    prismaMock.product.findMany.mockResolvedValue([
      {
        id: "p1",
        name: "Unknown",
        price: 10,
        embedding: JSON.stringify([1, 0, 0]),
        reviews: [],
      },
      {
        id: "p2",
        name: "Rice Bag",
        price: 20,
        embedding: null,
        reviews: [],
      },
      {
        id: "p3",
        name: "Cement",
        price: 30,
        embedding: null,
        reviews: [],
      },
    ]);

    const res = await callRoute(route.GET, { query: { q: "rice" } });

    assert.equal(res.status, 200);
    // p2 scores 0.4 (name nudge) > p1 scores 0.1 (dot product); p3 is dropped.
    assert.deepEqual(
      res.body.products.map((p) => p.id),
      ["p2", "p1"],
    );
    assert.equal(res.body.products[0].relevanceScore, 0.4);
    assert.equal(aiSpies.generateEmbedding.callCount(), 1);
    assert.equal(res.body.aiPowered, true);
  });

  it("falls back to a substring search when no embedding is available", async () => {
    aiSpies.generateEmbedding.mockResolvedValue(null);
    prismaMock.product.findMany.mockResolvedValue([
      { id: "p1", name: "Rice", price: 50, reviews: [{ rating: 5 }] },
    ]);

    const res = await callRoute(route.GET, { query: { q: "rice" } });

    assert.equal(res.status, 200);
    assert.equal(res.body.products[0].averageRating, 5);
    const where = prismaMock.product.findMany.lastCall()[0].where;
    assert.ok(Array.isArray(where.OR));
    assert.deepEqual(where.OR[0], {
      name: { contains: "rice", mode: "insensitive" },
    });
  });

  it("applies price, category and negotiable filters", async () => {
    aiSpies.generateEmbedding.mockResolvedValue(null);
    prismaMock.product.findMany.mockResolvedValue([]);

    await callRoute(route.GET, {
      query: {
        q: "rice",
        categoryId: "c1",
        minPrice: "10",
        maxPrice: "99",
        isNegotiable: "true",
      },
    });

    const where = prismaMock.product.findMany.lastCall()[0].where;
    assert.equal(where.categoryId, "c1");
    assert.deepEqual(where.price, { gte: 10, lte: 99 });
    assert.equal(where.isNegotiable, true);
  });

  it("sorts the catalogue by price when requested", async () => {
    prismaMock.product.findMany.mockResolvedValue([
      { id: "p1", name: "A", price: 100, reviews: [] },
      { id: "p2", name: "B", price: 20, reviews: [] },
    ]);
    prismaMock.product.count.mockResolvedValue(2);

    const res = await callRoute(route.GET, { query: { sortBy: "price_asc" } });

    assert.deepEqual(
      res.body.products.map((p) => p.id),
      ["p2", "p1"],
    );
  });

  it("records the query in the search history for an authenticated user", async () => {
    const token = await authToken(actors.buyer);
    aiSpies.generateEmbedding.mockResolvedValue(null);
    prismaMock.product.findMany.mockResolvedValue([]);

    await callRoute(route.GET, { token, query: { q: "rice" } });
    await flushBackground();

    assert.equal(prismaMock.searchHistory.create.callCount(), 1);
    assert.deepEqual(prismaMock.searchHistory.create.lastCall()[0].data, {
      userId: actors.buyer.id,
      query: "rice",
      resultsCount: 0,
    });
  });

  it("does not record history for anonymous searches", async () => {
    aiSpies.generateEmbedding.mockResolvedValue(null);
    prismaMock.product.findMany.mockResolvedValue([]);

    await callRoute(route.GET, { query: { q: "rice" } });
    await flushBackground();

    assert.equal(prismaMock.searchHistory.create.callCount(), 0);
  });

  it("returns 500 when the query fails", async () => {
    prismaMock.product.findMany.mockRejectedValue(new Error("db"));

    const res = await callRoute(route.GET, { query: { q: "rice" } });

    assert.equal(res.status, 500);
    assert.match(res.body.error, /Search failed/i);
  });
});
