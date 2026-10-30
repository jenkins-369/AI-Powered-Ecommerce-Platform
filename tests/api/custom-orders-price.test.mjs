// PATCH /api/custom-orders/[id]/items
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

const route = await loadRoute("custom-orders/[id]/items");

describe("PATCH /api/custom-orders/[id]/items", () => {
  beforeEach(() => resetAll());

  it("requires authentication", async () => {
    const res = await callRoute(
      route.PATCH,
      { method: "PATCH", body: { itemName: "Rice" } },
      paramsContext({ id: "co1" }),
    );

    assert.equal(res.status, 401);
    assert.match(res.body.error, /Authentication required/i);
  });

  it("rejects an invalid token", async () => {
    const res = await callRoute(
      route.PATCH,
      { method: "PATCH", token: "bad", body: { itemName: "Rice" } },
      paramsContext({ id: "co1" }),
    );

    assert.equal(res.status, 401);
    assert.match(res.body.error, /Invalid token/i);
  });

  it("requires an itemName", async () => {
    const token = await authToken(actors.seller);
    const res = await callRoute(
      route.PATCH,
      { method: "PATCH", token, body: {} },
      paramsContext({ id: "co1" }),
    );

    assert.equal(res.status, 400);
    assert.match(res.body.error, /Item name required/i);
  });

  it("returns 404 when the custom order is missing", async () => {
    const token = await authToken(actors.seller);
    prismaMock.customOrder.findUnique.mockResolvedValue(null);

    const res = await callRoute(
      route.PATCH,
      { method: "PATCH", token, body: { itemName: "Rice" } },
      paramsContext({ id: "ghost" }),
    );

    assert.equal(res.status, 404);
    assert.match(res.body.error, /not found/i);
  });

  it("returns 403 for an unrelated user", async () => {
    const token = await authToken({ id: "stranger", role: "BUYER" });
    prismaMock.customOrder.findUnique.mockResolvedValue({
      sellerId: actors.seller.id,
      userId: actors.buyer.id,
    });

    const res = await callRoute(
      route.PATCH,
      { method: "PATCH", token, body: { itemName: "Rice" } },
      paramsContext({ id: "co1" }),
    );

    assert.equal(res.status, 403);
    assert.match(res.body.error, /Not authorized/i);
  });

  it("returns the matched catalogue product for the seller", async () => {
    const token = await authToken(actors.seller);
    prismaMock.customOrder.findUnique.mockResolvedValue({
      sellerId: actors.seller.id,
      userId: actors.buyer.id,
    });
    prismaMock.product.findMany.mockResolvedValue([
      { id: "p1", name: "Basmati Rice", price: 120, unit: "kg" },
    ]);

    const res = await callRoute(
      route.PATCH,
      { method: "PATCH", token, body: { itemName: "rice" } },
      paramsContext({ id: "co1" }),
    );

    assert.equal(res.status, 200);
    assert.deepEqual(res.body, {
      price: 120,
      productId: "p1",
      productName: "Basmati Rice",
      unit: "kg",
    });

    const args = prismaMock.product.findMany.lastCall()[0];
    assert.equal(args.where.status, "ACTIVE");
    assert.deepEqual(args.where.name, { contains: "rice", mode: "insensitive" });
    assert.equal(args.take, 1);
  });

  it("returns null fields when no product matches", async () => {
    const token = await authToken(actors.seller);
    prismaMock.customOrder.findUnique.mockResolvedValue({
      sellerId: actors.seller.id,
      userId: actors.buyer.id,
    });
    prismaMock.product.findMany.mockResolvedValue([]);

    const res = await callRoute(
      route.PATCH,
      { method: "PATCH", token, body: { itemName: "Unobtanium" } },
      paramsContext({ id: "co1" }),
    );

    assert.equal(res.status, 200);
    assert.deepEqual(res.body, {
      price: null,
      productId: null,
      productName: null,
      unit: null,
    });
  });

  it("allows the buyer to look up a price", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.customOrder.findUnique.mockResolvedValue({
      sellerId: actors.seller.id,
      userId: actors.buyer.id,
    });
    prismaMock.product.findMany.mockResolvedValue([]);

    const res = await callRoute(
      route.PATCH,
      { method: "PATCH", token, body: { itemName: "Rice" } },
      paramsContext({ id: "co1" }),
    );

    assert.equal(res.status, 200);
  });

  it("returns 500 when the lookup fails", async () => {
    const token = await authToken(actors.seller);
    prismaMock.customOrder.findUnique.mockRejectedValue(new Error("db"));

    const res = await callRoute(
      route.PATCH,
      { method: "PATCH", token, body: { itemName: "Rice" } },
      paramsContext({ id: "co1" }),
    );

    assert.equal(res.status, 500);
    assert.match(res.body.error, /Failed to lookup product price/i);
  });
});
