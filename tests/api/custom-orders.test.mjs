// GET/POST /api/custom-orders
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

const route = await loadRoute("custom-orders");

const sellerFixture = { id: actors.seller.id, role: "SELLER" };

describe("GET /api/custom-orders", () => {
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

  it("defaults to the buyer's own orders", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.customOrder.findMany.mockResolvedValue([{ id: "co1" }]);

    const res = await callRoute(route.GET, { token });

    assert.equal(res.status, 200);
    assert.deepEqual(res.body, [{ id: "co1" }]);

    const args = prismaMock.customOrder.findMany.lastCall()[0];
    assert.deepEqual(args.where, { userId: actors.buyer.id });
    assert.deepEqual(args.orderBy, { createdAt: "desc" });
  });

  it("scopes to the seller when type=seller", async () => {
    const token = await authToken(actors.seller);
    prismaMock.customOrder.findMany.mockResolvedValue([]);

    await callRoute(route.GET, { token, query: { type: "seller" } });

    assert.deepEqual(prismaMock.customOrder.findMany.lastCall()[0].where, {
      sellerId: actors.seller.id,
    });
  });

  it("applies a valid status filter", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.customOrder.findMany.mockResolvedValue([]);

    await callRoute(route.GET, { token, query: { status: "CONFIRMED" } });

    assert.deepEqual(prismaMock.customOrder.findMany.lastCall()[0].where, {
      userId: actors.buyer.id,
      status: "CONFIRMED",
    });
  });

  it("ignores an invalid status filter", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.customOrder.findMany.mockResolvedValue([]);

    await callRoute(route.GET, { token, query: { status: "NOPE" } });

    assert.deepEqual(prismaMock.customOrder.findMany.lastCall()[0].where, {
      userId: actors.buyer.id,
    });
  });

  it("builds AND filters for division, district and search", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.customOrder.findMany.mockResolvedValue([]);

    await callRoute(route.GET, {
      token,
      query: { division: "Dhaka", district: "Gazipur", search: "CUST-ORD" },
    });

    const where = prismaMock.customOrder.findMany.lastCall()[0].where;
    assert.equal(where.AND.length, 3);
    assert.deepEqual(where.AND[0], {
      shippingAddress: { contains: "Dhaka", mode: "insensitive" },
    });
    assert.deepEqual(where.AND[1], {
      shippingAddress: { contains: "Gazipur", mode: "insensitive" },
    });
    assert.ok(Array.isArray(where.AND[2].OR));
  });

  it("returns 500 when the query fails", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.customOrder.findMany.mockRejectedValue(new Error("db"));

    const res = await callRoute(route.GET, { token });

    assert.equal(res.status, 500);
    assert.match(res.body.error, /Failed to fetch custom orders/i);
  });
});

describe("POST /api/custom-orders", () => {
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
      body: { items: [{ name: "Rice" }], sellerId: actors.seller.id },
    });

    assert.equal(res.status, 403);
    assert.match(res.body.error, /Only buyers/i);
  });

  it("requires at least one item", async () => {
    const token = await authToken(actors.buyer);
    const res = await callRoute(route.POST, {
      method: "POST",
      token,
      body: { items: [], sellerId: actors.seller.id },
    });

    assert.equal(res.status, 400);
    assert.match(res.body.error, /Items are required/i);
  });

  it("requires a sellerId", async () => {
    const token = await authToken(actors.buyer);
    const res = await callRoute(route.POST, {
      method: "POST",
      token,
      body: { items: [{ name: "Rice", quantity: 1, price: 50 }] },
    });

    assert.equal(res.status, 400);
    assert.match(res.body.error, /Seller ID is required/i);
  });

  it("rejects an unknown seller", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.user.findFirst.mockResolvedValue(null);

    const res = await callRoute(route.POST, {
      method: "POST",
      token,
      body: {
        items: [{ name: "Rice", quantity: 1, price: 50 }],
        sellerId: "ghost",
      },
    });

    assert.equal(res.status, 400);
    assert.match(res.body.error, /Invalid seller/i);
    assert.equal(prismaMock.customOrder.create.callCount(), 0);
  });

  it("creates the order, computes distance-based shipping and a COD payment", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.user.findFirst.mockResolvedValue(sellerFixture);
    prismaMock.customOrder.create.mockResolvedValue({
      id: "co1",
      orderNumber: "CUST-ORD-1",
      items: [],
    });
    prismaMock.payment.create.mockResolvedValue({ id: "pay1" });

    const res = await callRoute(route.POST, {
      method: "POST",
      token,
      body: {
        items: [{ name: "Rice", quantity: 2, price: 50, unit: "kg" }],
        sellerId: actors.seller.id,
        shippingAddress: "House 1, Dhaka",
        shippingMethod: "standard",
        // ~10 km apart -> 10 * 0.5 = 5 shipping
        buyerLatitude: 23.8103,
        buyerLongitude: 90.4125,
        sellerLatitude: 23.9003,
        sellerLongitude: 90.4125,
      },
    });

    assert.equal(res.status, 201);
    assert.equal(res.body.id, "co1");
    assert.equal(res.body.payment.id, "pay1");

    const create = prismaMock.customOrder.create.lastCall()[0];
    assert.equal(create.data.userId, actors.buyer.id);
    assert.equal(create.data.sellerId, actors.seller.id);
    assert.equal(create.data.subtotal, 100);
    assert.ok(create.data.distance > 9 && create.data.distance < 11);
    assert.ok(create.data.shippingCost > 4.5 && create.data.shippingCost < 5.5);
    assert.match(create.data.orderNumber, /^CUST-ORD-\d+-[A-Z0-9]{8}$/);

    const createdItem = create.data.items.create[0];
    assert.equal(createdItem.customItemName, "Rice");
    assert.equal(createdItem.requestedQuantity, 2);
    assert.equal(createdItem.itemTotal, 100);
    assert.equal(createdItem.status, "REQUESTED");

    const payment = prismaMock.payment.create.lastCall()[0];
    assert.equal(payment.data.customOrderId, "co1");
    assert.equal(payment.data.method, "cod");
    assert.equal(payment.data.status, "PENDING");
    assert.equal(payment.data.amount, create.data.total);
  });

  it("looks up a missing item price from the catalogue", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.user.findFirst.mockResolvedValue(sellerFixture);
    prismaMock.product.findFirst.mockResolvedValue({ price: 30 });
    prismaMock.customOrder.create.mockResolvedValue({ id: "co2", items: [] });

    await callRoute(route.POST, {
      method: "POST",
      token,
      body: {
        items: [{ name: "Dal", quantity: 3 }],
        sellerId: actors.seller.id,
        shippingAddress: "Dhaka",
      },
    });

    const create = prismaMock.customOrder.create.lastCall()[0];
    // The subtotal uses the catalogue price (30 * 3)...
    assert.equal(create.data.subtotal, 90);
    // ...while the stored line item keeps the price supplied in the payload
    // (absent here), which the route normalises to 0.
    assert.equal(create.data.items.create[0].verifiedPrice, 0);
    assert.equal(create.data.items.create[0].requestedQuantity, 3);
  });

  it("defaults distance and shipping to zero without coordinates", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.user.findFirst.mockResolvedValue(sellerFixture);
    prismaMock.customOrder.create.mockResolvedValue({ id: "co3", items: [] });

    await callRoute(route.POST, {
      method: "POST",
      token,
      body: {
        items: [{ name: "Rice", quantity: 1, price: 200 }],
        sellerId: actors.seller.id,
        shippingAddress: "Dhaka",
      },
    });

    const create = prismaMock.customOrder.create.lastCall()[0];
    assert.equal(create.data.distance, 0);
    assert.equal(create.data.shippingCost, 0);
    assert.equal(create.data.total, 200);
  });

  it("returns 500 when persistence fails", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.user.findFirst.mockRejectedValue(new Error("db"));

    const res = await callRoute(route.POST, {
      method: "POST",
      token,
      body: {
        items: [{ name: "Rice", quantity: 1, price: 50 }],
        sellerId: actors.seller.id,
      },
    });

    assert.equal(res.status, 500);
    assert.match(res.body.error, /Failed to create custom order/i);
  });
});

