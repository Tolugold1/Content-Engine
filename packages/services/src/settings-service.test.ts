import { COST_PROFILES } from "@content-engine/core";
import { MemoryRepository } from "@content-engine/db";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ZodError } from "zod";
import { getActiveCosts, getSettingsView, saveCosts } from "./settings-service";

describe("settings service", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("falls back to the .env profile until settings are saved", async () => {
    vi.stubEnv("COST_PROFILE", "standard");
    const repo = new MemoryRepository({ seed: false });
    const view = await getSettingsView(repo);
    expect(view.updatedAt).toBeNull();
    expect(view.profile).toBe("standard");
    expect(await getActiveCosts(repo)).toEqual(COST_PROFILES.standard);
  });

  it("saves valid settings and names the preset they match", async () => {
    const repo = new MemoryRepository({ seed: false });
    const saved = await saveCosts({ ...COST_PROFILES.lean, paused: true }, repo);
    expect(saved.profile).toBe("lean");
    expect(saved.updatedAt).toEqual(expect.any(String));
    expect((await getActiveCosts(repo)).paused).toBe(true);

    const custom = await saveCosts({ ...COST_PROFILES.lean, videosPerDay: 2 }, repo);
    expect(custom.profile).toBe("custom");
    expect((await getSettingsView(repo)).costs.videosPerDay).toBe(2);
  });

  it("rejects invalid settings without saving them", async () => {
    const repo = new MemoryRepository({ seed: false });
    const scanBackwards = { ...COST_PROFILES.standard, scan: { firstHour: 20, lastHour: 8, everyHours: 1 } };
    await expect(saveCosts(scanBackwards, repo)).rejects.toBeInstanceOf(ZodError);
    await expect(saveCosts({ ...COST_PROFILES.standard, videosPerDay: 50 }, repo)).rejects.toBeInstanceOf(ZodError);
    expect(await repo.getSettings()).toBeNull();
  });
});
