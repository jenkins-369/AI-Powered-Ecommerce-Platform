// GET /api/stats
import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";

import {
  loadRoute,
  callRoute,
  resetAll,
  prismaMock,
} from "../helpers/harness.mjs";

const route = await loadRoute("stats");

describe("GET /api/stats", () => {
  beforeEach(() => resetAll());

  it("is public and returns the platform counters with a satisfaction rate", async () => {
    prismaMock.user.count.mockResolvedValue(12);
    prismaMock.product.count.mockResolvedValue(48);
    prismaMock.review.aggregate.mockResolvedValue({ _avg: { rating: 4 } });
    prismaMock.order.count.mockResolvedValue(7);

    const res = await callRoute(route.GET);

    assert.equal(res.status, 200);
    assert.deepEqual(res.body, {
      totalSellers: 12,
      totalProducts: 48,
      satisfactionRate: 80, // (4 / 5) * 100
      totalOrders: 7,
      supportAvailable: true,
    });

    assert.deepEqual(prismaMock.user.count.lastCall()[0], {
      where: { role: "SELLER" },
    });
    assert.deepEqual(prismaMock.product.count.lastCall()[0], {
      where: { status: "ACTIVE" },
    });
    assert.deepEqual(prismaMock.review.aggregate.lastCall()[0], {
      _avg: { rating: true },
    });
  });

  it("treats a missing average rating as zero", async () => {
    prismaMock.review.aggregate.mockResolvedValue({ _avg: { rating: null } });

    const res = await callRoute(route.GET);

    assert.equal(res.status, 200);
    assert.equal(res.body.satisfactionRate, 0);
  });

  it("returns 500 when a counter query fails", async () => {
    prismaMock.user.count.mockRejectedValue(new Error("db down"));

    const res = await callRoute(route.GET);

    assert.equal(res.status, 500);
    assert.match(res.body.error, /Failed to fetch stats/i);
  });
});
