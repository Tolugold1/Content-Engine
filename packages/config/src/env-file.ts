import { existsSync } from "node:fs";
import path from "node:path";

/** The repository root's `.env`, found by walking up to `pnpm-workspace.yaml`; null if there is none. */
export function findRootEnvFile(start: string = process.cwd()): string | null {
  for (let dir = path.resolve(start); ; dir = path.dirname(dir)) {
    if (existsSync(path.join(dir, "pnpm-workspace.yaml"))) {
      const file = path.join(dir, ".env");
      return existsSync(file) ? file : null;
    }
    if (path.dirname(dir) === dir) return null;
  }
}

/**
 * Loads the root `.env` for processes started with pnpm scripts (the worker,
 * the Telegram scripts, evals). Values already in the environment win, so
 * Docker's env_file and real environment variables are never overridden.
 * The dashboard uses Next.js's own `apps/web/.env.local` instead.
 */
export function loadRootEnv(start?: string): string | null {
  const file = findRootEnvFile(start);
  if (file) process.loadEnvFile(file);
  return file;
}
