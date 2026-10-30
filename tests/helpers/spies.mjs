// Tiny, dependency-free spy implementation with a jest-like surface.
//
// node:test ships mock.fn() but without `mockResolvedValue`-style helpers, so
// this module provides a small, predictable spy that keeps the test files
// readable and keeps the suite free of third-party test libraries.

export function createSpy(defaultImpl = async () => undefined) {
  const calls = [];
  let implementation = defaultImpl;
  let onceQueue = [];

  const spy = async (...args) => {
    calls.push(args);
    const next = onceQueue.length > 0 ? onceQueue.shift() : implementation;
    return next(...args);
  };

  Object.defineProperties(spy, {
    calls: { value: calls },
    callCount: { value: () => calls.length },
    lastCall: { value: () => calls[calls.length - 1] },
    calledWith: {
      value: (...expected) =>
        calls.some(
          (args) => JSON.stringify(args) === JSON.stringify(expected),
        ),
    },
    firstArg: { value: () => calls[0]?.[0] },
    lastArg: { value: () => calls[calls.length - 1]?.[0] },
  });

  spy.mockImplementation = (fn) => {
    implementation = fn;
    return spy;
  };
  spy.mockResolvedValue = (value) => {
    implementation = async () => value;
    return spy;
  };
  spy.mockResolvedValueOnce = (value) => {
    onceQueue.push(async () => value);
    return spy;
  };
  spy.mockRejectedValue = (error) => {
    implementation = async () => {
      throw error;
    };
    return spy;
  };
  spy.mockReturnValue = (value) => {
    implementation = () => value;
    return spy;
  };
  spy.mockReset = () => {
    calls.length = 0;
    onceQueue = [];
    implementation = defaultImpl;
    return spy;
  };

  return spy;
}

export default createSpy;
