// GET/PUT/DELETE /api/admin/products/[id]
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

const route = await loadRoute("admin/products/[id]");

const ctx = (id) => paramsContext({ id });

describe("GET /api/admin/products/[id]", () => {
  beforeEach(() => resetAll());

  it("requires authentication", async () => {
    const res = await callRoute(
      route.GET,
      { path: "/api/admin/products/p1" },
      ctx("p1"),
    );

    assert.equal(res.status, 401);
    assert.match(res.body.error, /Authentication required/i);
  });

  it("rejects non-admins with 403", async () => {
    const token = await authToken(actors.seller);
    const res = await callRoute(
      route.GET,
      { path: "/api/admin/products/p1", token },
      ctx("p1"),
    );

    assert.equal(res.status, 403);
  });

  it("returns 404 for an unknown product", async () => {
    const token = await authToken(actors.admin);
    prismaMock.product.findUnique.mockResolvedValue(null);

    const res = await callRoute(
      route.GET,
      { path: "/api/admin/products/ghost", token },
      ctx("ghost"),
    );

    assert.equal(res.status, 404);
    assert.match(res.body.error, /Product not found/i);
  });

  it("returns the product with computed rating and counts", async () => {
    const token = await authToken(actors.admin);
    prismaMock.product.findUnique.mockResolvedValue({
      id: "p1",
      name: "Rice",
      reviews: [{ rating: 5 }, { rating: 4 }],
      _count: { offers: 1, cartItems: 2 },
    });

    const res = await callRoute(
      route.GET,
      { path: "/api/admin/products/p1", token },
      ctx("p1"),
    );

    assert.equal(res.status, 200);
    assert.equal(res.body.averageRating, 4.5);
    assert.equal(res.body.reviewCount, 2);
    assert.equal(res.body.offerCount, 1);
    assert.equal(res.body.cartCount, 2);
  });

  it("returns 500 when the lookup fails", async () => {
    const token = await authToken(actors.admin);
    prismaMock.product.findUnique.mockRejectedValue(new Error("db"));

    const res = await callRoute(
      route.GET,
      { path: "/api/admin/products/p1", token },
      ctx("p1"),
    );

    assert.equal(res.status, 500);
    assert.match(res.body.error, /Failed to fetch product/i);
  });
});

describe("PUT /api/admin/products/[id]", () => {
  beforeEach(() => resetAll());

  it("requires authentication", async () => {
    const res = await callRoute(
      route.PUT,
      { method: "PUT", body: {} },
      ctx("p1"),
    );

    assert.equal(res.status, 401);
  });

  it("rejects non-admins with 403", async () => {
    const token = await authToken(actors.buyer);
    const res = await callRoute(
      route.PUT,
      { method: "PUT", token, body: {} },
      ctx("p1"),
    );

    assert.equal(res.status, 403);
  });

  it("returns 404 for an unknown product", async () => {
    const token = await authToken(actors.admin);
    prismaMock.product.findUnique.mockResolvedValue(null);

    const res = await callRoute(
      route.PUT,
      { method: "PUT", token, body: { price: 10 } },
      ctx("ghost"),
    );

    assert.equal(res.status, 404);
  });

  it("keeps the existing embedding when only non-text fields change", async () => {
    const token = await authToken(actors.admin);
    prismaMock.product.findUnique.mockResolvedValue({
      id: "p1",
      name: "Rice",
      description: "grain",
      tags: ["a"],
      embedding: "old-embedding",
    });
    prismaMock.product.update.mockResolvedValue({ id: "p1" });

    await callRoute(
      route.PUT,
      { method: "PUT", token, body: { price: 99 } },
      ctx("p1"),
    );

    assert.equal(aiSpies.generateEmbedding.callCount(), 0);
    const update = prismaMock.product.update.lastCall()[0];
    assert.equal(update.data.embedding, "old-embedding");
    assert.equal(update.data.price, 99);
  });

  it("regenerates the embedding when the name changes", async () => {
    const token = await authToken(actors.admin);
    prismaMock.product.findUnique.mockResolvedValue({
      id: "p1",
      name: "Old",
      description: "grain",
      tags: ["a"],
      embedding: "old-embedding",
    });
    prismaMock.product.update.mockResolvedValue({ id: "p1", name: "New" });

    const res = await callRoute(
      route.PUT,
      { method: "PUT", token, body: { name: "New" } },
      ctx("p1"),
    );

    assert.equal(res.status, 200);
    assert.equal(aiSpies.generateEmbedding.callCount(), 1);
    const update = prismaMock.product.update.lastCall()[0];
    assert.equal(update.data.embedding, JSON.stringify([0.1, 0.2, 0.3]));

    // The embedding input combines name + description + tags.
    assert.equal(
      aiSpies.generateEmbedding.firstArg(),
      "New grain a",
    );
  });

  it("keeps the old embedding when regeneration returns nothing", async () => {
    const token = await authToken(actors.admin);
    prismaMock.product.findUnique.mockResolvedValue({
      id: "p1",
      name: "Old",
      description: "",
      tags: [],
      embedding: "old-embedding",
    });
    aiSpies.generateEmbedding.mockResolvedValue(null);
    prismaMock.product.update.mockResolvedValue({ id: "p1" });

    await callRoute(
      route.PUT,
      { method: "PUT", token, body: { name: "New" } },
      ctx("p1"),
    );

    assert.equal(
      prismaMock.product.update.lastCall()[0].data.embedding,
      "old-embedding",
    );
  });

  it("returns 500 when the update fails", async () => {
    const token = await authToken(actors.admin);
    prismaMock.product.findUnique.mockRejectedValue(new Error("db"));

    const res = await callRoute(
      route.PUT,
      { method: "PUT", token, body: { price: 1 } },
      ctx("p1"),
    );

    assert.equal(res.status, 500);
    assert.match(res.body.error, /Failed to update product/i);
  });
});

describe("DELETE /api/admin/products/[id]", () => {
  beforeEach(() => resetAll());

  it("requires authentication", async () => {
    const res = await callRoute(route.DELETE, { method: "DELETE" }, ctx("p1"));
    assert.equal(res.status, 401);
  });

  it("rejects non-admins with 403", async () => {
    const token = await authToken(actors.buyer);
    const res = await callRoute(
      route.DELETE,
      { method: "DELETE", token },
      ctx("p1"),
    );

    assert.equal(res.status, 403);
  });

  it("returns 404 for an unknown product", async () => {
    const token = await authToken(actors.admin);
    prismaMock.product.findUnique.mockResolvedValue(null);

    const res = await callRoute(
      route.DELETE,
      { method: "DELETE", token },
      ctx("ghost"),
    );

    assert.equal(res.status, 404);
  });

  it("soft-deletes a product that has orders", async () => {
    const token = await authToken(actors.admin);
    prismaMock.product.findUnique.mockResolvedValue({
      id: "p1",
      _count: { orderItems: 1, cartItems: 0 },
    });

    const res = await callRoute(
      route.DELETE,
      { method: "DELETE", token },
      ctx("p1"),
    );

    assert.equal(res.status, 200);
    assert.match(res.body.message, /marked as deleted/i);
    assert.equal(prismaMock.product.delete.callCount(), 0);
  });

  it("hard-deletes a product with no orders", async () => {
    const token = await authToken(actors.admin);
    prismaMock.product.findUnique.mockResolvedValue({
      id: "p1",
      _count: { orderItems: 0, cartItems: 0 },
    });

    const res = await callRoute(
      route.DELETE,
      { method: "DELETE", token },
      ctx("p1"),
    );

    assert.equal(res.status, 200);
    assert.match(res.body.message, /deleted successfully/i);
    assert.equal(prismaMock.product.delete.lastCall()[0].where.id, "p1");
  });
});
