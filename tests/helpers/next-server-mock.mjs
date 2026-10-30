// Minimal, dependency-free stand-in for "next/server".
//
// The API routes only use a small slice of the real module:
//   - NextResponse.json(body, init)   -> JSON response
//   - NextResponse.next(init)         -> middleware pass-through
//   - NextResponse.redirect(url, init)
//   - NextRequest                     -> thin Request wrapper
//
// This double mirrors the observable contract (status, headers, json(),
// cookies access) without pulling the whole Next.js runtime into Node's test
// runner.

/** A Response-like object exposing exactly what the tests and routes need. */
class MockResponse {
  constructor(body, init = {}) {
    this.status = init.status ?? 200;
    this.statusText = init.statusText ?? "";
    this.headers = new Headers(init.headers);
    this._body = body;
    this.cookies = {
      set: () => this,
      delete: () => this,
      get: () => undefined,
      getAll: () => [],
    };
  }

  async json() {
    if (typeof this._body === "string") return JSON.parse(this._body);
    return this._body;
  }

  async text() {
    if (typeof this._body === "string") return this._body;
    return JSON.stringify(this._body);
  }

  static json(body, init) {
    const response = new MockResponse(body, init);
    if (!response.headers.has("content-type")) {
      response.headers.set("content-type", "application/json");
    }
    return response;
  }

  static next(init = {}) {
    const headers = new Headers(init?.headers);
    // Mirror the real NextResponse.next(): propagate request headers that
    // middleware wants to forward to the route handler.
    if (init?.request?.headers) {
      const keys = [];
      for (const [key, value] of init.request.headers) {
        headers.set(`x-middleware-request-${key}`, value);
        keys.push(key);
      }
      headers.set("x-middleware-override-headers", keys.join(","));
    }
    headers.set("x-middleware-next", "1");
    return new MockResponse(null, { ...init, headers });
  }

  static redirect(url, init = {}) {
    const status = typeof init === "number" ? init : init.status ?? 307;
    const headers = new Headers(init.headers);
    headers.set("Location", String(url));
    return new MockResponse(null, { ...init, headers, status });
  }

  static rewrite(url, init = {}) {
    const headers = new Headers(init?.headers);
    headers.set("x-middleware-rewrite", String(url));
    return new MockResponse(null, { ...init, headers });
  }
}

/** Thin NextRequest stand-in (adds nextUrl, which routes/middleware read). */
class MockNextRequest extends Request {
  constructor(input, init) {
    super(input, init);
    this.nextUrl = new URL(this.url);
  }

  get cookies() {
    return { get: () => undefined, getAll: () => [] };
  }
}

export const NextResponse = MockResponse;
export const NextRequest = MockNextRequest;
export const NextURL = URL;
export const userAgent = () => ({});
export const userAgentFromString = () => ({});
export const after = () => {};
export const connection = () => Promise.resolve();
export const ImageResponse = MockResponse;
export const URLPattern = globalThis.URLPattern;

export default { NextResponse, NextRequest };
