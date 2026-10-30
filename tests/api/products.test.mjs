// GET/POST /api/products and GET/PUT/DELETE /api/products/[id]
import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";

import {
  loadRoute,
  callRoute,
  paramsContext,
  resetAll,
  prismaMock,
  aiSpies,
  actors,
  authToken,
} from "../helpers/harness.mjs";

const listRoute = await loadRoute("products");
const itemRoute = await loadRoute("products/[id]");

describe("GET /api/products", () => {
  beforeEach(() => resetAll());

  it("returns a paginated list with computed average ratings", async () => {
    prismaMock.product.count.mockResolvedValue(2);
    prismaMock.product.findMany.mockResolvedValue([
      { id: "p1", name: "Rice", price: 50, reviews: [{ rating: 5 }, { rating: 3 }] },
      { id: "p2", name: "Dal", price: 120, reviews: [] },
    ]);

    const res = await callRoute(listRoute.GET, {
      query: { page: 1, limit: 20 },
    });

    assert.equal(res.status, 200);
    assert.equal(res.body.products.length, 2);
    assert.equal(res.body.products[0].averageRating, 4);
    assert.equal(res.body.products[0].reviewCount, 2);
    assert.equal(res.body.products[1].averageRating, 0);
    assert.deepEqual(res.body.pagination, {
      page: 1,
      limit: 20,
      total: 2,
      totalPages: 1,
    });
  });

  it("applies filters, sorting and pagination to the Prisma query", async () => {
    prismaMock.product.count.mockResolvedValue(0);
    prismaMock.product.findMany.mockResolvedValue([]);

    await callRoute(listRoute.GET, {
      query: {
        categoryIds: "c1,c2",
        sellerId: "seller-1",
        minPrice: "10",
        maxPrice: "99",
        isNegotiable: "true",
        productType: "GROCERY",
        isOrganic: "true",
        search: "rice",
        sortBy: "price_asc",
        page: "3",
        limit: "5",
      },
    });

    const args = prismaMock.product.findMany.lastCall()[0];
    assert.equal(args.where.status, "ACTIVE");
    assert.deepEqual(args.where.categoryId, { in: ["c1", "c2"] });
    assert.equal(args.where.sellerId, "seller-1");
    assert.deepEqual(args.where.price, { gte: 10, lte: 99 });
    assert.equal(args.where.isNegotiable, true);
    assert.equal(args.where.productType, "GROCERY");
    assert.equal(args.where.isOrganic, true);
    assert.ok(Array.isArray(args.where.OR));
    assert.deepEqual(args.orderBy, { price: "asc" });
    assert.equal(args.skip, 10);
    assert.equal(args.take, 5);
  });

  it("returns 500 when the database fails", async () => {
    prismaMock.product.count.mockRejectedValue(new Error("db down"));

    const res = await callRoute(listRoute.GET);
    assert.equal(res.status, 500);
    assert.match(res.body.error, /Failed to fetch products/i);
  });
});

describe("POST /api/products", () => {
  beforeEach(() => resetAll());

  it("requires authentication", async () => {
    const res = await callRoute(listRoute.POST, { method: "POST", body: {} });
    assert.equal(res.status, 401);
  });

  it("rejects non-seller roles with 403", async () => {
    const token = await authToken(actors.buyer);
    const res = await callRoute(listRoute.POST, {
      method: "POST",
      token,
      body: { name: "x", price: 1, categoryId: "c1" },
    });
    assert.equal(res.status, 403);
    assert.match(res.body.error, /Only sellers/i);
  });

  it("validates required fields", async () => {
    const token = await authToken(actors.seller);
    const res = await callRoute(listRoute.POST, {
      method: "POST",
      token,
      body: { name: "Rice" },
    });
    assert.equal(res.status, 400);
    assert.match(res.body.error, /required/i);
  });

  it("creates the product with AI-derived negotiable bounds", async () => {
    const token = await authToken(actors.seller);
    prismaMock.product.create.mockResolvedValue({
      id: "p1",
      name: "Rice",
      price: 50,
    });

    const res = await callRoute(listRoute.POST, {
      method: "POST",
      token,
      body: {
        name: "Rice",
        description: "Fresh rice",
        price: 50,
        categoryId: "c1",
        stock: 10,
        tags: ["grain"],
      },
    });

    assert.equal(res.status, 201);
    assert.equal(res.body.id, "p1");

    const createArgs = prismaMock.product.create.lastCall()[0];
    assert.equal(createArgs.data.sellerId, actors.seller.id);
    assert.deepEqual(createArgs.data.tags, ["grain"]);

    assert.equal(aiSpies.suggestNegotiationPrice.callCount(), 1);
    assert.equal(createArgs.data.minAcceptablePrice, 35);
    assert.equal(createArgs.data.maxAcceptablePrice, 47.5);
  });
});

describe("GET /api/products/[id]", () => {
  beforeEach(() => resetAll());

  it("returns 404 for an unknown product", async () => {
    prismaMock.product.findUnique.mockResolvedValue(null);

    const res = await callRoute(
      itemRoute.GET,
      { path: "/api/products/missing" },
      paramsContext({ id: "missing" }),
    );

    assert.equal(res.status, 404);
    assert.match(res.body.error, /not found/i);
  });

  it("returns the product with rating metadata", async () => {
    prismaMock.product.findUnique.mockResolvedValue({
      id: "p1",
      name: "Rice",
      reviews: [{ rating: 4 }, { rating: 5 }],
    });

    const res = await callRoute(
      itemRoute.GET,
      { path: "/api/products/p1" },
      paramsContext({ id: "p1" }),
    );

    assert.equal(res.status, 200);
    assert.equal(res.body.averageRating, 4.5);
    assert.equal(res.body.reviewCount, 2);
  });
});

describe("PUT /api/products/[id]", () => {
  beforeEach(() => resetAll());

  it("requires authentication", async () => {
    const res = await callRoute(
      itemRoute.PUT,
      { method: "PUT", body: {} },
      paramsContext({ id: "p1" }),
    );
    assert.equal(res.status, 401);
  });

  it("returns 404 when the product does not exist", async () => {
    const token = await authToken(actors.seller);
    prismaMock.product.findUnique.mockResolvedValue(null);

    const res = await callRoute(
      itemRoute.PUT,
      { method: "PUT", token, body: { price: 10 } },
      paramsContext({ id: "p1" }),
    );

    assert.equal(res.status, 404);
  });

  it("returns 403 when a different seller tries to update", async () => {
    const token = await authToken(actors.seller);
    prismaMock.product.findUnique.mockResolvedValue({
      id: "p1",
      sellerId: "someone-else",
      embedding: null,
    });

    const res = await callRoute(
      itemRoute.PUT,
      { method: "PUT", token, body: { price: 10 } },
      paramsContext({ id: "p1" }),
    );

    assert.equal(res.status, 403);
    assert.match(res.body.error, /Not authorized/i);
  });

  it("regenerates the embedding when the name changes", async () => {
    const token = await authToken(actors.seller);
    prismaMock.product.findUnique.mockResolvedValue({
      id: "p1",
      sellerId: actors.seller.id,
      name: "Old",
      description: "desc",
      tags: ["a"],
      embedding: "old-embedding",
    });
    prismaMock.product.update.mockResolvedValue({ id: "p1", name: "New" });

    const res = await callRoute(
      itemRoute.PUT,
      { method: "PUT", token, body: { name: "New" } },
      paramsContext({ id: "p1" }),
    );

    assert.equal(res.status, 200);
    assert.equal(aiSpies.generateEmbedding.callCount(), 1);
    const update = prismaMock.product.update.lastCall()[0];
    assert.equal(update.data.embedding, JSON.stringify([0.1, 0.2, 0.3]));
  });
});

describe("DELETE /api/products/[id]", () => {
  beforeEach(() => resetAll());

  it("soft-deletes the product for its owner", async () => {
    const token = await authToken(actors.seller);
    prismaMock.product.findUnique.mockResolvedValue({
      id: "p1",
      sellerId: actors.seller.id,
    });

    const res = await callRoute(
      itemRoute.DELETE,
      { method: "DELETE", token },
      paramsContext({ id: "p1" }),
    );

    assert.equal(res.status, 200);
    const update = prismaMock.product.update.lastCall()[0];
    assert.equal(update.data.status, "DELETED");
    assert.equal(prismaMock.product.delete.callCount(), 0);
  });

  it("returns 403 for an unrelated buyer", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.product.findUnique.mockResolvedValue({
      id: "p1",
      sellerId: actors.seller.id,
    });

    const res = await callRoute(
      itemRoute.DELETE,
      { method: "DELETE", token },
      paramsContext({ id: "p1" }),
    );

    assert.equal(res.status, 403);
  });
});

