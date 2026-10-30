// GET/POST/PUT /api/orders and GET/PUT/DELETE /api/orders/[id]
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

const route = await loadRoute("orders");
const itemRoute = await loadRoute("orders/[id]");

const cartFixture = {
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
      product: {
        id: "p1",
        name: "Rice",
        stock: 10,
        sellerId: "seller-1",
      },
    },
  ],
};

describe("GET /api/orders", () => {
  beforeEach(() => resetAll());

  it("requires authentication", async () => {
    const res = await callRoute(route.GET);
    assert.equal(res.status, 401);
  });

  it("defaults to the buyer's own orders", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.order.findMany.mockResolvedValue([{ id: "o1" }]);

    const res = await callRoute(route.GET, { token });

    assert.equal(res.status, 200);
    assert.deepEqual(res.body, [{ id: "o1" }]);
    assert.deepEqual(prismaMock.order.findMany.lastCall()[0].where, {
      userId: actors.buyer.id,
    });
  });

  it("returns nothing for a seller with no products", async () => {
    const token = await authToken(actors.seller);
    prismaMock.product.findMany.mockResolvedValue([]);
    prismaMock.order.findMany.mockResolvedValue([]);

    await callRoute(route.GET, { token, query: { type: "seller" } });

    assert.deepEqual(prismaMock.order.findMany.lastCall()[0].where, {
      id: "none",
    });
  });

  it("scopes seller orders to their own products", async () => {
    const token = await authToken(actors.seller);
    prismaMock.product.findMany.mockResolvedValue([{ id: "p1" }, { id: "p2" }]);
    prismaMock.order.findMany.mockResolvedValue([]);

    await callRoute(route.GET, { token, query: { type: "seller" } });

    const where = prismaMock.order.findMany.lastCall()[0].where;
    assert.deepEqual(where.items.some.productId, { in: ["p1", "p2"] });
  });

  it("applies status, division, district and search filters", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.order.findMany.mockResolvedValue([]);

    await callRoute(route.GET, {
      token,
      query: {
        status: "SHIPPED",
        division: "Dhaka",
        district: "Gazipur",
        search: "ORD-123",
      },
    });

    const where = prismaMock.order.findMany.lastCall()[0].where;
    assert.equal(where.status, "SHIPPED");
    // division + district + free-text search -> three AND clauses
    assert.equal(where.AND.length, 3);
    assert.deepEqual(where.AND[0], {
      shippingAddress: { contains: "Dhaka", mode: "insensitive" },
    });
    assert.ok(Array.isArray(where.AND[2].OR));
  });

  it("returns 500 when the query fails", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.order.findMany.mockRejectedValue(new Error("db"));

    const res = await callRoute(route.GET, { token });
    assert.equal(res.status, 500);
    assert.match(res.body.error, /Failed to fetch orders/i);
  });
});

describe("POST /api/orders", () => {
  beforeEach(() => resetAll());

  it("requires authentication", async () => {
    const res = await callRoute(route.POST, { method: "POST", body: {} });
    assert.equal(res.status, 401);
  });

  it("rejects non-buyers with 403", async () => {
    const token = await authToken(actors.seller);
    const res = await callRoute(route.POST, {
      method: "POST",
      token,
      body: {},
    });
    assert.equal(res.status, 403);
    assert.match(res.body.error, /Only buyers/i);
  });

  it("returns 400 when the cart is empty", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.cart.findUnique.mockResolvedValue({ id: "cart-1", items: [] });

    const res = await callRoute(route.POST, {
      method: "POST",
      token,
      body: { shippingAddress: "Dhaka" },
    });

    assert.equal(res.status, 400);
    assert.match(res.body.error, /Cart is empty/i);
  });

  it("returns 400 when stock is insufficient", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.cart.findUnique.mockResolvedValue({
      id: "cart-1",
      items: [
        {
          productId: "p1",
          quantity: 5,
          originalPrice: 100,
          finalPrice: 500,
          product: { id: "p1", name: "Rice", stock: 1, sellerId: "s1" },
        },
      ],
    });

    const res = await callRoute(route.POST, {
      method: "POST",
      token,
      body: { shippingAddress: "Dhaka" },
    });

    assert.equal(res.status, 400);
    assert.match(res.body.error, /Insufficient stock for Rice/i);
  });

  it("creates the order, decrements stock and clears the cart", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.cart.findUnique.mockResolvedValue(cartFixture);
    prismaMock.userProfile.findUnique.mockResolvedValue(null);
    prismaMock.$transaction.mockImplementation(async (fn) => {
      const tx = {
        order: {
          create: async (args) => ({ id: "order-1", ...args.data }),
        },
        product: { update: async () => ({}) },
        cartItem: { deleteMany: async () => ({ count: 1 }) },
        userProfile: {
          findUnique: async () => ({ purchaseHistory: [] }),
          update: async () => ({}),
        },
      };
      return fn(tx);
    });

    const res = await callRoute(route.POST, {
      method: "POST",
      token,
      body: {
        shippingAddress: "12 Road, Dhaka",
        shipDivision: "Dhaka",
        shipDistrict: "Dhaka",
        shippingMethod: "express",
      },
    });

    assert.equal(res.status, 201);
    assert.equal(res.body.id, "order-1");
    assert.match(res.body.orderNumber, /^ORD-/);

    // Subtotal = 160 (finalPrice 160 * qty 1 in fixture terms) and no distance.
    assert.equal(res.body.subtotal, 320);
    assert.equal(res.body.discount, 40);
    assert.equal(res.body.shippingCost, 0);

    assert.equal(aiSpies.predictDeliveryTime.callCount(), 1);
    assert.equal(prismaMock.$transaction.callCount(), 1);
  });

  it("returns 500 when the transaction fails", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.cart.findUnique.mockResolvedValue(cartFixture);
    prismaMock.userProfile.findUnique.mockResolvedValue(null);
    prismaMock.$transaction.mockRejectedValue(new Error("tx failed"));

    const res = await callRoute(route.POST, {
      method: "POST",
      token,
      body: { shippingAddress: "Dhaka" },
    });

    assert.equal(res.status, 500);
    assert.match(res.body.error, /Failed to create order/i);
  });
});

describe("PUT /api/orders", () => {
  beforeEach(() => resetAll());

  it("requires authentication", async () => {
    const res = await callRoute(route.PUT, { method: "PUT", body: {} });
    assert.equal(res.status, 401);
  });

  it("returns 404 for an unknown order", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.order.findUnique.mockResolvedValue(null);

    const res = await callRoute(route.PUT, {
      method: "PUT",
      token,
      body: { orderId: "missing", action: "cancel" },
    });

    assert.equal(res.status, 404);
  });

  it("returns 400 for an invalid action", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.order.findUnique.mockResolvedValue({
      id: "o1",
      userId: actors.buyer.id,
      status: "PENDING",
    });
    prismaMock.orderItem.findMany.mockResolvedValue([]);

    const res = await callRoute(route.PUT, {
      method: "PUT",
      token,
      body: { orderId: "o1", action: "teleport" },
    });

    assert.equal(res.status, 400);
    assert.match(res.body.error, /Invalid action/i);
  });

  it("forbids a non-owner buyer from cancelling someone else's order", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.order.findUnique.mockResolvedValue({
      id: "o1",
      userId: "another-buyer",
      status: "PENDING",
    });
    prismaMock.orderItem.findMany.mockResolvedValue([]);

    const res = await callRoute(route.PUT, {
      method: "PUT",
      token,
      body: { orderId: "o1", action: "cancel" },
    });

    assert.equal(res.status, 403);
    // A non-owner buyer fails the generic role guard before the
    // cancel-specific "Only buyer or admin" check is reached.
    assert.match(res.body.error, /Not authorized/i);
  });

  it("lets the buyer cancel a pending order and refunds the payment", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.order.findUnique.mockResolvedValue({
      id: "o1",
      userId: actors.buyer.id,
      status: "PENDING",
    });
    prismaMock.orderItem.findMany.mockResolvedValue([]);
    prismaMock.$transaction.mockImplementation(async (fn) =>
      fn({
        orderItem: { findMany: async () => [{ productId: "p1", quantity: 2 }] },
        product: { update: async () => ({}) },
        order: { update: async () => ({}) },
        payment: { updateMany: async () => ({ count: 1 }) },
      }),
    );

    const res = await callRoute(route.PUT, {
      method: "PUT",
      token,
      body: { orderId: "o1", action: "cancel" },
    });

    assert.equal(res.status, 200);
    assert.match(res.body.message, /updated successfully/i);
  });

  it("blocks a seller from shipping an unconfirmed order", async () => {
    const token = await authToken(actors.seller);
    prismaMock.order.findUnique.mockResolvedValue({
      id: "o1",
      userId: "buyer-2",
      status: "PENDING",
    });
    prismaMock.orderItem.findMany.mockResolvedValue([]);

    const res = await callRoute(route.PUT, {
      method: "PUT",
      token,
      body: { orderId: "o1", action: "ship" },
    });

    assert.equal(res.status, 400);
    assert.match(res.body.error, /Can only ship confirmed orders/i);
  });
});

describe("GET /api/orders/[id]", () => {
  beforeEach(() => resetAll());

  it("requires authentication", async () => {
    const res = await callRoute(
      itemRoute.GET,
      { path: "/api/orders/o1" },
      paramsContext({ id: "o1" }),
    );
    assert.equal(res.status, 401);
  });

  it("returns 404 for an unknown order", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.order.findUnique.mockResolvedValue(null);

    const res = await callRoute(
      itemRoute.GET,
      { token },
      paramsContext({ id: "missing" }),
    );

    assert.equal(res.status, 404);
  });

  it("returns the order to its buyer", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.order.findUnique.mockResolvedValue({
      id: "o1",
      userId: actors.buyer.id,
      items: [],
    });
    prismaMock.orderItem.findMany.mockResolvedValue([]);

    const res = await callRoute(
      itemRoute.GET,
      { token },
      paramsContext({ id: "o1" }),
    );

    assert.equal(res.status, 200);
    assert.equal(res.body.id, "o1");
  });

  it("returns 403 for an unrelated buyer", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.order.findUnique.mockResolvedValue({
      id: "o1",
      userId: "other-buyer",
      items: [],
    });
    prismaMock.orderItem.findMany.mockResolvedValue([]);

    const res = await callRoute(
      itemRoute.GET,
      { token },
      paramsContext({ id: "o1" }),
    );

    assert.equal(res.status, 403);
    assert.match(res.body.error, /Not authorized/i);
  });

  it("allows the admin to read any order", async () => {
    const token = await authToken(actors.admin);
    prismaMock.order.findUnique.mockResolvedValue({
      id: "o1",
      userId: "other-buyer",
      items: [],
    });
    prismaMock.orderItem.findMany.mockResolvedValue([]);

    const res = await callRoute(
      itemRoute.GET,
      { token },
      paramsContext({ id: "o1" }),
    );

    assert.equal(res.status, 200);
  });

  it("allows a product seller to read the order", async () => {
    const token = await authToken(actors.seller);
    prismaMock.order.findUnique.mockResolvedValue({
      id: "o1",
      userId: "other-buyer",
      items: [],
    });
    prismaMock.orderItem.findMany.mockResolvedValue([
      { productId: "p1", product: { sellerId: actors.seller.id } },
    ]);

    const res = await callRoute(
      itemRoute.GET,
      { token },
      paramsContext({ id: "o1" }),
    );

    assert.equal(res.status, 200);
  });
});

describe("PUT /api/orders/[id]", () => {
  beforeEach(() => resetAll());

  it("requires authentication", async () => {
    const res = await callRoute(
      itemRoute.PUT,
      { method: "PUT", body: {} },
      paramsContext({ id: "o1" }),
    );
    assert.equal(res.status, 401);
  });

  it("returns 404 for an unknown order", async () => {
    const token = await authToken(actors.admin);
    prismaMock.order.findUnique.mockResolvedValue(null);

    const res = await callRoute(
      itemRoute.PUT,
      { method: "PUT", token, body: { status: "SHIPPED" } },
      paramsContext({ id: "missing" }),
    );

    assert.equal(res.status, 404);
  });

  it("returns 400 when there is nothing to update", async () => {
    const token = await authToken(actors.admin);
    prismaMock.order.findUnique.mockResolvedValue({
      id: "o1",
      userId: "buyer-1",
      items: [],
    });

    const res = await callRoute(
      itemRoute.PUT,
      { method: "PUT", token, body: {} },
      paramsContext({ id: "o1" }),
    );

    assert.equal(res.status, 400);
    assert.match(res.body.error, /No fields to update/i);
  });

  it("updates the order status for an admin", async () => {
    const token = await authToken(actors.admin);
    prismaMock.order.findUnique.mockResolvedValue({
      id: "o1",
      userId: "buyer-1",
      items: [],
    });

    const res = await callRoute(
      itemRoute.PUT,
      { method: "PUT", token, body: { status: "SHIPPED" } },
      paramsContext({ id: "o1" }),
    );

    assert.equal(res.status, 200);
    assert.equal(prismaMock.order.update.callCount(), 1);
    assert.equal(prismaMock.order.update.lastCall()[0].data.status, "SHIPPED");
  });
});

describe("DELETE /api/orders/[id]", () => {
  beforeEach(() => resetAll());

  it("requires authentication", async () => {
    const res = await callRoute(
      itemRoute.DELETE,
      { method: "DELETE" },
      paramsContext({ id: "o1" }),
    );
    assert.equal(res.status, 401);
  });

  it("returns 400 when deleting a non-pending order", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.order.findUnique.mockResolvedValue({
      id: "o1",
      userId: actors.buyer.id,
      status: "DELIVERED",
      items: [],
    });
    prismaMock.orderItem.findMany.mockResolvedValue([]);

    const res = await callRoute(
      itemRoute.DELETE,
      { method: "DELETE", token },
      paramsContext({ id: "o1" }),
    );

    assert.equal(res.status, 400);
    assert.match(res.body.error, /pending or cancelled/i);
  });

  it("deletes a pending order, restoring stock in a transaction", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.order.findUnique.mockResolvedValue({
      id: "o1",
      userId: actors.buyer.id,
      status: "PENDING",
      items: [{ productId: "p1", quantity: 2 }],
    });
    prismaMock.orderItem.findMany.mockResolvedValue([]);
    prismaMock.$transaction.mockImplementation(async (fn) =>
      fn({
        product: { update: async () => ({}) },
        orderItem: { deleteMany: async () => ({ count: 1 }) },
        payment: { deleteMany: async () => ({ count: 1 }) },
        order: { delete: async () => ({}) },
      }),
    );

    const res = await callRoute(
      itemRoute.DELETE,
      { method: "DELETE", token },
      paramsContext({ id: "o1" }),
    );

    assert.equal(res.status, 200);
    assert.match(res.body.message, /deleted successfully/i);
  });
});




