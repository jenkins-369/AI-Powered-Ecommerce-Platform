// GET /api/admin/orders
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

const route = await loadRoute("admin/orders");

describe("GET /api/admin/orders", () => {
  beforeEach(() => resetAll());

  it("rejects unauthenticated requests with 403", async () => {
    const res = await callRoute(route.GET);

    assert.equal(res.status, 403);
    assert.match(res.body.error, /Admin access required/i);
  });

  it("rejects non-admin roles with 403", async () => {
    const token = await authToken(actors.seller);
    const res = await callRoute(route.GET, { token });

    assert.equal(res.status, 403);
    assert.equal(prismaMock.order.findMany.callCount(), 0);
  });

  it("returns regular and custom orders for an admin", async () => {
    const token = await authToken(actors.admin);
    prismaMock.order.findMany.mockResolvedValue([{ id: "o1" }]);
    prismaMock.customOrder.findMany.mockResolvedValue([{ id: "co1" }]);

    const res = await callRoute(route.GET, { token });

    assert.equal(res.status, 200);
    assert.deepEqual(res.body.regular, [{ id: "o1" }]);
    assert.deepEqual(res.body.custom, [{ id: "co1" }]);

    assert.deepEqual(prismaMock.order.findMany.lastCall()[0].where, {});
    assert.deepEqual(prismaMock.order.findMany.lastCall()[0].orderBy, {
      createdAt: "desc",
    });
  });

  it("applies a status filter to both order tables", async () => {
    const token = await authToken(actors.admin);
    prismaMock.order.findMany.mockResolvedValue([]);
    prismaMock.customOrder.findMany.mockResolvedValue([]);

    await callRoute(route.GET, { token, query: { status: "SHIPPED" } });

    assert.deepEqual(prismaMock.order.findMany.lastCall()[0].where, {
      status: "SHIPPED",
    });
    assert.deepEqual(prismaMock.customOrder.findMany.lastCall()[0].where, {
      status: "SHIPPED",
    });
  });

  it("returns 500 when the query fails", async () => {
    const token = await authToken(actors.admin);
    prismaMock.order.findMany.mockRejectedValue(new Error("db"));

    const res = await callRoute(route.GET, { token });

    assert.equal(res.status, 500);
    assert.match(res.body.error, /Failed to fetch orders/i);
  });
});
