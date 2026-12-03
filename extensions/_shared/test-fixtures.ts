import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";

export function fakeRex(directory: string): void {
  writeFileSync(join(directory, "rex"), "#!/bin/sh\nexit 0\n", { mode: 0o700 });
}

/** Test CLI discovery without depending on the machine running the suite. */
export function stubRexOnPath(): () => void {
  const dir = mkdtempSync(join(tmpdir(), "pi-test-rex-"));
  fakeRex(dir);
  const previous = process.env.PATH;
  process.env.PATH = `${dir}${delimiter}${previous ?? ""}`;
  return () => {
    if (previous === undefined) delete process.env.PATH;
    else process.env.PATH = previous;
    rmSync(dir, { recursive: true, force: true });
  };
}
