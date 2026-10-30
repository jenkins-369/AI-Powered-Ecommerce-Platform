// GET/POST/PUT/DELETE /api/categories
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

const route = await loadRoute("categories");

describe("GET /api/categories", () => {
  beforeEach(() => resetAll());

  it("is public and defaults to active top-level categories", async () => {
    prismaMock.category.findMany.mockResolvedValue([{ id: "c1", name: "Food" }]);

    const res = await callRoute(route.GET);

    assert.equal(res.status, 200);
    assert.deepEqual(res.body, [{ id: "c1", name: "Food" }]);

    const args = prismaMock.category.findMany.lastCall()[0];
    assert.deepEqual(args.where, { isActive: true, parentId: null });
    assert.deepEqual(args.include.children, { where: { isActive: true } });
    assert.equal(args.include.products, undefined);
    assert.deepEqual(args.orderBy, { name: "asc" });
  });

  it("filters by parentId when provided", async () => {
    prismaMock.category.findMany.mockResolvedValue([]);

    await callRoute(route.GET, { query: { parentId: "c1" } });

    assert.deepEqual(prismaMock.category.findMany.lastCall()[0].where, {
      isActive: true,
      parentId: "c1",
    });
  });

  it("includes active products when includeProducts=true", async () => {
    prismaMock.category.findMany.mockResolvedValue([]);

    await callRoute(route.GET, {
      query: { all: "true", includeProducts: "true" },
    });

    const args = prismaMock.category.findMany.lastCall()[0];
    assert.deepEqual(args.where, { isActive: true });
    assert.deepEqual(args.include.products, {
      where: { status: "ACTIVE" },
      take: 10,
    });
  });

  it("matches a name case-insensitively", async () => {
    prismaMock.category.findMany.mockResolvedValue([]);

    await callRoute(route.GET, { query: { name: "Food" } });

    const args = prismaMock.category.findMany.lastCall()[0];
    assert.deepEqual(args.where.name, {
      equals: "Food",
      mode: "insensitive",
    });
    assert.equal(args.where.parentId, undefined);
  });

  it("returns 500 when the query fails", async () => {
    prismaMock.category.findMany.mockRejectedValue(new Error("db"));

    const res = await callRoute(route.GET);

    assert.equal(res.status, 500);
    assert.match(res.body.error, /Failed to fetch categories/i);
  });
});

describe("POST /api/categories", () => {
  beforeEach(() => resetAll());

  it("rejects unauthenticated requests with 403", async () => {
    const res = await callRoute(route.POST, { method: "POST", body: {} });

    assert.equal(res.status, 403);
    assert.match(res.body.error, /Admin access required/i);
    assert.equal(prismaMock.category.create.callCount(), 0);
  });

  it("rejects non-admin roles with 403", async () => {
    const token = await authToken(actors.seller);
    const res = await callRoute(route.POST, {
      method: "POST",
      token,
      body: { name: "Drinks" },
    });

    assert.equal(res.status, 403);
  });

  it("requires a category name", async () => {
    const token = await authToken(actors.admin);
    const res = await callRoute(route.POST, {
      method: "POST",
      token,
      body: {},
    });

    assert.equal(res.status, 400);
    assert.match(res.body.error, /name is required/i);
  });

  it("returns 409 when the name already exists", async () => {
    const token = await authToken(actors.admin);
    prismaMock.category.findUnique.mockResolvedValue({ id: "existing" });

    const res = await callRoute(route.POST, {
      method: "POST",
      token,
      body: { name: "Food" },
    });

    assert.equal(res.status, 409);
    assert.match(res.body.error, /already exists/i);
    assert.equal(prismaMock.category.create.callCount(), 0);
  });

  it("returns 404 when the parent category is missing", async () => {
    const token = await authToken(actors.admin);
    prismaMock.category.findUnique
      .mockResolvedValueOnce(null) // name lookup
      .mockResolvedValueOnce(null); // parent lookup

    const res = await callRoute(route.POST, {
      method: "POST",
      token,
      body: { name: "Drinks", parentId: "missing" },
    });

    assert.equal(res.status, 404);
    assert.match(res.body.error, /Parent category not found/i);
  });

  it("creates the category for an admin", async () => {
    const token = await authToken(actors.admin);
    prismaMock.category.findUnique.mockResolvedValue(null);
    prismaMock.category.create.mockResolvedValue({ id: "c9", name: "Drinks" });

    const res = await callRoute(route.POST, {
      method: "POST",
      token,
      body: { name: "Drinks", description: "Cold drinks" },
    });

    assert.equal(res.status, 201);
    assert.equal(res.body.id, "c9");

    const create = prismaMock.category.create.lastCall()[0];
    assert.equal(create.data.name, "Drinks");
    assert.equal(create.data.description, "Cold drinks");
  });
});

describe("PUT /api/categories", () => {
  beforeEach(() => resetAll());

  it("rejects unauthenticated requests with 403", async () => {
    const res = await callRoute(route.PUT, { method: "PUT", body: {} });
    assert.equal(res.status, 403);
  });

  it("requires a category id", async () => {
    const token = await authToken(actors.admin);
    const res = await callRoute(route.PUT, {
      method: "PUT",
      token,
      body: { name: "Food" },
    });

    assert.equal(res.status, 400);
    assert.match(res.body.error, /ID is required/i);
  });

  it("returns 404 for an unknown category", async () => {
    const token = await authToken(actors.admin);
    prismaMock.category.findUnique.mockResolvedValue(null);

    const res = await callRoute(route.PUT, {
      method: "PUT",
      token,
      body: { id: "missing", name: "Food" },
    });

    assert.equal(res.status, 404);
    assert.match(res.body.error, /Category not found/i);
  });

  it("returns 409 when renaming to an existing name", async () => {
    const token = await authToken(actors.admin);
    prismaMock.category.findUnique
      .mockResolvedValueOnce({ id: "c1", name: "Old" })
      .mockResolvedValueOnce({ id: "c2", name: "Food" });

    const res = await callRoute(route.PUT, {
      method: "PUT",
      token,
      body: { id: "c1", name: "Food" },
    });

    assert.equal(res.status, 409);
    assert.equal(prismaMock.category.update.callCount(), 0);
  });

  it("returns 404 when the requested parent does not exist", async () => {
    const token = await authToken(actors.admin);
    prismaMock.category.findUnique
      .mockResolvedValueOnce({ id: "c1", name: "Old" })
      .mockResolvedValueOnce(null);

    const res = await callRoute(route.PUT, {
      method: "PUT",
      token,
      body: { id: "c1", parentId: "ghost" },
    });

    assert.equal(res.status, 404);
    assert.match(res.body.error, /Parent category not found/i);
  });

  it("prevents a category from being its own parent", async () => {
    const token = await authToken(actors.admin);
    prismaMock.category.findUnique
      .mockResolvedValueOnce({ id: "c1", name: "Old" })
      .mockResolvedValueOnce({ id: "c1", name: "Old" });

    const res = await callRoute(route.PUT, {
      method: "PUT",
      token,
      body: { id: "c1", parentId: "c1" },
    });

    assert.equal(res.status, 400);
    assert.match(res.body.error, /cannot be its own parent/i);
  });

  it("updates the category and clears the parent when none is supplied", async () => {
    const token = await authToken(actors.admin);
    prismaMock.category.findUnique.mockResolvedValueOnce({
      id: "c1",
      name: "Old",
    });
    prismaMock.category.update.mockResolvedValue({ id: "c1", name: "New" });

    const res = await callRoute(route.PUT, {
      method: "PUT",
      token,
      body: { id: "c1", name: "New", isActive: false },
    });

    assert.equal(res.status, 200);
    assert.equal(res.body.name, "New");

    const update = prismaMock.category.update.lastCall()[0];
    assert.equal(update.where.id, "c1");
    assert.equal(update.data.parentId, null);
    assert.equal(update.data.isActive, false);
  });
});

describe("DELETE /api/categories", () => {
  beforeEach(() => resetAll());

  it("rejects unauthenticated requests with 403", async () => {
    const res = await callRoute(route.DELETE, { method: "DELETE" });
    assert.equal(res.status, 403);
  });

  it("requires a category id", async () => {
    const token = await authToken(actors.admin);
    const res = await callRoute(route.DELETE, { method: "DELETE", token });

    assert.equal(res.status, 400);
    assert.match(res.body.error, /ID is required/i);
  });

  it("returns 404 for an unknown category", async () => {
    const token = await authToken(actors.admin);
    prismaMock.category.findUnique.mockResolvedValue(null);

    const res = await callRoute(route.DELETE, {
      method: "DELETE",
      token,
      query: { id: "missing" },
    });

    assert.equal(res.status, 404);
  });

  it("refuses to delete a category that still has subcategories", async () => {
    const token = await authToken(actors.admin);
    prismaMock.category.findUnique.mockResolvedValue({
      id: "c1",
      children: [{ id: "c2" }],
      products: [],
    });

    const res = await callRoute(route.DELETE, {
      method: "DELETE",
      token,
      query: { id: "c1" },
    });

    assert.equal(res.status, 400);
    assert.match(res.body.error, /subcategories/i);
    assert.equal(prismaMock.category.delete.callCount(), 0);
  });

  it("deactivates instead of deleting a category that has products", async () => {
    const token = await authToken(actors.admin);
    prismaMock.category.findUnique.mockResolvedValue({
      id: "c1",
      children: [],
      products: [{ id: "p1" }],
    });

    const res = await callRoute(route.DELETE, {
      method: "DELETE",
      token,
      query: { id: "c1" },
    });

    assert.equal(res.status, 200);
    assert.match(res.body.message, /deactivated/i);
    assert.equal(prismaMock.category.update.lastCall()[0].data.isActive, false);
    assert.equal(prismaMock.category.delete.callCount(), 0);
  });

  it("hard-deletes an empty category", async () => {
    const token = await authToken(actors.admin);
    prismaMock.category.findUnique.mockResolvedValue({
      id: "c1",
      children: [],
      products: [],
    });

    const res = await callRoute(route.DELETE, {
      method: "DELETE",
      token,
      query: { id: "c1" },
    });

    assert.equal(res.status, 200);
    assert.match(res.body.message, /deleted successfully/i);
    assert.equal(prismaMock.category.delete.lastCall()[0].where.id, "c1");
  });
});

