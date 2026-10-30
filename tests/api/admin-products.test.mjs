// GET/POST/PUT/DELETE /api/admin/products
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

const route = await loadRoute("admin/products");

/** A product row shaped the way the admin list expects. */
function productFixture(overrides = {}) {
  return {
    id: "p1",
    name: "Rice",
    price: 50,
    reviews: [{ rating: 5 }, { rating: 3 }],
    _count: { offers: 2, cartItems: 4 },
    ...overrides,
  };
}

describe("GET /api/admin/products", () => {
  beforeEach(() => resetAll());

  it("requires authentication", async () => {
    const res = await callRoute(route.GET);

    assert.equal(res.status, 401);
    assert.match(res.body.error, /Authentication required/i);
  });

  it("rejects non-admin roles with 403", async () => {
    const token = await authToken(actors.seller);
    const res = await callRoute(route.GET, { token });

    assert.equal(res.status, 403);
    assert.match(res.body.error, /Admin access required/i);
  });

  it("returns products with computed ratings and counts", async () => {
    const token = await authToken(actors.admin);
    prismaMock.product.findMany.mockResolvedValue([productFixture()]);
    prismaMock.product.count.mockResolvedValue(1);

    const res = await callRoute(route.GET, { token });

    assert.equal(res.status, 200);
    assert.equal(res.body.products[0].averageRating, 4);
    assert.equal(res.body.products[0].reviewCount, 2);
    assert.equal(res.body.products[0].offerCount, 2);
    assert.equal(res.body.products[0].cartCount, 4);
    assert.deepEqual(res.body.pagination, {
      page: 1,
      limit: 20,
      total: 1,
      totalPages: 1,
    });
  });

  it("applies status, seller and category filters with pagination", async () => {
    const token = await authToken(actors.admin);
    prismaMock.product.findMany.mockResolvedValue([]);
    prismaMock.product.count.mockResolvedValue(0);

    await callRoute(route.GET, {
      token,
      query: {
        status: "DELETED",
        sellerId: "seller-1",
        categoryId: "c1",
        page: "3",
        limit: "5",
      },
    });

    const args = prismaMock.product.findMany.lastCall()[0];
    assert.deepEqual(args.where, {
      status: "DELETED",
      sellerId: "seller-1",
      categoryId: "c1",
    });
    assert.equal(args.skip, 10);
    assert.equal(args.take, 5);
    assert.deepEqual(args.orderBy, { createdAt: "desc" });
  });

  it("returns 500 when the query fails", async () => {
    const token = await authToken(actors.admin);
    prismaMock.product.count.mockRejectedValue(new Error("db"));

    const res = await callRoute(route.GET, { token });

    assert.equal(res.status, 500);
    assert.match(res.body.error, /Failed to fetch products/i);
  });
});

describe("PUT /api/admin/products (bulk)", () => {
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
      body: { productIds: ["p1"], action: "delete" },
    });

    assert.equal(res.status, 403);
  });

  it("requires productIds and an action", async () => {
    const token = await authToken(actors.admin);
    const res = await callRoute(route.PUT, {
      method: "PUT",
      token,
      body: { productIds: ["p1"] },
    });

    assert.equal(res.status, 400);
    assert.match(res.body.error, /action are required/i);
  });

  it("requires a status for the updateStatus action", async () => {
    const token = await authToken(actors.admin);
    const res = await callRoute(route.PUT, {
      method: "PUT",
      token,
      body: { productIds: ["p1"], action: "updateStatus", data: {} },
    });

    assert.equal(res.status, 400);
    assert.match(res.body.error, /Status is required/i);
  });

  it("bulk-updates the status", async () => {
    const token = await authToken(actors.admin);

    const res = await callRoute(route.PUT, {
      method: "PUT",
      token,
      body: { productIds: ["p1", "p2"], action: "updateStatus", data: { status: "INACTIVE" } },
    });

    assert.equal(res.status, 200);
    const args = prismaMock.product.updateMany.lastCall()[0];
    assert.deepEqual(args.where, { id: { in: ["p1", "p2"] } });
    assert.deepEqual(args.data, { status: "INACTIVE" });
  });

  it("soft-deletes products via the delete action", async () => {
    const token = await authToken(actors.admin);

    await callRoute(route.PUT, {
      method: "PUT",
      token,
      body: { productIds: ["p1"], action: "delete" },
    });

    assert.deepEqual(prismaMock.product.updateMany.lastCall()[0].data, {
      status: "DELETED",
    });
  });

  it("pushes the featured tag via the feature action", async () => {
    const token = await authToken(actors.admin);

    await callRoute(route.PUT, {
      method: "PUT",
      token,
      body: { productIds: ["p1"], action: "feature" },
    });

    assert.deepEqual(prismaMock.product.updateMany.lastCall()[0].data, {
      tags: { push: "featured" },
    });
  });

  it("rejects an unknown action", async () => {
    const token = await authToken(actors.admin);
    const res = await callRoute(route.PUT, {
      method: "PUT",
      token,
      body: { productIds: ["p1"], action: "explode" },
    });

    assert.equal(res.status, 400);
    assert.match(res.body.error, /Invalid action/i);
  });
});

describe("POST /api/admin/products", () => {
  beforeEach(() => resetAll());

  it("requires authentication", async () => {
    const res = await callRoute(route.POST, { method: "POST", body: {} });
    assert.equal(res.status, 401);
  });

  it("rejects non-admins with 403", async () => {
    const token = await authToken(actors.seller);
    const res = await callRoute(route.POST, {
      method: "POST",
      token,
      body: { name: "Rice", price: 10, categoryId: "c1", sellerId: "s1" },
    });

    assert.equal(res.status, 403);
  });

  it("validates the required fields", async () => {
    const token = await authToken(actors.admin);
    const res = await callRoute(route.POST, {
      method: "POST",
      token,
      body: { name: "Rice" },
    });

    assert.equal(res.status, 400);
    assert.match(res.body.error, /required/i);
  });

  it("returns 404 when the seller is missing", async () => {
    const token = await authToken(actors.admin);
    prismaMock.user.findUnique.mockResolvedValue(null);

    const res = await callRoute(route.POST, {
      method: "POST",
      token,
      body: { name: "Rice", price: 10, categoryId: "c1", sellerId: "ghost" },
    });

    assert.equal(res.status, 404);
    assert.match(res.body.error, /Seller not found/i);
  });

  it("returns 404 when the category is missing", async () => {
    const token = await authToken(actors.admin);
    prismaMock.user.findUnique.mockResolvedValue({ id: "s1" });
    prismaMock.category.findUnique.mockResolvedValue(null);

    const res = await callRoute(route.POST, {
      method: "POST",
      token,
      body: { name: "Rice", price: 10, categoryId: "ghost", sellerId: "s1" },
    });

    assert.equal(res.status, 404);
    assert.match(res.body.error, /Category not found/i);
  });

  it("creates the product with defaults applied", async () => {
    const token = await authToken(actors.admin);
    prismaMock.user.findUnique.mockResolvedValue({ id: "s1" });
    prismaMock.category.findUnique.mockResolvedValue({ id: "c1" });
    prismaMock.product.create.mockResolvedValue({ id: "p1" });

    const res = await callRoute(route.POST, {
      method: "POST",
      token,
      body: { name: "Rice", price: 50, categoryId: "c1", sellerId: "s1" },
    });

    assert.equal(res.status, 201);

    const create = prismaMock.product.create.lastCall()[0];
    assert.equal(create.data.name, "Rice");
    assert.deepEqual(create.data.images, []);
    assert.deepEqual(create.data.tags, []);
    assert.equal(create.data.stock, 0);
    assert.equal(create.data.isNegotiable, false);
    assert.equal(create.data.status, "ACTIVE");
  });
});

describe("DELETE /api/admin/products", () => {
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
      query: { id: "p1" },
    });

    assert.equal(res.status, 403);
  });

  it("requires a product id", async () => {
    const token = await authToken(actors.admin);
    const res = await callRoute(route.DELETE, { method: "DELETE", token });

    assert.equal(res.status, 400);
    assert.match(res.body.error, /Product ID is required/i);
  });

  it("returns 404 for an unknown product", async () => {
    const token = await authToken(actors.admin);
    prismaMock.product.findUnique.mockResolvedValue(null);

    const res = await callRoute(route.DELETE, {
      method: "DELETE",
      token,
      query: { id: "ghost" },
    });

    assert.equal(res.status, 404);
  });

  it("soft-deletes a product that has orders", async () => {
    const token = await authToken(actors.admin);
    prismaMock.product.findUnique.mockResolvedValue({
      id: "p1",
      _count: { orderItems: 3, cartItems: 0 },
    });

    const res = await callRoute(route.DELETE, {
      method: "DELETE",
      token,
      query: { id: "p1" },
    });

    assert.equal(res.status, 200);
    assert.match(res.body.message, /marked as deleted/i);
    assert.equal(prismaMock.product.update.lastCall()[0].data.status, "DELETED");
    assert.equal(prismaMock.product.delete.callCount(), 0);
  });

  it("hard-deletes a product with no orders", async () => {
    const token = await authToken(actors.admin);
    prismaMock.product.findUnique.mockResolvedValue({
      id: "p1",
      _count: { orderItems: 0, cartItems: 5 },
    });

    const res = await callRoute(route.DELETE, {
      method: "DELETE",
      token,
      query: { id: "p1" },
    });

    assert.equal(res.status, 200);
    assert.match(res.body.message, /deleted successfully/i);
    assert.equal(prismaMock.product.delete.lastCall()[0].where.id, "p1");
  });
});
