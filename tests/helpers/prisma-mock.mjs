// In-memory, dependency-free Prisma test double.
//
// Every model method is a spy (see ./spies.mjs) so individual tests can
// override return values per call, e.g.:
//
//   prisma.user.findUnique.mockResolvedValue({ id: "u1", ... });
//
// A Proxy lazily materialises model doubles, so any model the routes touch
// (present or future) is available without maintenance.
import { createSpy } from "./spies.mjs";

const MODEL_METHODS = [
  "findUnique",
  "findUniqueOrThrow",
  "findFirst",
  "findFirstOrThrow",
  "findMany",
  "create",
  "createMany",
  "createManyAndReturn",
  "update",
  "updateMany",
  "upsert",
  "delete",
  "deleteMany",
  "count",
  "aggregate",
  "groupBy",
];

/** Default behaviour mirroring an empty, healthy database. */
const DEFAULT_IMPLS = {
  findUnique: async () => null,
  findUniqueOrThrow: async () => null,
  findFirst: async () => null,
  findFirstOrThrow: async () => null,
  findMany: async () => [],
  create: async (args) => ({ id: "generated-id", ...(args?.data || {}) }),
  createMany: async () => ({ count: 0 }),
  createManyAndReturn: async () => [],
  update: async (args) => ({ id: args?.where?.id, ...(args?.data || {}) }),
  updateMany: async () => ({ count: 1 }),
  upsert: async (args) => ({ id: args?.where?.id, ...(args?.create || {}) }),
  delete: async (args) => ({ id: args?.where?.id }),
  deleteMany: async () => ({ count: 1 }),
  count: async () => 0,
  aggregate: async () => ({ _sum: {}, _avg: {}, _min: {}, _max: {}, _count: 0 }),
  groupBy: async () => [],
};

function createModelDouble(name) {
  const model = { __modelName: name };
  for (const method of MODEL_METHODS) {
    const spy = createSpy(DEFAULT_IMPLS[method]);
    spy.__model = name;
    spy.__method = method;
    model[method] = spy;
  }
  return model;
}

const models = new Map();

/** All Prisma delegates that have been touched so far. */
export function getModelDoubles() {
  return models;
}

/**
 * Reset every model spy back to its default (empty-database) behaviour.
 * Called automatically from tests/helpers/harness.mjs beforeEach.
 */
export function resetPrismaMock() {
  for (const model of models.values()) {
    for (const method of MODEL_METHODS) {
      model[method].mockReset();
    }
  }
}

const transactionSpy = createSpy(async (arg) => {
  if (typeof arg === "function") return arg(prismaMock);
  if (Array.isArray(arg)) return Promise.all(arg);
  return undefined;
});

const rawSpy = createSpy(async () => []);
const executeRawSpy = createSpy(async () => 0);
const connectSpy = createSpy(async () => undefined);
const disconnectSpy = createSpy(async () => undefined);

const root = {
  $transaction: transactionSpy,
  $queryRaw: rawSpy,
  $queryRawUnsafe: rawSpy,
  $executeRaw: executeRawSpy,
  $executeRawUnsafe: executeRawSpy,
  $connect: connectSpy,
  $disconnect: disconnectSpy,
  $on: createSpy(async () => undefined),
  $extends: () => prismaMock,
};

const prismaMock = new Proxy(root, {
  get(target, prop) {
    if (typeof prop !== "string") return target[prop];
    if (prop.startsWith("$")) return target[prop];
    if (prop === "then") return undefined; // keep it non-thenable
    if (!models.has(prop)) {
      models.set(prop, createModelDouble(prop));
    }
    return models.get(prop);
  },
  has(target, prop) {
    return typeof prop === "string" ? true : prop in target;
  },
});

export const prisma = prismaMock;
export default prismaMock;
