// GET /api/admin/analytics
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

const route = await loadRoute("admin/analytics");

describe("GET /api/admin/analytics", () => {
  beforeEach(() => resetAll());

  it("requires authentication", async () => {
    const res = await callRoute(route.GET);

    assert.equal(res.status, 401);
    assert.match(res.body.error, /Authentication required/i);
  });

  it("rejects non-admins with 403", async () => {
    const token = await authToken(actors.buyer);
    const res = await callRoute(route.GET, { token });

    assert.equal(res.status, 403);
    assert.match(res.body.error, /Admin access required/i);
  });

  it("aggregates the overview, chart data and AI forecast", async () => {
    const token = await authToken(actors.admin);

    const day = new Date("2030-01-02T10:00:00.000Z");
    prismaMock.order.count
      .mockResolvedValueOnce(10) // totalOrders
      .mockResolvedValueOnce(3); // pendingOrders
    prismaMock.order.findMany.mockResolvedValue([
      { id: "o1", total: 100, status: "DELIVERED", createdAt: day },
      { id: "o2", total: 50, status: "PENDING", createdAt: day },
    ]);
    prismaMock.order.aggregate.mockResolvedValue({ _sum: { total: 500 } });

    prismaMock.product.count
      .mockResolvedValueOnce(20) // totalProducts
      .mockResolvedValueOnce(2) // lowStockProducts
      .mockResolvedValueOnce(1); // outOfStock
    prismaMock.user.count.mockResolvedValueOnce(30).mockResolvedValueOnce(4);
    prismaMock.review.count.mockResolvedValueOnce(8).mockResolvedValueOnce(2);
    prismaMock.payment.count.mockResolvedValueOnce(6).mockResolvedValueOnce(1);

    prismaMock.orderItem.groupBy.mockResolvedValue([
      { productId: "p1", _sum: { quantity: 5, finalPrice: 250 } },
    ]);
    prismaMock.product.findMany.mockResolvedValue([
      { id: "p1", name: "Rice", price: 50 },
    ]);
    prismaMock.product.groupBy.mockResolvedValue([
      { categoryId: "c1", _count: 7 },
    ]);
    prismaMock.category.findMany.mockResolvedValue([
      { id: "c1", name: "Grocery" },
    ]);
    prismaMock.trendingProduct.findMany.mockResolvedValue([]);

    const res = await callRoute(route.GET, { token });

    assert.equal(res.status, 200);
    assert.deepEqual(res.body.overview, {
      totalOrders: 10,
      totalRevenue: 500,
      periodRevenue: 100, // only the DELIVERED order counts
      pendingOrders: 3,
      totalProducts: 20,
      lowStockProducts: 2,
      outOfStock: 1,
      totalUsers: 30,
      newUsers: 4,
      totalReviews: 8,
      fakeReviews: 2,
      totalPayments: 6,
      flaggedPayments: 1,
    });

    // Daily sales bucket both orders, but only the delivered one adds revenue.
    assert.deepEqual(res.body.chartData["2030-01-02"], {
      orders: 2,
      revenue: 100,
    });

    assert.deepEqual(res.body.topProducts, [
      { productId: "p1", name: "Rice", sold: 5, revenue: 250 },
    ]);
    assert.deepEqual(res.body.categories, [
      { category: "Grocery", count: 7 },
    ]);

    assert.equal(aiSpies.forecastSales.callCount(), 1);
    assert.equal(res.body.salesForecast.predicted, 1000);
  });

  it("uses a custom period window for recent orders", async () => {
    const token = await authToken(actors.admin);
    prismaMock.order.findMany.mockResolvedValue([]);

    await callRoute(route.GET, { token, query: { period: "7" } });

    const where = prismaMock.order.findMany.lastCall()[0].where;
    const cutoff = where.createdAt.gte;
    const daysBack = Math.round((Date.now() - cutoff.getTime()) / 86_400_000);
    assert.equal(daysBack, 7);
  });

  it("returns 500 when an aggregate fails", async () => {
    const token = await authToken(actors.admin);
    prismaMock.order.count.mockRejectedValue(new Error("db"));

    const res = await callRoute(route.GET, { token });

    assert.equal(res.status, 500);
    assert.match(res.body.error, /Failed to fetch analytics/i);
  });
});
