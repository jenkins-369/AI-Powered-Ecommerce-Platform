// POST /api/custom-orders/[id]/confirm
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

const route = await loadRoute("custom-orders/[id]/confirm");

const verifiedOrder = {
  id: "co1",
  userId: actors.buyer.id,
  sellerId: actors.seller.id,
  status: "VERIFIED",
  items: [],
};

describe("POST /api/custom-orders/[id]/confirm", () => {
  beforeEach(() => resetAll());

  it("requires authentication", async () => {
    const res = await callRoute(
      route.POST,
      { method: "POST" },
      paramsContext({ id: "co1" }),
    );

    assert.equal(res.status, 401);
    assert.match(res.body.error, /Authentication required/i);
  });

  it("returns 403 for a non-buyer", async () => {
    const token = await authToken(actors.seller);
    const res = await callRoute(
      route.POST,
      { method: "POST", token },
      paramsContext({ id: "co1" }),
    );

    assert.equal(res.status, 403);
    assert.match(res.body.error, /Only buyers/i);
  });

  it("returns 400 when the order is not verified yet", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.customOrder.findUnique.mockResolvedValue({
      ...verifiedOrder,
      status: "PENDING",
    });

    const res = await callRoute(
      route.POST,
      { method: "POST", token },
      paramsContext({ id: "co1" }),
    );

    assert.equal(res.status, 400);
    assert.match(res.body.error, /not ready for confirmation/i);
    assert.equal(prismaMock.customOrder.update.callCount(), 0);
  });

  it("returns 400 when the order does not exist", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.customOrder.findUnique.mockResolvedValue(null);

    const res = await callRoute(
      route.POST,
      { method: "POST", token },
      paramsContext({ id: "ghost" }),
    );

    assert.equal(res.status, 400);
  });

  it("returns 403 when the buyer does not own the order", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.customOrder.findUnique.mockResolvedValue({
      ...verifiedOrder,
      userId: "someone-else",
    });

    const res = await callRoute(
      route.POST,
      { method: "POST", token },
      paramsContext({ id: "co1" }),
    );

    assert.equal(res.status, 403);
    assert.match(res.body.error, /Not your order/i);
  });

  it("confirms the order and returns the updated record", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.customOrder.findUnique
      .mockResolvedValueOnce(verifiedOrder)
      .mockResolvedValueOnce({ ...verifiedOrder, status: "CONFIRMED" });

    const res = await callRoute(
      route.POST,
      { method: "POST", token },
      paramsContext({ id: "co1" }),
    );

    assert.equal(res.status, 200);
    assert.equal(res.body.status, "CONFIRMED");

    const update = prismaMock.customOrder.update.lastCall()[0];
    assert.equal(update.where.id, "co1");
    assert.equal(update.data.status, "CONFIRMED");
  });

  it("returns 500 when the update fails", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.customOrder.findUnique.mockRejectedValue(new Error("db"));

    const res = await callRoute(
      route.POST,
      { method: "POST", token },
      paramsContext({ id: "co1" }),
    );

    assert.equal(res.status, 500);
    assert.match(res.body.error, /Failed to confirm custom order/i);
  });
});
