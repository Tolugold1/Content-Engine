"use client";

import {
  AUTO_POST_PLATFORMS,
  type AutoPostPlatform,
  SCHEDULE,
  CLAUDE_MODELS,
  COST_PROFILES,
  CostSettingsSchema,
  estimateMonthlyCost,
  matchProfile,
  MODEL_PRICES,
  modelLabel,
  scansPerDay,
  SOURCE_KEYS,
  type CostProfileName,
  type CostSettings,
  type SourceKey,
} from "@content-engine/core";
import type { SettingsView } from "@content-engine/services";
import { RotateCcw, Save } from "lucide-react";
import { useMemo, useState, useTransition } from "react";
import { saveSettingsAction, type ActionResult } from "@/lib/actions";
import { formatUsd } from "@/lib/format";
import { KeyBadge, NumberInput, Row, Section, Select, Toggle } from "./settings-fields";

const PRESETS: Array<{ name: CostProfileName; title: string; blurb: string }> = [
  { name: "standard", title: "Standard", blurb: "3 videos a day, hourly scans, Opus writes and checks." },
  { name: "lean", title: "Lean", blurb: "1 video a day, scans every 3 hours, Sonnet writes and checks." },
];

const SOURCE_COPY: Record<SourceKey, { label: string; hint: string }> = {
  xTrends: { label: "X trends (Nigeria)", hint: "Paid per request on the X API." },
  googleTrends: { label: "Google Trends (Nigeria)", hint: "Free." },
  youtube: { label: "YouTube most popular (Nigeria)", hint: "Free with a YouTube Data API key." },
  newsFeeds: { label: "News RSS feeds", hint: "Free." },
  fixtures: { label: "Football fixtures", hint: "Free tier of football-data.org." },
};

const STAGES: Array<{ key: keyof CostSettings["models"]; label: string; hint: string }> = [
  { key: "triage", label: "Trend triage and reactions", hint: "Runs on every scan. Haiku is plenty." },
  { key: "research", label: "Research (web search)", hint: "Finds outlets that confirm the story." },
  { key: "writer", label: "Script writer", hint: "The voice of the video." },
  { key: "judge", label: "Claim check", hint: "Checks every claim against the evidence." },
  { key: "vision", label: "Screenshot reading", hint: "Reads views from a screenshot when you paste one." },
];

const AUTO_POST_COPY: Record<AutoPostPlatform, { label: string; hint: string; setup: string }> = {
  youtube: {
    label: "YouTube Shorts",
    hint: "Uploads to your channel, marked as AI-voice content.",
    setup: "Add the YouTube keys from RUNBOOK “Auto-posting”.",
  },
  instagram: { label: "Instagram Reels", hint: "Publishes a Reel to your business account.", setup: "Coming in the next update." },
  tiktok: { label: "TikTok", hint: "Publishes to your TikTok account.", setup: "Coming in the next update." },
};

const CHECKPOINTS = [6, 24, 72, 168];
const EVERY_HOURS = [1, 2, 3, 4, 6, 8, 12];
const hourLabel = (hour: number) => `${String(hour).padStart(2, "0")}:00`;
const HOURS = Array.from({ length: 24 }, (_, hour) => ({ value: hour, label: hourLabel(hour) }));
function checkpointLabel(hours: number): string {
  if (hours < 1) return `${Math.round(hours * 60)} minutes`;
  return hours % 24 === 0 ? `${hours / 24} day${hours === 24 ? "" : "s"}` : `${hours} hours`;
}

const MODEL_OPTIONS = CLAUDE_MODELS.map((model) => {
  const price = MODEL_PRICES[model]!;
  return { value: model, label: `${modelLabel(model)} · ${formatUsd(price.input)}/${formatUsd(price.output)} per M tokens` };
});

/** Field names for validation messages, keyed by the schema path. */
const FIELD_LABEL: Record<string, string> = {
  videosPerDay: "Videos per day",
  "scan.lastHour": "Scan until",
  minScore: "Minimum score",
  xReactionsPerStory: "X reactions per story",
  researchSearches: "Searches per story",
  metricsCheckpointHours: "Metrics checks",
};

export function SettingsForm({
  initial,
  savedLabel,
  timeZone,
  keys,
  xConfigured,
  connected,
}: {
  initial: SettingsView;
  savedLabel: string | null;
  timeZone: string;
  keys: Record<SourceKey, boolean>;
  xConfigured: boolean;
  /** Which platforms have working keys, so they can actually be posted to. */
  connected: Record<AutoPostPlatform, boolean>;
}) {
  const [costs, setCosts] = useState<CostSettings>(initial.costs);
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<ActionResult | null>(null);

  const parsed = CostSettingsSchema.safeParse(costs);
  const issues = parsed.success ? [] : parsed.error.issues;
  const profile = matchProfile(costs);
  const dirty = JSON.stringify(costs) !== JSON.stringify(initial.costs);
  const estimate = useMemo(
    () => (parsed.success ? estimateMonthlyCost(costs, { xConfigured }) : null),
    [costs, parsed.success, xConfigured],
  );

  function update(change: (draft: CostSettings) => void) {
    setResult(null);
    setCosts((current) => {
      const next = structuredClone(current);
      change(next);
      return next;
    });
  }

  function save() {
    startTransition(async () => setResult(await saveSettingsAction(costs)));
  }

  const scanHours = parsed.success
    ? Array.from({ length: scansPerDay(costs.scan) }, (_, i) => costs.scan.firstHour + i * costs.scan.everyHours)
    : [];

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_340px] lg:items-start">
      <div className="space-y-6">
        <section aria-label="Presets" className="grid gap-3 sm:grid-cols-2">
          {PRESETS.map((preset) => {
            const active = profile === preset.name;
            return (
              <button
                key={preset.name}
                type="button"
                aria-pressed={active}
                onClick={() =>
                  update((draft) =>
                    Object.assign(draft, structuredClone(COST_PROFILES[preset.name]), { paused: draft.paused, autoPost: draft.autoPost }),
                  )
                }
                className={`glass flex flex-col justify-start rounded-[20px] p-4 text-left transition-colors ${active ? "border-gold/60 bg-gold/10" : "hover:border-gold/30"}`}
              >
                <span className="flex items-center justify-between">
                  <span className="font-display text-lg font-bold text-white">{preset.title}</span>
                  {active && <span className="text-xs font-semibold uppercase tracking-wider text-gold">Selected</span>}
                </span>
                <span className="mt-1 block text-sm text-muted">{preset.blurb}</span>
              </button>
            );
          })}
          <p className="text-xs text-muted sm:col-span-2">
            {profile === "custom"
              ? "Custom: you've changed some settings from the presets."
              : "Pick a preset, then fine-tune anything below."}
          </p>
        </section>

        <Section title="Schedule" hint={`Times are ${timeZone}. The worker wakes every hour and only scans in the hours you allow.`}>
          <Row label="Pause the engine" hint="Stops scheduled scans. “Scan now” on the Studio page still works." htmlFor="paused">
            <Toggle
              id="paused"
              label="Pause the engine"
              checked={costs.paused}
              onChange={(value) => update((draft) => void (draft.paused = value))}
            />
          </Row>
          <Row
            label="Videos per day"
            hint="The most it will make in a day. Each one costs Claude, voice and X calls."
            htmlFor="videosPerDay"
          >
            <NumberInput
              id="videosPerDay"
              value={costs.videosPerDay}
              min={0}
              max={10}
              onChange={(value) => update((draft) => void (draft.videosPerDay = value))}
            />
          </Row>
          <Row label="Scan from" htmlFor="firstHour">
            <Select
              id="firstHour"
              value={costs.scan.firstHour}
              options={HOURS}
              onChange={(value) => update((draft) => void (draft.scan.firstHour = value))}
            />
          </Row>
          <Row label="Scan until" htmlFor="lastHour">
            <Select
              id="lastHour"
              value={costs.scan.lastHour}
              options={HOURS}
              onChange={(value) => update((draft) => void (draft.scan.lastHour = value))}
            />
          </Row>
          <Row
            label="Scan every"
            hint={scanHours.length ? `${scanHours.length} scans a day: ${scanHours.map(hourLabel).join(", ")}` : undefined}
            htmlFor="everyHours"
          >
            <Select
              id="everyHours"
              value={costs.scan.everyHours}
              options={EVERY_HOURS.map((hours) => ({ value: hours, label: hours === 1 ? "Hour" : `${hours} hours` }))}
              onChange={(value) => update((draft) => void (draft.scan.everyHours = value))}
            />
          </Row>
        </Section>

        <Section title="Story selection">
          <Row label="Minimum score" hint="Out of 10. Higher means fewer, stronger stories and less spend." htmlFor="minScore">
            <NumberInput
              id="minScore"
              value={costs.minScore}
              min={1}
              max={10}
              step={0.5}
              onChange={(value) => update((draft) => void (draft.minScore = value))}
            />
          </Row>
        </Section>

        <Section
          title="Auto-posting"
          hint={`After you approve a video it is posted for you at the next of ${SCHEDULE.postingSlots.join(", ")} (${SCHEDULE.timezone}). Nothing is posted until you approve it. Switching this off before that time cancels the post.`}
        >
          <Row
            label="Post approved videos automatically"
            hint="Off: you get a posting kit on Telegram and post by hand."
            htmlFor="autopost"
          >
            <Toggle
              id="autopost"
              label="Post approved videos automatically"
              checked={costs.autoPost.enabled}
              onChange={(value) => update((draft) => void (draft.autoPost.enabled = value))}
            />
          </Row>
          {AUTO_POST_PLATFORMS.map((platform) => {
            const copy = AUTO_POST_COPY[platform];
            const on = costs.autoPost.platforms.includes(platform);
            return (
              <Row
                key={platform}
                label={copy.label}
                hint={connected[platform] ? copy.hint : `Not connected yet. ${copy.setup}`}
                htmlFor={`autopost-${platform}`}
              >
                <Toggle
                  id={`autopost-${platform}`}
                  label={`Post to ${copy.label}`}
                  checked={on && connected[platform]}
                  disabled={!connected[platform]}
                  onChange={(value) =>
                    update((draft) => {
                      draft.autoPost.platforms = value
                        ? [...new Set([...draft.autoPost.platforms, platform])]
                        : draft.autoPost.platforms.filter((item) => item !== platform);
                    })
                  }
                />
              </Row>
            );
          })}
        </Section>

        <Section title="Sources" hint="Where the scout looks for trends. Turning off a paid source saves money; free ones cost nothing.">
          {SOURCE_KEYS.map((key) => (
            <Row
              key={key}
              label={SOURCE_COPY[key].label}
              hint={
                <>
                  {SOURCE_COPY[key].hint}
                  <KeyBadge configured={keys[key]} />
                </>
              }
              htmlFor={`source-${key}`}
            >
              <Toggle
                id={`source-${key}`}
                label={SOURCE_COPY[key].label}
                checked={costs.sources[key]}
                onChange={(value) => update((draft) => void (draft.sources[key] = value))}
              />
            </Row>
          ))}
        </Section>

        <Section title="Research and reactions">
          <Row label="X reactions per story" hint="Posts read to capture how people are reacting. 0 turns it off." htmlFor="xReactions">
            <NumberInput
              id="xReactions"
              value={costs.xReactionsPerStory}
              min={0}
              max={100}
              step={5}
              onChange={(value) => update((draft) => void (draft.xReactionsPerStory = value))}
            />
          </Row>
          <Row label="Searches per story" hint="Web searches during research, at $0.01 each. 1 to 5." htmlFor="researchSearches">
            <NumberInput
              id="researchSearches"
              value={costs.researchSearches}
              min={1}
              max={5}
              onChange={(value) => update((draft) => void (draft.researchSearches = value))}
            />
          </Row>
        </Section>

        <Section title="Claude models" hint="Prices are input/output per million tokens. Opus is the strongest, Haiku the cheapest.">
          {STAGES.map((stage) => (
            <Row key={stage.key} label={stage.label} hint={stage.hint} htmlFor={`model-${stage.key}`}>
              <Select
                id={`model-${stage.key}`}
                value={costs.models[stage.key]}
                options={MODEL_OPTIONS}
                onChange={(value) => update((draft) => void (draft.models[stage.key] = value))}
              />
            </Row>
          ))}
        </Section>

        <Section title="Metrics checks" hint="When to read views and likes after you mark a video posted. Each check reads the post on X.">
          <div className="flex flex-wrap gap-2" role="group" aria-label="Metrics checks">
            {[...new Set([...CHECKPOINTS, ...costs.metricsCheckpointHours])]
              .sort((a, b) => a - b)
              .map((hours) => {
                const on = costs.metricsCheckpointHours.includes(hours);
                return (
                  <button
                    key={hours}
                    type="button"
                    aria-pressed={on}
                    onClick={() =>
                      update((draft) => {
                        draft.metricsCheckpointHours = on
                          ? draft.metricsCheckpointHours.filter((value) => value !== hours)
                          : [...draft.metricsCheckpointHours, hours].sort((a, b) => a - b);
                      })
                    }
                    className={`rounded-full border px-3.5 py-1.5 text-sm transition-colors ${
                      on ? "border-gold/60 bg-gold/15 text-gold-light" : "border-white/10 text-muted hover:text-cream"
                    }`}
                  >
                    After {checkpointLabel(hours)}
                  </button>
                );
              })}
          </div>
        </Section>
      </div>

      <aside className="space-y-4 lg:sticky lg:top-24" aria-label="Estimate and save">
        <section className="glass rounded-[24px] p-5">
          <p className="text-xs font-medium uppercase tracking-[0.14em] text-muted">Estimated monthly cost</p>
          {estimate ? (
            <>
              <p className="mt-2 font-display text-4xl font-bold tabular-nums text-white">
                ${Math.round(estimate.total[0])}–{Math.round(estimate.total[1])}
              </p>
              <dl className="mt-4 space-y-2 text-sm">
                <CostLine label="Claude API" value={formatUsd(estimate.claude)} />
                <CostLine label={xConfigured ? "X API" : "X API (no key yet)"} value={formatUsd(estimate.x)} />
                <CostLine label={`ElevenLabs (${estimate.voice.plan})`} value={formatUsd(estimate.voice.usd)} />
                <CostLine label="Server and domain" value={`$${estimate.fixed[0]}–${estimate.fixed[1]}`} />
              </dl>
              <p className="mt-4 border-t border-white/8 pt-3 text-xs text-muted">
                About {formatUsd(estimate.perVideo)} of Claude per video. Voice needs about{" "}
                {Math.round(estimate.voice.creditsNeeded / 1000)}k characters a month. Real spend shows on Insights.
              </p>
            </>
          ) : (
            <p className="mt-3 text-sm text-warn">Fix the settings listed below to see an estimate.</p>
          )}
        </section>

        <section className="glass rounded-[24px] p-5">
          {issues.length > 0 && (
            <ul className="mb-3 space-y-1 text-sm text-bad">
              {issues.map((issue) => {
                const path = issue.path.join(".");
                return <li key={path + issue.message}>{`${FIELD_LABEL[path] ?? path}: ${issue.message}`}</li>;
              })}
            </ul>
          )}
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-gold flex-1" onClick={save} disabled={pending || !dirty || !parsed.success}>
              <Save className="h-4 w-4" aria-hidden />
              {pending ? "Saving…" : "Save settings"}
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => update((draft) => Object.assign(draft, structuredClone(initial.costs)))}
              disabled={pending || !dirty}
              aria-label="Undo unsaved changes"
            >
              <RotateCcw className="h-4 w-4" aria-hidden />
            </button>
          </div>
          <p aria-live="polite" className={`mt-3 text-sm ${result?.ok ? "text-ok" : "text-bad"}`}>
            {result ? (result.ok ? result.message : result.error) : ""}
          </p>
          <p className="mt-1 text-xs text-muted">
            {dirty ? "Unsaved changes. " : ""}
            {savedLabel ? `Last saved ${savedLabel}.` : "Not saved yet: using the COST_PROFILE default from .env."}
          </p>
        </section>
      </aside>
    </div>
  );
}

function CostLine({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-muted">{label}</dt>
      <dd className="tabular-nums text-cream">{value}</dd>
    </div>
  );
}
