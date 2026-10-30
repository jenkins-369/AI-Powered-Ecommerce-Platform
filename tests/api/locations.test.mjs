// GET /api/locations
import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";

import { loadRoute, callRoute, resetAll } from "../helpers/harness.mjs";
import {
  COUNTRY,
  getDivisions,
  getDistricts,
  getPostalCodes,
} from "../../src/lib/bangladeshLocations.js";

const route = await loadRoute("locations");

describe("GET /api/locations", () => {
  beforeEach(() => resetAll());

  it("is public and returns every division when no query is supplied", async () => {
    const res = await callRoute(route.GET);

    assert.equal(res.status, 200);
    assert.equal(res.body.country, COUNTRY);
    assert.deepEqual(res.body.divisions, getDivisions());
    assert.equal(res.body.divisions.length, 8);
    assert.equal(res.body.districts, undefined);
    assert.equal(res.body.postalCodes, undefined);
  });

  it("returns the districts for a division", async () => {
    const res = await callRoute(route.GET, { query: { division: "Dhaka" } });

    assert.equal(res.status, 200);
    assert.equal(res.body.division, "Dhaka");
    assert.deepEqual(res.body.districts, getDistricts("Dhaka"));
    assert.ok(res.body.districts.includes("Gazipur"));
    assert.equal(res.body.postalCodes, undefined);
  });

  it("returns postal codes for a division + district", async () => {
    const res = await callRoute(route.GET, {
      query: { division: "Dhaka", district: "Dhaka" },
    });

    assert.equal(res.status, 200);
    assert.deepEqual(res.body.postalCodes, getPostalCodes("Dhaka", "Dhaka"));
    assert.ok(res.body.postalCodes.includes("1207"));
  });

  it("returns an empty district list for an unknown division", async () => {
    const res = await callRoute(route.GET, { query: { division: "Atlantis" } });

    assert.equal(res.status, 200);
    assert.deepEqual(res.body.districts, []);
  });

  it("returns an empty postal-code list for an unknown district", async () => {
    const res = await callRoute(route.GET, {
      query: { division: "Dhaka", district: "Nowhere" },
    });

    assert.equal(res.status, 200);
    assert.deepEqual(res.body.postalCodes, []);
  });

  it("ignores district when no division is supplied", async () => {
    const res = await callRoute(route.GET, { query: { district: "Dhaka" } });

    assert.equal(res.status, 200);
    assert.deepEqual(res.body.divisions, getDivisions());
  });
});
