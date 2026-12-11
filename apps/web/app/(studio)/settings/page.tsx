import { featureStatus } from "@content-engine/config";
import { connectedPlatforms } from "@content-engine/publishers";
import { SCHEDULE } from "@content-engine/core";
import type { Metadata } from "next";
import { SettingsForm } from "@/components/settings-form";
import { getSettings, isSampleMode } from "@/lib/data";
import { formatDateTime } from "@/lib/format";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage() {
  const view = await getSettings();
  const features = featureStatus();
  const connected = connectedPlatforms();

  return (
    <div className="space-y-8 pt-8 sm:pt-12">
      <header className="rise">
        <p className="text-xs font-semibold uppercase tracking-[0.24em] text-gold">Settings · running costs</p>
        <h1 className="mt-2 font-display text-4xl font-extrabold tracking-tight text-white sm:text-5xl">Control what the engine spends</h1>
        <p className="mt-3 max-w-2xl text-muted">
          How often it scans, how many videos it makes, which sources and models it uses. The worker reads these at the start of every run,
          so a change applies from the next scan, with no restart.
        </p>
        {isSampleMode() && (
          <p className="mt-4 max-w-2xl rounded-2xl border border-warn/30 bg-warn/5 px-4 py-3 text-sm text-warn">
            Sample mode: no database is connected, so saved settings live in memory and reset when the app restarts.
          </p>
        )}
      </header>

      <SettingsForm
        initial={view}
        savedLabel={view.updatedAt ? formatDateTime(view.updatedAt) : null}
        timeZone={SCHEDULE.timezone}
        keys={{ xTrends: features.xApi, googleTrends: true, youtube: features.youtube, newsFeeds: true, fixtures: features.football }}
        xConfigured={features.xApi}
        connected={{
          youtube: connected.includes("youtube"),
          instagram: connected.includes("instagram"),
          tiktok: connected.includes("tiktok"),
        }}
      />
    </div>
  );
}
