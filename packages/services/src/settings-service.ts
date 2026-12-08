import { CostSettingsSchema, defaultCosts, matchProfile, type CostSettings, type StoredSettings } from "@content-engine/core";
import { getRepository, type Repository } from "@content-engine/db";

/** What the Settings page and GET /api/settings show. `updatedAt` is null until settings are first saved. */
export type SettingsView = Omit<StoredSettings, "updatedAt"> & { updatedAt: string | null };

/**
 * The cost settings in force right now: what was saved on the dashboard, or
 * the COST_PROFILE default from .env until something is saved. The worker
 * calls this at the start of every run, so changes apply from the next scan.
 */
export async function getActiveCosts(repo: Repository = getRepository()): Promise<CostSettings> {
  return (await repo.getSettings())?.costs ?? defaultCosts();
}

/** Active settings plus whether and when they were saved. */
export async function getSettingsView(repo: Repository = getRepository()): Promise<SettingsView> {
  const stored = await repo.getSettings();
  const costs = stored?.costs ?? defaultCosts();
  return { profile: matchProfile(costs), costs, updatedAt: stored?.updatedAt ?? null };
}

/** Validates and saves settings in one write. Throws a ZodError for invalid input. */
export async function saveCosts(input: unknown, repo: Repository = getRepository()): Promise<SettingsView> {
  const costs = CostSettingsSchema.parse(input);
  return repo.saveSettings({ profile: matchProfile(costs), costs });
}
