// GET/POST/PUT /api/offers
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

const route = await loadRoute("offers");

describe("GET /api/offers", () => {
  beforeEach(() => resetAll());

  it("requires authentication", async () => {
    const res = await callRoute(route.GET);
    assert.equal(res.status, 401);
  });

  it("filters by sent offers", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.offer.findMany.mockResolvedValue([{ id: "of1" }]);

    const res = await callRoute(route.GET, { token, query: { type: "sent" } });

    assert.equal(res.status, 200);
    assert.deepEqual(prismaMock.offer.findMany.lastCall()[0].where, {
      buyerId: actors.buyer.id,
    });
  });

  it("filters received offers by the seller's products", async () => {
    const token = await authToken(actors.seller);
    prismaMock.product.findMany.mockResolvedValue([{ id: "p1" }]);
    prismaMock.offer.findMany.mockResolvedValue([]);

    await callRoute(route.GET, { token, query: { type: "received" } });

    assert.deepEqual(prismaMock.offer.findMany.lastCall()[0].where, {
      productId: { in: ["p1"] },
    });
  });

  it("returns 500 when the query fails", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.offer.findMany.mockRejectedValue(new Error("db"));

    const res = await callRoute(route.GET, { token });
    assert.equal(res.status, 500);
    assert.match(res.body.error, /Failed to fetch offers/i);
  });
});

describe("POST /api/offers", () => {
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
      body: { productId: "p1" },
    });
    assert.equal(res.status, 400);
    assert.match(res.body.error, /required/i);
  });

  it("creates an offer with an AI acceptance prediction", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.product.findUnique.mockResolvedValue({
      id: "p1",
      name: "Rice",
      price: 100,
      sellerId: "seller-1",
      status: "ACTIVE",
      isNegotiable: true,
      stock: 5,
    });
    prismaMock.offer.findFirst.mockResolvedValue(null);
    prismaMock.offer.create.mockResolvedValue({ id: "of1", initialOffer: 80 });

    const res = await callRoute(route.POST, {
      method: "POST",
      token,
      body: { productId: "p1", initialOffer: 80, message: "Best price?" },
    });

    assert.equal(res.status, 201);
    assert.equal(res.body.id, "of1");
    assert.ok(res.body.aiSuggestion);
    assert.ok(res.body.prediction);
    assert.equal(aiSpies.suggestNegotiationPrice.callCount(), 1);
    assert.equal(aiSpies.predictOfferAcceptance.callCount(), 1);

    const create = prismaMock.offer.create.lastCall()[0];
    assert.equal(create.data.buyerId, actors.buyer.id);
    assert.equal(create.data.initialOffer, 80);
    assert.equal(create.data.aiSuggestedPrice, 85); // 100 * 0.85
  });

  it("returns 404 when the product does not exist", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.product.findUnique.mockResolvedValue(null);

    const res = await callRoute(route.POST, {
      method: "POST",
      token,
      body: { productId: "ghost", initialOffer: 50 },
    });

    assert.equal(res.status, 404);
  });

  it("returns 400 when the product is not negotiable", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.product.findUnique.mockResolvedValue({
      id: "p1",
      price: 100,
      sellerId: "seller-1",
      isNegotiable: false,
    });

    const res = await callRoute(route.POST, {
      method: "POST",
      token,
      body: { productId: "p1", initialOffer: 50 },
    });

    assert.equal(res.status, 400);
    assert.match(res.body.error, /not negotiable/i);
  });

  it("returns 400 when offering on your own product", async () => {
    const token = await authToken(actors.seller);
    prismaMock.product.findUnique.mockResolvedValue({
      id: "p1",
      price: 100,
      sellerId: actors.seller.id,
      isNegotiable: true,
    });

    const res = await callRoute(route.POST, {
      method: "POST",
      token,
      body: { productId: "p1", initialOffer: 50 },
    });

    assert.equal(res.status, 400);
    assert.match(res.body.error, /your own product/i);
  });

  it("returns 409 when a pending offer already exists", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.product.findUnique.mockResolvedValue({
      id: "p1",
      price: 100,
      sellerId: "seller-1",
      isNegotiable: true,
      stock: 1,
    });
    prismaMock.offer.findFirst.mockResolvedValue({ id: "existing" });

    const res = await callRoute(route.POST, {
      method: "POST",
      token,
      body: { productId: "p1", initialOffer: 50 },
    });

    assert.equal(res.status, 409);
    assert.match(res.body.error, /pending offer/i);
  });
});
describe("PUT /api/offers", () => {
  beforeEach(() => resetAll());

  it("requires authentication", async () => {
    const res = await callRoute(route.PUT, { method: "PUT", body: {} });
    assert.equal(res.status, 401);
  });

  it("returns 404 for an unknown offer", async () => {
    const token = await authToken(actors.seller);
    prismaMock.offer.findUnique.mockResolvedValue(null);

    const res = await callRoute(route.PUT, {
      method: "PUT",
      token,
      body: { offerId: "missing", action: "accept" },
    });

    assert.equal(res.status, 404);
  });

  it("returns 403 when the user is neither buyer nor seller", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.offer.findUnique.mockResolvedValue({
      id: "of1",
      buyerId: "another-buyer",
      product: { sellerId: "another-seller", price: 100 },
    });

    const res = await callRoute(route.PUT, {
      method: "PUT",
      token,
      body: { offerId: "of1", action: "accept" },
    });

    assert.equal(res.status, 403);
    assert.match(res.body.error, /Not authorized to respond/i);
  });

  it("returns 400 when the offer was already processed", async () => {
    const token = await authToken(actors.seller);
    prismaMock.offer.findUnique.mockResolvedValue({
      id: "of1",
      buyerId: "buyer-9",
      status: "ACCEPTED",
      product: { sellerId: actors.seller.id, price: 100 },
    });

    const res = await callRoute(route.PUT, {
      method: "PUT",
      token,
      body: { offerId: "of1", action: "reject" },
    });

    assert.equal(res.status, 400);
    assert.match(res.body.error, /already been processed/i);
  });

  it("lets the seller accept an offer without changing the product price", async () => {
    const token = await authToken(actors.seller);
    prismaMock.offer.findUnique.mockResolvedValue({
      id: "of1",
      buyerId: "buyer-9",
      status: "PENDING",
      initialOffer: 80,
      product: { sellerId: actors.seller.id, price: 100 },
    });
    prismaMock.offer.update.mockResolvedValue({ id: "of1", status: "ACCEPTED" });

    const res = await callRoute(route.PUT, {
      method: "PUT",
      token,
      body: { offerId: "of1", action: "accept" },
    });

    assert.equal(res.status, 200);
    const update = prismaMock.offer.update.lastCall()[0];
    assert.equal(update.data.status, "ACCEPTED");
    assert.equal(update.data.finalPrice, 80);
    assert.ok(update.data.acceptedAt instanceof Date);
    // Product price is intentionally untouched.
    assert.equal(prismaMock.product.update.callCount(), 0);
  });

  it("requires a counter amount when countering", async () => {
    const token = await authToken(actors.seller);
    prismaMock.offer.findUnique.mockResolvedValue({
      id: "of1",
      buyerId: "buyer-9",
      status: "PENDING",
      product: { sellerId: actors.seller.id, price: 100 },
    });

    const res = await callRoute(route.PUT, {
      method: "PUT",
      token,
      body: { offerId: "of1", action: "counter" },
    });

    assert.equal(res.status, 400);
    assert.match(res.body.error, /Counter offer amount is required/i);
  });

  it("counters with an AI-suggested price", async () => {
    const token = await authToken(actors.seller);
    prismaMock.offer.findUnique.mockResolvedValue({
      id: "of1",
      buyerId: "buyer-9",
      status: "PENDING",
      product: { sellerId: actors.seller.id, price: 100 },
    });
    prismaMock.offer.update.mockResolvedValue({ id: "of1", status: "COUNTERED" });

    const res = await callRoute(route.PUT, {
      method: "PUT",
      token,
      body: { offerId: "of1", action: "counter", counterOffer: 90 },
    });

    assert.equal(res.status, 200);
    assert.equal(aiSpies.suggestNegotiationPrice.callCount(), 1);
    const update = prismaMock.offer.update.lastCall()[0];
    assert.equal(update.data.status, "COUNTERED");
    assert.equal(update.data.counterOffer, 90);
    assert.equal(update.data.aiSuggestedPrice, 85);
  });

  it("lets only the buyer accept a counter offer", async () => {
    const token = await authToken(actors.seller);
    prismaMock.offer.findUnique.mockResolvedValue({
      id: "of1",
      buyerId: "buyer-9",
      status: "COUNTERED",
      counterOffer: 90,
      product: { sellerId: actors.seller.id, price: 100 },
    });

    const res = await callRoute(route.PUT, {
      method: "PUT",
      token,
      body: { offerId: "of1", action: "accept_counter" },
    });

    assert.equal(res.status, 403);
    assert.match(res.body.error, /accept this counter offer/i);
  });

  it("accepts the counter offer for the buyer at the countered price", async () => {
    const token = await authToken(actors.buyer);
    prismaMock.offer.findUnique.mockResolvedValue({
      id: "of1",
      buyerId: actors.buyer.id,
      status: "COUNTERED",
      counterOffer: 90,
      product: { sellerId: "seller-1", price: 100 },
    });
    prismaMock.offer.update.mockResolvedValue({ id: "of1", status: "ACCEPTED" });

    const res = await callRoute(route.PUT, {
      method: "PUT",
      token,
      body: { offerId: "of1", action: "accept_counter" },
    });

    assert.equal(res.status, 200);
    assert.equal(prismaMock.offer.update.lastCall()[0].data.finalPrice, 90);
  });

  it("returns 400 for an invalid action", async () => {
    const token = await authToken(actors.seller);
    prismaMock.offer.findUnique.mockResolvedValue({
      id: "of1",
      buyerId: "buyer-9",
      status: "PENDING",
      product: { sellerId: actors.seller.id, price: 100 },
    });

    const res = await callRoute(route.PUT, {
      method: "PUT",
      token,
      body: { offerId: "of1", action: "nope" },
    });

    assert.equal(res.status, 400);
    assert.match(res.body.error, /Invalid action/i);
  });
});


