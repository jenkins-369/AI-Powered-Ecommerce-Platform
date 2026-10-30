// GET/POST/PUT/DELETE /api/cart (cart + wishlist)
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

const route = await loadRoute("cart");

describe("GET /api/cart", () => {
  beforeEach(() => resetAll());

  it("requires authentication", async () => {
    const res = await callRoute(route.GET);
    assert.equal(res.status, 401);
    assert.match(res.body.error, /Authentication required/i);
  });

  it("rejects an invalid token", async () => {
    const res = await callRoute(route.GET, { token: "not-a-real-jwt" });
    assert.equal(res.status, 401);
    assert.match(res.body.error, /Invalid token/i);
  });

  it("returns wishlist rows when type=wishlist", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.wishlist.findMany.mockResolvedValue([{ id: "w1" }]);

    const res = await callRoute(route.GET, { token, query: { type: "wishlist" } });

    assert.equal(res.status, 200);
    assert.deepEqual(res.body, [{ id: "w1" }]);
    const args = prismaMock.wishlist.findMany.lastCall()[0];
    assert.equal(args.where.userId, actors.buyer.id);
  });

  it("creates a cart when none exists and computes totals", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.cart.findUnique.mockResolvedValue(null);
    prismaMock.cart.create.mockResolvedValue({
      id: "cart-1",
      userId: actors.buyer.id,
      items: [
        {
          id: "ci1",
          productId: "p1",
          quantity: 2,
          originalPrice: 100,
          offerPrice: 80,
          finalPrice: 160,
          product: { categoryId: "c1" },
        },
      ],
    });
    prismaMock.product.findMany.mockResolvedValue([{ id: "p9" }]);

    const res = await callRoute(route.GET, { token });

    assert.equal(res.status, 200);
    assert.equal(prismaMock.cart.create.callCount(), 1);
    assert.equal(res.body.totalPrice, 160);
    assert.equal(res.body.discount, 40); // (100-80) * 2
    assert.equal(res.body.finalPrice, 160);
    assert.equal(res.body.items[0].itemTotal, 2);
    assert.deepEqual(res.body.suggestedItems, [{ id: "p9" }]);
  });
});


describe("POST /api/cart", () => {
  beforeEach(() => resetAll());

  it("requires a productId", async () => {
    const token = await authToken(actors.buyer);
    const res = await callRoute(route.POST, {
      method: "POST",
      token,
      body: {},
    });
    assert.equal(res.status, 400);
    assert.match(res.body.error, /Product ID is required/i);
  });

  it("adds a new wishlist entry", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.wishlist.findFirst.mockResolvedValue(null);

    const res = await callRoute(route.POST, {
      method: "POST",
      token,
      body: { productId: "p1", type: "wishlist" },
    });

    assert.equal(res.status, 201);
    assert.match(res.body.message, /Added to wishlist/i);
    assert.equal(prismaMock.wishlist.create.callCount(), 1);
  });

  it("does not duplicate an existing wishlist entry", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.wishlist.findFirst.mockResolvedValue({ id: "w1" });

    const res = await callRoute(route.POST, {
      method: "POST",
      token,
      body: { productId: "p1", type: "wishlist" },
    });

    assert.equal(res.status, 200);
    assert.match(res.body.message, /already in wishlist/i);
    assert.equal(prismaMock.wishlist.create.callCount(), 0);
  });

  it("returns 404 when the product does not exist", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.product.findUnique.mockResolvedValue(null);

    const res = await callRoute(route.POST, {
      method: "POST",
      token,
      body: { productId: "ghost" },
    });

    assert.equal(res.status, 404);
  });

  it("returns 400 when the product is not active", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.product.findUnique.mockResolvedValue({
      id: "p1",
      status: "DELETED",
      price: 10,
    });

    const res = await callRoute(route.POST, {
      method: "POST",
      token,
      body: { productId: "p1" },
    });

    assert.equal(res.status, 400);
    assert.match(res.body.error, /not available/i);
  });

  it("applies an accepted offer price when adding to the cart", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.product.findUnique.mockResolvedValue({
      id: "p1",
      status: "ACTIVE",
      price: 100,
    });
    prismaMock.offer.findFirst.mockResolvedValue({ finalPrice: 75 });
    prismaMock.cart.findUnique.mockResolvedValue({ id: "cart-1" });
    prismaMock.cartItem.findFirst.mockResolvedValue(null);
    prismaMock.userProfile.findUnique.mockResolvedValue({
      browsingHistory: [],
    });

    const res = await callRoute(route.POST, {
      method: "POST",
      token,
      body: { productId: "p1", quantity: 1 },
    });

    assert.equal(res.status, 201);
    const created = prismaMock.cartItem.create.lastCall()[0];
    assert.equal(created.data.offerPrice, 75);
    assert.equal(created.data.finalPrice, 75);
    assert.equal(created.data.originalPrice, 100);

    // Browsing history updated for personalisation.
    assert.equal(prismaMock.userProfile.update.callCount(), 1);
  });

  it("increments quantity when the item is already in the cart", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.product.findUnique.mockResolvedValue({
      id: "p1",
      status: "ACTIVE",
      price: 100,
    });
    prismaMock.offer.findFirst.mockResolvedValue(null);
    prismaMock.cart.findUnique.mockResolvedValue({ id: "cart-1" });
    prismaMock.cartItem.findFirst.mockResolvedValue({
      id: "ci1",
      quantity: 1,
      originalPrice: 100,
    });
    prismaMock.userProfile.findUnique.mockResolvedValue({
      browsingHistory: ["p1"],
    });

    await callRoute(route.POST, {
      method: "POST",
      token,
      body: { productId: "p1", quantity: 2 },
    });

    const updated = prismaMock.cartItem.update.lastCall()[0];
    assert.equal(updated.where.id, "ci1");
    assert.equal(updated.data.quantity, 3);
    // Already-viewed product: no history write.
    assert.equal(prismaMock.userProfile.update.callCount(), 0);
  });
});

describe("PUT /api/cart", () => {
  beforeEach(() => resetAll());

  it("requires authentication", async () => {
    const res = await callRoute(route.PUT, { method: "PUT", body: {} });
    assert.equal(res.status, 401);
  });

  it("validates itemId and quantity", async () => {
    const token = await authToken(actors.buyer);
    const res = await callRoute(route.PUT, {
      method: "PUT",
      token,
      body: { itemId: "ci1" },
    });
    assert.equal(res.status, 400);
    assert.match(res.body.error, /Item ID and quantity/i);
  });

  it("returns 404 for an unknown cart item", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.cartItem.findUnique.mockResolvedValue(null);

    const res = await callRoute(route.PUT, {
      method: "PUT",
      token,
      body: { itemId: "missing", quantity: 2 },
    });

    assert.equal(res.status, 404);
  });

  it("returns 403 when the cart item belongs to another user", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.cartItem.findUnique.mockResolvedValue({
      id: "ci1",
      cart: { userId: "someone-else" },
    });

    const res = await callRoute(route.PUT, {
      method: "PUT",
      token,
      body: { itemId: "ci1", quantity: 2 },
    });

    assert.equal(res.status, 403);
  });

  it("removes the item when quantity is zero", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.cartItem.findUnique.mockResolvedValue({
      id: "ci1",
      quantity: 1,
      cart: { userId: actors.buyer.id },
    });

    const res = await callRoute(route.PUT, {
      method: "PUT",
      token,
      body: { itemId: "ci1", quantity: 0 },
    });

    assert.equal(res.status, 200);
    assert.equal(prismaMock.cartItem.delete.callCount(), 1);
    assert.equal(prismaMock.cartItem.update.callCount(), 0);
  });

  it("updates quantity and recomputes finalPrice", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.cartItem.findUnique.mockResolvedValue({
      id: "ci1",
      originalPrice: 50,
      offerPrice: 40,
      cart: { userId: actors.buyer.id },
    });

    const res = await callRoute(route.PUT, {
      method: "PUT",
      token,
      body: { itemId: "ci1", quantity: 3 },
    });

    assert.equal(res.status, 200);
    const update = prismaMock.cartItem.update.lastCall()[0];
    assert.equal(update.data.quantity, 3);
    assert.equal(update.data.finalPrice, 120); // 40 * 3
  });
});

describe("DELETE /api/cart", () => {
  beforeEach(() => resetAll());

  it("requires authentication", async () => {
    const res = await callRoute(route.DELETE, { method: "DELETE" });
    assert.equal(res.status, 401);
  });

  it("removes a product from the wishlist", async () => {
    const token = await authToken(actors.buyer);

    const res = await callRoute(route.DELETE, {
      method: "DELETE",
      token,
      query: { type: "wishlist", productId: "p1" },
    });

    assert.equal(res.status, 200);
    assert.match(res.body.message, /Removed from wishlist/i);
    const args = prismaMock.wishlist.deleteMany.lastCall()[0];
    assert.deepEqual(args.where, {
      userId: actors.buyer.id,
      productId: "p1",
    });
  });

  it("clears the whole cart when clearAll=true", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.cart.findUnique.mockResolvedValue({ id: "cart-1" });

    const res = await callRoute(route.DELETE, {
      method: "DELETE",
      token,
      query: { clearAll: "true" },
    });

    assert.equal(res.status, 200);
    assert.equal(prismaMock.cartItem.deleteMany.callCount(), 1);
    assert.deepEqual(prismaMock.cartItem.deleteMany.lastCall()[0].where, {
      cartId: "cart-1",
    });
  });

  it("returns 404 when deleting an unknown cart item", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.cartItem.findUnique.mockResolvedValue(null);

    const res = await callRoute(route.DELETE, {
      method: "DELETE",
      token,
      query: { itemId: "missing" },
    });

    assert.equal(res.status, 404);
  });

  it("returns 403 when deleting another user's cart item", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.cartItem.findUnique.mockResolvedValue({
      id: "ci1",
      cart: { userId: "other" },
    });

    const res = await callRoute(route.DELETE, {
      method: "DELETE",
      token,
      query: { itemId: "ci1" },
    });

    assert.equal(res.status, 403);
  });
});

