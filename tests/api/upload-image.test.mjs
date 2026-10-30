// POST /api/upload-image
import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";

import {
  loadRoute,
  invoke,
  makeNextRequest,
  resetAll,
  fsSpies,
} from "../helpers/harness.mjs";

const route = await loadRoute("upload-image");

/** Build multipart form data with a single named file. */
function fileForm(field, filename, contents = "fake-bytes") {
  const form = new FormData();
  form.append(field, new Blob([contents], { type: "image/png" }), filename);
  return form;
}

describe("POST /api/upload-image", () => {
  beforeEach(() => resetAll());

  it("returns 400 when no file is attached", async () => {
    const request = makeNextRequest({
      method: "POST",
      path: "/api/upload-image",
      formData: new FormData(),
    });

    const res = await invoke(route.POST, request);

    assert.equal(res.status, 400);
    assert.match(res.body.error, /No file uploaded/i);
    assert.equal(fsSpies.writeFile.callCount(), 0);
  });

  it("writes the file to the default categories folder and returns its URL", async () => {
    const request = makeNextRequest({
      method: "POST",
      path: "/api/upload-image",
      formData: fileForm("file", "photo.png"),
    });

    const res = await invoke(route.POST, request);

    assert.equal(res.status, 200);
    assert.match(res.body.url, /^\/uploads\/categories\/categories-.+\.png$/);

    assert.equal(fsSpies.mkdir.callCount(), 1);
    assert.equal(fsSpies.writeFile.callCount(), 1);

    const [dir, options] = fsSpies.mkdir.lastCall();
    assert.match(dir, /public\/uploads\/categories$/);
    assert.deepEqual(options, { recursive: true });

    const [filepath] = fsSpies.writeFile.lastCall();
    assert.match(filepath, /public\/uploads\/categories\/categories-.+\.png$/);
  });

  it("honours the folder query parameter", async () => {
    const request = makeNextRequest({
      method: "POST",
      path: "/api/upload-image",
      query: { folder: "products" },
      formData: fileForm("file", "item.jpg"),
    });

    const res = await invoke(route.POST, request);

    assert.equal(res.status, 200);
    assert.match(res.body.url, /^\/uploads\/products\/products-.+\.jpg$/);
    assert.match(fsSpies.mkdir.lastCall()[0], /public\/uploads\/products$/);
  });

  it("returns 500 when the filesystem write fails", async () => {
    fsSpies.writeFile.mockRejectedValue(new Error("disk full"));

    const request = makeNextRequest({
      method: "POST",
      path: "/api/upload-image",
      formData: fileForm("file", "photo.png"),
    });

    const res = await invoke(route.POST, request);

    assert.equal(res.status, 500);
    assert.match(res.body.error, /Upload failed/i);
  });
});
