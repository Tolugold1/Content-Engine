/**
 * Import first in a process entry point (`import "@content-engine/config/load-env";`)
 * so the root `.env` is in place before any module reads the environment.
 */
import { loadRootEnv } from "./env-file";

loadRootEnv();
