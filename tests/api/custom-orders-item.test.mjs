// GET/PUT/DELETE /api/custom-orders/[id]
import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";

import {
  loadRoute,
  callRoute,
  paramsContext,
  resetAll,
  prismaMock,
  actors,
  authToken,
} from "../helpers/harness.mjs";

const route = await loadRoute("custom-orders/[id]");

const orderFixture = {
  id: "co1",
  userId: actors.buyer.id,
  sellerId: actors.seller.id,
  status: "PENDING",
  items: [],
};

describe("GET /api/custom-orders/[id]", () => {
  beforeEach(() => resetAll());

  it("requires authentication", async () => {
    const res = await callRoute(
      route.GET,
      { path: "/api/custom-orders/co1" },
      paramsContext({ id: "co1" }),
    );

    assert.equal(res.status, 401);
    assert.match(res.body.error, /Authentication required/i);
  });

  it("rejects an invalid token", async () => {
    const res = await callRoute(
      route.GET,
      { path: "/api/custom-orders/co1", token: "bad" },
      paramsContext({ id: "co1" }),
    );

    assert.equal(res.status, 401);
    assert.match(res.body.error, /Invalid token/i);
  });

  it("returns 404 for an unknown order", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.customOrder.findUnique.mockResolvedValue(null);

    const res = await callRoute(
      route.GET,
      { path: "/api/custom-orders/missing", token },
      paramsContext({ id: "missing" }),
    );

    assert.equal(res.status, 404);
    assert.match(res.body.error, /not found/i);
  });

  it("returns 403 for an unrelated user", async () => {
    const token = await authToken({ id: "stranger", role: "BUYER" });
    prismaMock.customOrder.findUnique.mockResolvedValue(orderFixture);

    const res = await callRoute(
      route.GET,
      { path: "/api/custom-orders/co1", token },
      paramsContext({ id: "co1" }),
    );

    assert.equal(res.status, 403);
    assert.match(res.body.error, /Not authorized/i);
  });

  it("returns the order for its buyer", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.customOrder.findUnique.mockResolvedValue(orderFixture);

    const res = await callRoute(
      route.GET,
      { path: "/api/custom-orders/co1", token },
      paramsContext({ id: "co1" }),
    );

    assert.equal(res.status, 200);
    assert.equal(res.body.id, "co1");
    assert.equal(prismaMock.customOrder.findUnique.lastCall()[0].where.id, "co1");
  });

  it("returns the order for its seller and for an admin", async () => {
    for (const actor of [actors.seller, actors.admin]) {
      resetAll();
      const token = await authToken(actor);
      prismaMock.customOrder.findUnique.mockResolvedValue(orderFixture);

      const res = await callRoute(
        route.GET,
        { path: "/api/custom-orders/co1", token },
        paramsContext({ id: "co1" }),
      );

      assert.equal(res.status, 200, `expected 200 for ${actor.role}`);
    }
  });

  it("returns 500 when the lookup fails", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.customOrder.findUnique.mockRejectedValue(new Error("db"));

    const res = await callRoute(
      route.GET,
      { path: "/api/custom-orders/co1", token },
      paramsContext({ id: "co1" }),
    );

    assert.equal(res.status, 500);
    assert.match(res.body.error, /Failed to fetch custom order/i);
  });
});

describe("PUT /api/custom-orders/[id]", () => {
  beforeEach(() => resetAll());

  it("requires authentication", async () => {
    const res = await callRoute(
      route.PUT,
      { method: "PUT", body: {} },
      paramsContext({ id: "co1" }),
    );

    assert.equal(res.status, 401);
  });

  it("returns 404 for an unknown order", async () => {
    const token = await authToken(actors.seller);
    prismaMock.customOrder.findUnique.mockResolvedValue(null);

    const res = await callRoute(
      route.PUT,
      { method: "PUT", token, body: { status: "CONFIRMED" } },
      paramsContext({ id: "ghost" }),
    );

    assert.equal(res.status, 404);
  });

  it("lets a seller update order-level fields", async () => {
    const token = await authToken(actors.seller);
    prismaMock.customOrder.findUnique.mockResolvedValue(orderFixture);
    const res = await callRoute(
      route.PUT,
      {
        method: "PUT",
        token,
        body: { shippingAddress: "New address", notes: "Handle with care" },
      },
      paramsContext({ id: "co1" }),
    );

    assert.equal(res.status, 200);
    assert.match(res.body.message, /updated successfully/i);

    const update = prismaMock.customOrder.update.lastCall()[0];
    assert.equal(update.where.id, "co1");
    assert.equal(update.data.shippingAddress, "New address");
    assert.equal(update.data.notes, "Handle with care");
  });

  it("rejects an invalid status on a field update", async () => {
    const token = await authToken(actors.seller);
    prismaMock.customOrder.findUnique.mockResolvedValue(orderFixture);

    const res = await callRoute(
      route.PUT,
      { method: "PUT", token, body: { status: "NOPE" } },
      paramsContext({ id: "co1" }),
    );

    assert.equal(res.status, 400);
    assert.match(res.body.error, /Invalid status/i);
  });

  it("lets an admin set a valid status directly", async () => {
    const token = await authToken(actors.admin);
    prismaMock.customOrder.findUnique.mockResolvedValue(orderFixture);

    const res = await callRoute(
      route.PUT,
      { method: "PUT", token, body: { status: "SHIPPED" } },
      paramsContext({ id: "co1" }),
    );

    assert.equal(res.status, 200);
    assert.equal(
      prismaMock.customOrder.update.lastCall()[0].data.status,
      "SHIPPED",
    );
  });

  it("returns 403 when a buyer tries to verify items", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.customOrder.findUnique.mockResolvedValue(orderFixture);

    const res = await callRoute(
      route.PUT,
      { method: "PUT", token, body: { action: "verify", items: [] } },
      paramsContext({ id: "co1" }),
    );

    assert.equal(res.status, 403);
    assert.match(res.body.error, /Only seller or admin/i);
  });
});

describe("PUT /api/custom-orders/[id] verify action", () => {
  beforeEach(() => resetAll());

  it("verifies items, recalculates totals and defaults to VERIFIED", async () => {
    const token = await authToken(actors.seller);
    prismaMock.customOrder.findUnique.mockResolvedValue({
      ...orderFixture,
      seller: { id: actors.seller.id },
    });

    const res = await callRoute(
      route.PUT,
      {
        method: "PUT",
        token,
        body: {
          action: "verify",
          items: [
            {
              id: "ci1",
              verifiedQuantity: 2,
              verifiedPrice: 40,
              status: "AVAILABLE",
            },
          ],
        },
      },
      paramsContext({ id: "co1" }),
    );

    assert.equal(res.status, 200);
    assert.match(res.body.message, /verified successfully/i);

    // Totals are written through the transaction-scoped client.
    const update = prismaMock.customOrder.update.lastCall()[0];
    assert.equal(update.data.status, "VERIFIED");
    assert.equal(update.data.subtotal, 80);
    assert.equal(update.data.shippingCost, 4); // 5% default of 80
    assert.equal(update.data.total, 84);

    const itemUpdate = prismaMock.customOrderItem.update.lastCall()[0];
    assert.equal(itemUpdate.where.id, "ci1");
    assert.equal(itemUpdate.data.verifiedQuantity, 2);
    assert.equal(itemUpdate.data.itemTotal, 80);
  });

  it("honours an explicit valid status while verifying", async () => {
    const token = await authToken(actors.seller);
    prismaMock.customOrder.findUnique.mockResolvedValue(orderFixture);

    await callRoute(
      route.PUT,
      {
        method: "PUT",
        token,
        body: {
          action: "verify",
          status: "CONFIRMED",
          items: [{ id: "ci1", verifiedQuantity: 1, verifiedPrice: 10 }],
        },
      },
      paramsContext({ id: "co1" }),
    );

    assert.equal(
      prismaMock.customOrder.update.lastCall()[0].data.status,
      "CONFIRMED",
    );
  });

  it("returns 400 for an unsupported action", async () => {
    const token = await authToken(actors.seller);
    prismaMock.customOrder.findUnique.mockResolvedValue(orderFixture);

    const res = await callRoute(
      route.PUT,
      { method: "PUT", token, body: { action: "explode" } },
      paramsContext({ id: "co1" }),
    );

    assert.equal(res.status, 400);
    assert.match(res.body.error, /Invalid action/i);
  });

  it("returns 500 when the update fails", async () => {
    const token = await authToken(actors.seller);
    prismaMock.customOrder.findUnique.mockRejectedValue(new Error("db"));

    const res = await callRoute(
      route.PUT,
      { method: "PUT", token, body: { status: "CONFIRMED" } },
      paramsContext({ id: "co1" }),
    );

    assert.equal(res.status, 500);
    assert.match(res.body.error, /Failed to update custom order/i);
  });
});


describe("DELETE /api/custom-orders/[id]", () => {
  beforeEach(() => resetAll());

  it("requires authentication", async () => {
    const res = await callRoute(
      route.DELETE,
      { method: "DELETE" },
      paramsContext({ id: "co1" }),
    );

    assert.equal(res.status, 401);
  });

  it("returns 404 for an unknown order", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.customOrder.findUnique.mockResolvedValue(null);

    const res = await callRoute(
      route.DELETE,
      { method: "DELETE", token },
      paramsContext({ id: "ghost" }),
    );

    assert.equal(res.status, 404);
  });

  it("returns 403 for an unrelated user", async () => {
    const token = await authToken({ id: "stranger", role: "BUYER" });
    prismaMock.customOrder.findUnique.mockResolvedValue(orderFixture);

    const res = await callRoute(
      route.DELETE,
      { method: "DELETE", token },
      paramsContext({ id: "co1" }),
    );

    assert.equal(res.status, 403);
  });

  it("refuses to delete a non-pending order", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.customOrder.findUnique.mockResolvedValue({
      ...orderFixture,
      status: "SHIPPED",
    });

    const res = await callRoute(
      route.DELETE,
      { method: "DELETE", token },
      paramsContext({ id: "co1" }),
    );

    assert.equal(res.status, 400);
    assert.match(res.body.error, /pending/i);
    assert.equal(prismaMock.customOrderItem.deleteMany.callCount(), 0);
  });

  it("deletes the pending order and its items for the buyer", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.customOrder.findUnique.mockResolvedValue(orderFixture);

    const res = await callRoute(
      route.DELETE,
      { method: "DELETE", token },
      paramsContext({ id: "co1" }),
    );

    assert.equal(res.status, 200);
    assert.match(res.body.message, /deleted successfully/i);
    assert.deepEqual(prismaMock.customOrderItem.deleteMany.lastCall()[0].where, {
      customOrderId: "co1",
    });
    assert.equal(prismaMock.customOrder.delete.lastCall()[0].where.id, "co1");
  });

  it("returns 500 when deletion fails", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.customOrder.findUnique.mockRejectedValue(new Error("db"));

    const res = await callRoute(
      route.DELETE,
      { method: "DELETE", token },
      paramsContext({ id: "co1" }),
    );

    assert.equal(res.status, 500);
    assert.match(res.body.error, /Failed to delete custom order/i);
  });
});
