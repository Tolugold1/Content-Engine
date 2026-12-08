import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { findRootEnvFile, loadRootEnv } from "./env-file";

const root = mkdtempSync(path.join(tmpdir(), "env-file-"));
const nested = path.join(root, "apps", "worker");
mkdirSync(nested, { recursive: true });
writeFileSync(path.join(root, "pnpm-workspace.yaml"), "packages: []\n");

afterEach(() => vi.unstubAllEnvs());
afterAll(() => rmSync(root, { recursive: true, force: true }));

describe("root .env loading", () => {
  it("returns null when the repository has no .env", () => {
    expect(findRootEnvFile(nested)).toBeNull();
    expect(loadRootEnv(nested)).toBeNull();
  });

  it("finds the root .env from a package folder and keeps values already set", () => {
    writeFileSync(path.join(root, ".env"), "ENV_FILE_TEST_NEW=from-file\nENV_FILE_TEST_SET=from-file\n");
    vi.stubEnv("ENV_FILE_TEST_NEW", undefined);
    vi.stubEnv("ENV_FILE_TEST_SET", "from-environment");

    expect(loadRootEnv(nested)).toBe(path.join(root, ".env"));
    expect(process.env.ENV_FILE_TEST_NEW).toBe("from-file");
    expect(process.env.ENV_FILE_TEST_SET).toBe("from-environment");
  });
});
