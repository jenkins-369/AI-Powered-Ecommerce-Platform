// ESM loader used by the API test-suite.
//
// Responsibilities:
//   1. Resolve the "@/" path alias used across the app to "my-app/src".
//   2. Replace side-effecting modules with deterministic test doubles:
//        @/lib/prisma   -> tests/helpers/prisma-mock.mjs
//        @/lib/email    -> tests/helpers/email-mock.mjs
//        @/lib/ai       -> tests/helpers/ai-mock.mjs
//        next/server    -> tests/helpers/next-server-mock.mjs
//   3. Force files under "src/" to be parsed as ES modules (the repo has no
//      "type": "module", but the app source is authored as ESM).
//
// Note: @/lib/auth is intentionally NOT stubbed — the real jose/bcrypt
// implementation is exercised so that auth guards are tested faithfully.
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HELPERS_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HELPERS_DIR, "..", "..");
const SRC_DIR = path.join(ROOT, "src");
const SRC_URL = pathToFileURL(SRC_DIR).href;

const STUBS = {
  "@/lib/prisma": path.join(HELPERS_DIR, "prisma-mock.mjs"),
  "@/lib/email": path.join(HELPERS_DIR, "email-mock.mjs"),
  "@/lib/ai": path.join(HELPERS_DIR, "ai-mock.mjs"),
  "next/server": path.join(HELPERS_DIR, "next-server-mock.mjs"),
  // Bare "fs/promises" (not "node:fs/promises") is only used by
  // /api/upload-image; stubbing it keeps tests off the real filesystem while
  // this loader keeps using the real node:fs/promises for source reading.
  "fs/promises": path.join(HELPERS_DIR, "fs-mock.mjs"),
};

/** Probe common extensions for an extensionless import path. */
function resolveFile(basePath) {
  const candidates = [
    basePath,
    `${basePath}.js`,
    `${basePath}.mjs`,
    `${basePath}.json`,
    path.join(basePath, "index.js"),
    path.join(basePath, "index.mjs"),
  ];
  return candidates.find((candidate) => existsSync(candidate)) || null;
}

export async function resolve(specifier, context, nextResolve) {
  // 1. Deterministic test doubles (must be exact matches).
  if (Object.prototype.hasOwnProperty.call(STUBS, specifier)) {
    return {
      url: pathToFileURL(STUBS[specifier]).href,
      shortCircuit: true,
    };
  }

  // 2. "@/" alias -> src/
  if (specifier.startsWith("@/")) {
    const target = resolveFile(path.join(SRC_DIR, specifier.slice(2)));
    if (!target) {
      throw new Error(`[api-tests] Unable to resolve alias "${specifier}"`);
    }
    return { url: pathToFileURL(target).href, shortCircuit: true };
  }

  return nextResolve(specifier, context);
}

export async function load(url, context, nextLoad) {
  // Parse app source as ESM regardless of the package "type" field.
  if (url.startsWith(SRC_URL) && url.endsWith(".js")) {
    return {
      format: "module",
      source: await readFile(fileURLToPath(url), "utf8"),
      shortCircuit: true,
    };
  }

  return nextLoad(url, context);
}
