import { featureStatus } from "@content-engine/config";
import { connectionStatuses, redirectUri } from "@content-engine/publishers";
import { SCHEDULE } from "@content-engine/core";
import type { Metadata } from "next";
import { ConnectedAccounts } from "@/components/connected-accounts";
import { SettingsForm } from "@/components/settings-form";
import { appUrl, connectionStore } from "@/lib/connections";
import { getSettings, isSampleMode } from "@/lib/data";
import { formatDateTime } from "@/lib/format";

export const metadata: Metadata = { title: "Settings" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;
const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

export default async function SettingsPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const view = await getSettings();
  const features = featureStatus();
  // A missing table (migration not run yet) or a database hiccup must not take the whole Settings page down.
  let connectionsError: string | null = null;
  const statuses = await connectionStatuses(connectionStore()).catch((error: unknown) => {
    console.error("[settings] connected accounts unavailable:", error);
    connectionsError =
      "Connected accounts can't load yet. In Supabase → SQL Editor, run supabase/migrations/20261215000000_platform_connections.sql, then reload.";
    return [];
  });
  const connections = statuses.map((status) => ({ ...status, redirectUri: redirectUri(appUrl(), status.platform) }));
  const isConnected = (platform: string) => statuses.some((status) => status.platform === platform && status.connected);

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

      <ConnectedAccounts
        connections={connections}
        banner={{ connected: first(params.connected), error: connectionsError ?? first(params.connectError) }}
      />

      <SettingsForm
        initial={view}
        savedLabel={view.updatedAt ? formatDateTime(view.updatedAt) : null}
        timeZone={SCHEDULE.timezone}
        keys={{ xTrends: features.xApi, googleTrends: true, youtube: features.youtube, newsFeeds: true, fixtures: features.football }}
        xConfigured={features.xApi}
        connected={{
          youtube: isConnected("youtube"),
          instagram: isConnected("instagram"),
          tiktok: isConnected("tiktok"),
        }}
      />
    </div>
  );
}
