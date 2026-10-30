// Shared test harness for the API route suite.
//
// Provides:
//   - makeRequest(): build a Request with headers/body/query/params
//   - invoke(): call a route handler and normalise the response
//   - authToken(): real signed JWT via @/lib/auth (not stubbed)
//   - resetAll(): reset every double between tests
//   - loadRoute(): import a route module by its path under src/app/api
//
// The loader (tests/helpers/loader.mjs) rewrites @/lib/prisma, @/lib/email,
// @/lib/ai and next/server to the doubles imported here, so the references are
// guaranteed to be the same module instances the routes see.
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import prismaMock, { resetPrismaMock } from "./prisma-mock.mjs";
import { resetAIMock, aiSpies } from "./ai-mock.mjs";
import { resetEmailMock, emailSpies } from "./email-mock.mjs";
import { resetFsMock, fsSpies } from "./fs-mock.mjs";
import { NextRequest } from "./next-server-mock.mjs";
import { generateToken, generate2FATempToken } from "../../src/lib/auth.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..", "..");
const API_ROOT = path.join(ROOT, "src", "app", "api");

export { prismaMock, aiSpies, emailSpies, fsSpies };

/** Absolute file URL for a route path such as "products/[id]". */
export function routeUrl(routePath) {
  return pathToFileURL(path.join(API_ROOT, routePath, "route.js")).href;
}

/** Import a route module (e.g. loadRoute("auth/login")). */
export async function loadRoute(routePath) {
  return import(routeUrl(routePath));
}

const BASE_URL = "http://localhost:3000";

/**
 * Build a Request for a handler.
 *
 * @param {Object} [options]
 * @param {string} [options.method="GET"]
 * @param {string} [options.path="/api/test"]
 * @param {Object} [options.query]   query string params
 * @param {Object} [options.body]    JSON body
 * @param {Object} [options.headers]
 * @param {string} [options.token]   adds "Authorization: Bearer <token>"
 * @param {FormData} [options.formData] multipart body (overrides body)
 */
export function makeRequest(options = {}) {
  const {
    method = "GET",
    path: requestPath = "/api/test",
    query,
    body,
    headers = {},
    token,
    formData,
  } = options;

  const url = new URL(requestPath, BASE_URL);
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null) {
        url.searchParams.set(key, String(value));
      }
    }
  }

  const finalHeaders = new Headers(headers);
  if (token) finalHeaders.set("authorization", `Bearer ${token}`);

  const init = { method, headers: finalHeaders };

  if (formData) {
    init.body = formData;
  } else if (body !== undefined) {
    finalHeaders.set("content-type", "application/json");
    init.body = JSON.stringify(body);
  }

  return new Request(url, init);
}

/**
 * Build a NextRequest (adds `nextUrl`) for routes that read
 * `request.nextUrl.searchParams`, e.g. /api/upload-image.
 */
export function makeNextRequest(options = {}) {
  const {
    method = "GET",
    path: requestPath = "/api/test",
    query,
    formData,
    headers = {},
    token,
  } = options;

  const url = new URL(requestPath, BASE_URL);
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null) {
        url.searchParams.set(key, String(value));
      }
    }
  }

  const finalHeaders = new Headers(headers);
  if (token) finalHeaders.set("authorization", `Bearer ${token}`);

  const init = { method, headers: finalHeaders };
  if (formData) init.body = formData;

  return new NextRequest(url, init);
}

/**
 * Invoke a route handler and normalise the result.
 *
 * @returns {Promise<{status:number, body:any, headers:Headers, response:any}>}
 */
export async function invoke(handler, request, context = {}) {
  const response = await handler(request, context);
  let parsed;
  try {
    parsed = await response.json();
  } catch {
    parsed = undefined;
  }
  return {
    status: response.status,
    body: parsed,
    headers: response.headers,
    response,
  };
}

/**
 * Convenience: build a request and invoke a handler in one call.
 * `options` are passed through to makeRequest; `context` (route params) is
 * forwarded as the second handler argument.
 */
export async function callRoute(handler, options = {}, context = {}) {
  return invoke(handler, makeRequest(options), context);
}

/** Route params context as Next.js passes it: { params: Promise<...> }. */
export function paramsContext(params) {
  return { params: Promise.resolve(params) };
}

/** A signed access token for a user (uses the real auth library). */
export async function authToken(user = {}) {
  return generateToken({
    id: user.id ?? "user-1",
    email: user.email ?? "user@example.com",
    role: user.role ?? "BUYER",
  });
}

/** A signed, short-lived 2FA pending token. */
export async function pending2FAToken(user = {}) {
  return generate2FATempToken({
    id: user.id ?? "user-1",
    email: user.email ?? "user@example.com",
    role: user.role ?? "BUYER",
  });
}

/** Common actor fixtures used across suites. */
export const actors = {
  buyer: { id: "buyer-1", email: "buyer@example.com", role: "BUYER" },
  seller: { id: "seller-1", email: "seller@example.com", role: "SELLER" },
  admin: { id: "admin-1", email: "admin@example.com", role: "ADMIN" },
};

/**
 * Assert helper: a protected route rejects the request with the expected
 * status when no Authorization header is supplied.
 */
export async function assertRequiresAuth(handler, options = {}) {
  const result = await callRoute(handler, { ...options, token: undefined });
  assert.equal(result.status, 401, "expected 401 when unauthenticated");
  assert.ok(result.body?.error, "expected an error message in the body");
  return result;
}

/** Assert helper: a role-restricted route returns 403 for a valid token. */
export async function assertForbidden(handler, token, options = {}) {
  const result = await callRoute(handler, { ...options, token });
  assert.equal(result.status, 403, "expected 403 for insufficient role");
  return result;
}

/** Reset every test double. Wire into `beforeEach` in each test file. */
export function resetAll() {
  resetPrismaMock();
  resetAIMock();
  resetEmailMock();
  resetFsMock();
}
