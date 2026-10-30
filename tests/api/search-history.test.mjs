// GET/DELETE /api/search/history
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

const route = await loadRoute("search/history");

describe("GET /api/search/history", () => {
  beforeEach(() => resetAll());

  it("returns an empty list when unauthenticated", async () => {
    const res = await callRoute(route.GET);

    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { searches: [] });
    assert.equal(prismaMock.searchHistory.findMany.callCount(), 0);
  });

  it("returns an empty list for an invalid token", async () => {
    const res = await callRoute(route.GET, { token: "not-a-jwt" });

    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { searches: [] });
  });

  it("returns recent queries de-duplicated, newest first", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.searchHistory.findMany.mockResolvedValue([
      { query: "rice" },
      { query: "dal" },
      { query: "rice" },
      { query: null },
    ]);

    const res = await callRoute(route.GET, { token });

    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { searches: ["rice", "dal"] });

    const args = prismaMock.searchHistory.findMany.lastCall()[0];
    assert.deepEqual(args.where, { userId: actors.buyer.id });
    assert.deepEqual(args.orderBy, { createdAt: "desc" });
    assert.equal(args.take, 20);
  });

  it("fails soft and returns an empty list when the query throws", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.searchHistory.findMany.mockRejectedValue(new Error("db"));

    const res = await callRoute(route.GET, { token });

    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { searches: [] });
  });
});

describe("DELETE /api/search/history", () => {
  beforeEach(() => resetAll());

  it("is a no-op when unauthenticated", async () => {
    const res = await callRoute(route.DELETE, { method: "DELETE" });

    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { ok: true });
    assert.equal(prismaMock.searchHistory.deleteMany.callCount(), 0);
  });

  it("is a no-op for an invalid token", async () => {
    const res = await callRoute(route.DELETE, {
      method: "DELETE",
      token: "not-a-jwt",
    });

    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { ok: true });
  });

  it("clears only the authenticated user's history", async () => {
    const token = await authToken(actors.buyer);

    const res = await callRoute(route.DELETE, { method: "DELETE", token });

    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { ok: true });
    assert.deepEqual(prismaMock.searchHistory.deleteMany.lastCall()[0].where, {
      userId: actors.buyer.id,
    });
  });

  it("returns 500 when the delete fails", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.searchHistory.deleteMany.mockRejectedValue(new Error("db"));

    const res = await callRoute(route.DELETE, { method: "DELETE", token });

    assert.equal(res.status, 500);
    assert.deepEqual(res.body, { ok: false });
  });
});
