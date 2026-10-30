// GET /api/categories/match
import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";

import {
  loadRoute,
  callRoute,
  resetAll,
  prismaMock,
  aiSpies,
} from "../helpers/harness.mjs";

const route = await loadRoute("categories/match");

describe("GET /api/categories/match", () => {
  beforeEach(() => resetAll());

  it("requires a productName", async () => {
    const res = await callRoute(route.GET);

    assert.equal(res.status, 400);
    assert.match(res.body.error, /Product name is required/i);
    assert.equal(prismaMock.category.findMany.callCount(), 0);
  });

  it("rejects a blank productName", async () => {
    const res = await callRoute(route.GET, { query: { productName: "   " } });

    assert.equal(res.status, 400);
  });

  it("classifies the name against active parent categories and enriches matches", async () => {
    prismaMock.category.findMany.mockResolvedValue([
      { id: "c1", name: "Grocery", description: "Staples" },
      { id: "c2", name: "Electronics", description: "Gadgets" },
    ]);
    aiSpies.matchCategoryZeroShot.mockResolvedValue({
      matches: [
        { category: "Grocery", score: 0.9 },
        { category: "Unknown", score: 0.1 },
      ],
      topMatch: { category: "Grocery", score: 0.9 },
    });

    const res = await callRoute(route.GET, {
      query: { productName: "Basmati Rice" },
    });

    assert.equal(res.status, 200);
    assert.equal(res.body.productName, "Basmati Rice");
    assert.equal(res.body.totalCategories, 2);
    assert.equal(res.body.includeSubcategories, true);

    // Category metadata is merged into each match.
    assert.equal(res.body.matches[0].id, "c1");
    assert.equal(res.body.matches[0].isParent, true);
    assert.equal(res.body.matches[1].id, undefined);
    assert.equal(res.body.topMatch.id, "c1");

    // Only parent categories are sent to the classifier.
    assert.deepEqual(aiSpies.matchCategoryZeroShot.lastCall(), [
      "Basmati Rice",
      ["Grocery", "Electronics"],
    ]);

    const args = prismaMock.category.findMany.lastCall()[0];
    assert.deepEqual(args.where, { isActive: true, parentId: null });
  });

  it("honours includeSubcategories=false", async () => {
    prismaMock.category.findMany.mockResolvedValue([]);

    const res = await callRoute(route.GET, {
      query: { productName: "Rice", includeSubcategories: "false" },
    });

    assert.equal(res.status, 200);
    assert.equal(res.body.includeSubcategories, false);
    assert.equal(res.body.topMatch, null);
    assert.deepEqual(res.body.matches, []);
  });

  it("returns 500 when the category lookup fails", async () => {
    prismaMock.category.findMany.mockRejectedValue(new Error("db"));

    const res = await callRoute(route.GET, { query: { productName: "Rice" } });

    assert.equal(res.status, 500);
    assert.match(res.body.error, /Failed to match categories/i);
  });
});
