// GET/POST/PUT/DELETE /api/payments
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

const route = await loadRoute("payments");

const orderFixture = {
  id: "o1",
  userId: actors.buyer.id,
  total: 100,
  user: { id: actors.buyer.id, createdAt: new Date(), profile: {} },
};

describe("GET /api/payments", () => {
  beforeEach(() => resetAll());

  it("requires authentication", async () => {
    const res = await callRoute(route.GET);
    assert.equal(res.status, 401);
  });

  it("scopes buyers to their own payments", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.payment.findMany.mockResolvedValue([]);
    prismaMock.payment.count.mockResolvedValue(0);

    const res = await callRoute(route.GET, { token });

    assert.equal(res.status, 200);
    assert.deepEqual(res.body.payments, []);
    assert.deepEqual(prismaMock.payment.findMany.lastCall()[0].where, {
      userId: actors.buyer.id,
    });
  });

  it("lets admins see every payment", async () => {
    const token = await authToken(actors.admin);
    prismaMock.payment.findMany.mockResolvedValue([]);
    prismaMock.payment.count.mockResolvedValue(0);

    await callRoute(route.GET, { token });

    assert.deepEqual(prismaMock.payment.findMany.lastCall()[0].where, {});
  });

  it("scopes sellers to payments for their products or custom orders", async () => {
    const token = await authToken(actors.seller);
    prismaMock.product.findMany.mockResolvedValue([{ id: "p1" }]);
    prismaMock.payment.findMany.mockResolvedValue([]);
    prismaMock.payment.count.mockResolvedValue(0);

    await callRoute(route.GET, { token });

    const where = prismaMock.payment.findMany.lastCall()[0].where;
    assert.equal(where.OR[0].order.items.some.productId.in[0], "p1");
    assert.equal(where.OR[1].customOrder.sellerId, actors.seller.id);
  });

  it("applies status and search filters via AND", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.payment.findMany.mockResolvedValue([]);
    prismaMock.payment.count.mockResolvedValue(0);

    await callRoute(route.GET, {
      token,
      query: { status: "PENDING", search: "bkash" },
    });

    const where = prismaMock.payment.findMany.lastCall()[0].where;
    assert.ok(Array.isArray(where.AND));
    assert.equal(where.AND.length, 3);
    assert.deepEqual(where.AND[1], { status: "PENDING" });
    assert.ok(Array.isArray(where.AND[2].OR));
  });
});


describe("POST /api/payments", () => {
  beforeEach(() => resetAll());

  it("requires authentication", async () => {
    const res = await callRoute(route.POST, { method: "POST", body: {} });
    assert.equal(res.status, 401);
  });

  it("validates required fields", async () => {
    const token = await authToken(actors.buyer);
    const res = await callRoute(route.POST, {
      method: "POST",
      token,
      body: { orderId: "o1" },
    });
    assert.equal(res.status, 400);
    assert.match(res.body.error, /Order ID, amount, and method/i);
  });

  it("requires transaction details for bKash", async () => {
    const token = await authToken(actors.buyer);
    const res = await callRoute(route.POST, {
      method: "POST",
      token,
      body: { orderId: "o1", amount: 100, method: "bkash" },
    });
    assert.equal(res.status, 400);
    assert.match(res.body.error, /Transaction ID and mobile number/i);
  });

  it("returns 404 when the order does not exist", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.order.findUnique.mockResolvedValue(null);

    const res = await callRoute(route.POST, {
      method: "POST",
      token,
      body: { orderId: "ghost", amount: 100, method: "cod" },
    });

    assert.equal(res.status, 404);
  });

  it("returns 403 when paying for someone else's order", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.order.findUnique.mockResolvedValue({
      ...orderFixture,
      userId: "other-buyer",
    });

    const res = await callRoute(route.POST, {
      method: "POST",
      token,
      body: { orderId: "o1", amount: 100, method: "cod" },
    });

    assert.equal(res.status, 403);
    assert.match(res.body.error, /Not authorized/i);
  });

  it("rejects an amount that does not match the order total", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.order.findUnique.mockResolvedValue(orderFixture);

    const res = await callRoute(route.POST, {
      method: "POST",
      token,
      body: { orderId: "o1", amount: 5, method: "cod" },
    });

    assert.equal(res.status, 400);
    assert.match(res.body.error, /does not match order total/i);
  });

  it("creates a pending payment when fraud detection passes", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.order.findUnique.mockResolvedValue(orderFixture);
    prismaMock.payment.count.mockResolvedValue(0);
    prismaMock.payment.create.mockResolvedValue({
      id: "pay-1",
      status: "PENDING",
    });

    const res = await callRoute(route.POST, {
      method: "POST",
      token,
      body: { orderId: "o1", amount: 100, method: "cod" },
    });

    assert.equal(res.status, 201);
    assert.equal(res.body.id, "pay-1");
    assert.equal(aiSpies.detectFraud.callCount(), 1);

    const create = prismaMock.payment.create.lastCall()[0];
    assert.equal(create.data.status, "PENDING");
    assert.equal(create.data.currency, "BDT");
    assert.equal(create.data.isFlagged, false);
    assert.equal(create.data.orderId, "o1");
  });

  it("returns 202 and flags the payment when fraud detection trips", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.order.findUnique.mockResolvedValue(orderFixture);
    prismaMock.payment.count.mockResolvedValue(9);
    aiSpies.detectFraud.mockResolvedValue({
      isFlagged: true,
      riskScore: 0.8,
      flags: ["High frequency of recent transactions"],
      recommendation: "REVIEW_MANUALLY",
    });
    prismaMock.payment.create.mockResolvedValue({
      id: "pay-2",
      status: "FLAGGED",
    });

    const res = await callRoute(route.POST, {
      method: "POST",
      token,
      body: { orderId: "o1", amount: 100, method: "cod" },
    });

    assert.equal(res.status, 202);
    assert.match(res.body.message, /flagged for review/i);
    const create = prismaMock.payment.create.lastCall()[0];
    assert.equal(create.data.status, "FLAGGED");
    assert.equal(create.data.isFlagged, true);
    assert.equal(
      create.data.flagReason,
      "High frequency of recent transactions",
    );
  });

describe("PUT /api/payments", () => {
  beforeEach(() => resetAll());

  it("requires authentication", async () => {
    const res = await callRoute(route.PUT, { method: "PUT", body: {} });
    assert.equal(res.status, 401);
  });

  it("validates the payment id", async () => {
    const token = await authToken(actors.admin);
    const res = await callRoute(route.PUT, {
      method: "PUT",
      token,
      body: { action: "refund" },
    });
    assert.equal(res.status, 400);
    assert.match(res.body.error, /Payment ID is required/i);
  });

  it("returns 404 for an unknown payment", async () => {
    const token = await authToken(actors.admin);
    prismaMock.payment.findUnique.mockResolvedValue(null);

    const res = await callRoute(route.PUT, {
      method: "PUT",
      token,
      body: { paymentId: "ghost", action: "refund" },
    });

    assert.equal(res.status, 404);
  });

  it("returns 403 when a buyer tries to update a payment", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.payment.findUnique.mockResolvedValue({
      id: "pay-1",
      status: "PENDING",
      order: { items: [] },
    });

    const res = await callRoute(route.PUT, {
      method: "PUT",
      token,
      body: { paymentId: "pay-1", action: "refund" },
    });

    assert.equal(res.status, 403);
    assert.match(res.body.error, /Not authorized/i);
  });

  it("refuses to refund a payment that is not completed", async () => {
    const token = await authToken(actors.admin);
    prismaMock.payment.findUnique.mockResolvedValue({
      id: "pay-1",
      status: "PENDING",
      order: { items: [] },
    });

    const res = await callRoute(route.PUT, {
      method: "PUT",
      token,
      body: { paymentId: "pay-1", action: "refund" },
    });

    assert.equal(res.status, 400);
    assert.match(res.body.error, /Can only refund completed payments/i);
  });

  it("approves a flagged payment and confirms the order", async () => {
    const token = await authToken(actors.admin);
    prismaMock.payment.findUnique.mockResolvedValue({
      id: "pay-1",
      status: "FLAGGED",
      orderId: "o1",
      order: { items: [] },
    });
    prismaMock.payment.update.mockResolvedValue({
      id: "pay-1",
      status: "COMPLETED",
    });

    const res = await callRoute(route.PUT, {
      method: "PUT",
      token,
      body: { paymentId: "pay-1", action: "approve" },
    });

    assert.equal(res.status, 200);
    const update = prismaMock.payment.update.lastCall()[0];
    assert.equal(update.data.status, "COMPLETED");
    assert.equal(update.data.isFlagged, false);
    assert.equal(update.data.flagReason, null);
    assert.equal(prismaMock.order.update.callCount(), 1);
    assert.equal(prismaMock.order.update.lastCall()[0].data.status, "CONFIRMED");
  });

  it("rejects an invalid status value", async () => {
    const token = await authToken(actors.admin);
    prismaMock.payment.findUnique.mockResolvedValue({
      id: "pay-1",
      status: "PENDING",
      order: { items: [] },
    });

    const res = await callRoute(route.PUT, {
      method: "PUT",
      token,
      body: { paymentId: "pay-1", status: "WAT" },
    });

    assert.equal(res.status, 400);
    assert.match(res.body.error, /Invalid status/i);
  });
});

describe("DELETE /api/payments", () => {
  beforeEach(() => resetAll());

  it("requires authentication", async () => {
    const res = await callRoute(route.DELETE, { method: "DELETE" });
    assert.equal(res.status, 401);
  });

  it("requires a paymentId", async () => {
    const token = await authToken(actors.admin);
    const res = await callRoute(route.DELETE, { method: "DELETE", token });
    assert.equal(res.status, 400);
    assert.match(res.body.error, /Payment ID is required/i);
  });

  it("returns 404 for an unknown payment", async () => {
    const token = await authToken(actors.admin);
    prismaMock.payment.findUnique.mockResolvedValue(null);

    const res = await callRoute(route.DELETE, {
      method: "DELETE",
      token,
      query: { paymentId: "ghost" },
    });

    assert.equal(res.status, 404);
  });

  it("returns 403 when the seller does not own the product", async () => {
    const token = await authToken(actors.seller);
    prismaMock.payment.findUnique.mockResolvedValue({
      id: "pay-1",
      order: { items: [{ productId: "p9" }] },
    });
    prismaMock.product.findMany.mockResolvedValue([{ id: "p1" }]);

    const res = await callRoute(route.DELETE, {
      method: "DELETE",
      token,
      query: { paymentId: "pay-1" },
    });

    assert.equal(res.status, 403);
  });

  it("lets an admin delete any payment", async () => {
    const token = await authToken(actors.admin);
    prismaMock.payment.findUnique.mockResolvedValue({
      id: "pay-1",
      order: { items: [] },
    });

    const res = await callRoute(route.DELETE, {
      method: "DELETE",
      token,
      query: { paymentId: "pay-1" },
    });

    assert.equal(res.status, 200);
    assert.match(res.body.message, /deleted successfully/i);
    assert.equal(prismaMock.payment.delete.callCount(), 1);
  });
});

});
