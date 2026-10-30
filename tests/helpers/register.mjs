// Registers the API-test ESM loader hooks.
//
// Usage (see package.json "test" script):
//   node --import ./tests/helpers/register.mjs --test "tests/**/*.test.mjs"
//
// NOTE: the glob must stay QUOTED. On Node.js 21+ the --test path argument is
// treated as a glob pattern, so a bare directory ("tests/") is matched as a
// literal path and then imported as a module, which fails with
// ERR_UNSUPPORTED_DIR_IMPORT. Quoting also stops the shell (npm runs scripts
// through `sh -c`) from expanding the pattern itself.
//
// The loader lets the Next.js API route modules (plain ESM written in .js
// files, using the "@/" path alias) be imported directly by Node's built-in
// test runner, while swapping out the side-effecting modules (Prisma, email,
// HuggingFace AI, next/server) for deterministic test doubles.
import { register } from "node:module";

// Silence application logging while the suite runs.
//
// The API routes log every failure path (e.g.
// `console.error("Get products error:", error)`), and @/lib/auth logs failed
// token verifications. The tests deliberately exercise exactly those paths —
// the "returns 500 when ..." and "rejects an invalid token" cases — so without
// this the run interleaves dozens of stack traces with the reporter output and
// buries any genuine failure.
//
// Nothing in the suite asserts on console output, and Node's test reporter
// writes to its own streams rather than through console.*, so real failures and
// crashes (which Node prints directly to stderr) are still reported.
//
// Run `npm run test:verbose` (or set TEST_VERBOSE=1) to restore the original
// console output when debugging a specific test.
if (!process.env.TEST_VERBOSE) {
  const noop = () => {};
  console.log = noop;
  console.info = noop;
  console.warn = noop;
  console.debug = noop;
  console.error = noop;
}

// `import.meta.url` is ALREADY a file:// URL, so it can be passed straight
// through as the parent URL. Wrapping it in pathToFileURL() would treat the
// "file://..." string as a filesystem path and re-encode it, producing a
// broken parent URL (e.g. ".../my-app/file:/.../register.mjs") and an
// ERR_MODULE_NOT_FOUND for ./loader.mjs — especially on paths containing
// spaces such as "Deshi Bazar".
register("./loader.mjs", import.meta.url);
