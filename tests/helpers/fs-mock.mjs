// Stand-in for "fs/promises".
//
// /api/upload-image writes uploaded files into public/uploads. Unit tests must
// never touch the real filesystem, so this double records the calls and
// resolves successfully. Tests can assert on the captured arguments.
import { createSpy } from "./spies.mjs";

export const writeFile = createSpy(async () => undefined);
export const mkdir = createSpy(async () => undefined);
export const readFile = createSpy(async () => "");
export const unlink = createSpy(async () => undefined);
export const stat = createSpy(async () => ({ isFile: () => true }));

export const fsSpies = { writeFile, mkdir, readFile, unlink, stat };

export function resetFsMock() {
  for (const spy of Object.values(fsSpies)) spy.mockReset();
}

export default { writeFile, mkdir, readFile, unlink, stat };
