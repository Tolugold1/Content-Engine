"use client";

import type { AutoPostPlatform, ConnectionStatus } from "@content-engine/core";
import { Check, Copy, Link2, Unlink } from "lucide-react";
import { useState, useTransition } from "react";
import { disconnectAccountAction, saveConnectionKeysAction, type ActionResult } from "@/lib/actions";
import { CONNECTION_GUIDES } from "./connection-guides";
import { inputClass, Section } from "./settings-fields";

export type ConnectionView = ConnectionStatus & { redirectUri: string };

/**
 * Connected accounts: paste each platform's app keys once, press Connect, sign in, and the app can post there.
 * Tokens never reach the browser; only the status does.
 */
export function ConnectedAccounts({
  connections,
  banner,
}: {
  connections: ConnectionView[];
  banner: { connected?: string; error?: string };
}) {
  return (
    <div id="connected-accounts" className="scroll-mt-24">
      <Section
        title="Connected accounts"
        hint="Connect each account once and approved videos are posted there for you. Each platform needs a free developer app; the steps are under each one."
      >
        {banner.connected && (
          <p className="rounded-2xl border border-ok/30 bg-ok/5 px-4 py-3 text-sm text-ok">Connected {banner.connected}.</p>
        )}
        {banner.error && <p className="rounded-2xl border border-bad/30 bg-bad/5 px-4 py-3 text-sm text-bad">{banner.error}</p>}
        {connections.map((connection) => (
          <AccountCard key={connection.platform} connection={connection} />
        ))}
      </Section>
    </div>
  );
}

function AccountCard({ connection }: { connection: ConnectionView }) {
  const { platform } = connection;
  const guide = CONNECTION_GUIDES[platform];
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<ActionResult | null>(null);
  const [keys, setKeys] = useState({ clientId: "", clientSecret: "" });

  const state = connection.connected ? "connected" : connection.note ? "attention" : connection.hasAppKeys ? "ready" : "setup";
  const badge = {
    connected: { text: connection.accountName ? `Connected · ${connection.accountName}` : "Connected", className: "border-ok/40 text-ok" },
    attention: { text: "Needs attention", className: "border-warn/40 text-warn" },
    ready: { text: "Ready to connect", className: "border-gold/40 text-gold" },
    setup: { text: "Not set up", className: "border-white/15 text-muted" },
  }[state];

  function saveKeys() {
    startTransition(async () => {
      const outcome = await saveConnectionKeysAction(platform, keys);
      setResult(outcome);
      if (outcome.ok) setKeys({ clientId: "", clientSecret: "" });
    });
  }

  function signOut() {
    if (!window.confirm(`Disconnect ${guide.label}? Auto-posting to it stops until you connect again.`)) return;
    startTransition(async () => setResult(await disconnectAccountAction(platform)));
  }

  return (
    <article className="rounded-2xl border border-white/10 bg-black/20 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-display text-base font-bold text-white">{guide.label}</h3>
          <span className={`mt-1 inline-block rounded-full border px-2 py-0.5 text-[11px] font-medium ${badge.className}`}>
            {badge.text}
          </span>
        </div>
        <div className="flex flex-wrap gap-2">
          {connection.hasAppKeys && (
            <a className={`btn ${connection.connected ? "btn-ghost" : "btn-gold"}`} href={`/api/connections/${platform}/start`}>
              <Link2 className="h-4 w-4" aria-hidden />
              {connection.connected || connection.note ? "Reconnect" : "Connect"}
            </a>
          )}
          {(connection.connected || connection.note) && (
            <button type="button" className="btn btn-ghost" onClick={signOut} disabled={pending}>
              <Unlink className="h-4 w-4" aria-hidden />
              Disconnect
            </button>
          )}
        </div>
      </div>
      {connection.note && <p className="mt-2 text-sm text-warn">{connection.note}</p>}

      <details className="group mt-3" open={!connection.hasAppKeys}>
        <summary className="cursor-pointer text-sm font-medium text-cream/80 hover:text-cream">
          {connection.hasAppKeys ? "App keys and setup steps" : "Set it up (one time, about 10 minutes)"}
        </summary>
        <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-sm text-muted">
          {guide.steps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
        <p className="mt-2 text-sm text-muted">
          Open the{" "}
          <a className="text-gold underline-offset-2 hover:underline" href={guide.console} target="_blank" rel="noreferrer">
            developer console
          </a>
          . {guide.headsUp}
        </p>

        <RedirectAddress platform={platform} value={connection.redirectUri} />

        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <KeyField
            id={`${platform}-id`}
            label={guide.idLabel}
            value={keys.clientId}
            placeholder={connection.hasAppKeys ? "Saved · type to replace" : ""}
            onChange={(clientId) => setKeys((current) => ({ ...current, clientId }))}
          />
          <KeyField
            id={`${platform}-secret`}
            label={guide.secretLabel}
            secret
            value={keys.clientSecret}
            placeholder={connection.hasAppKeys ? "Saved · type to replace" : ""}
            onChange={(clientSecret) => setKeys((current) => ({ ...current, clientSecret }))}
          />
        </div>
        <div className="mt-3 flex items-center gap-3">
          <button
            type="button"
            className="btn btn-ghost"
            onClick={saveKeys}
            disabled={pending || (!keys.clientId.trim() && !keys.clientSecret.trim())}
          >
            {pending ? "Saving…" : "Save keys"}
          </button>
        </div>
      </details>
      <p aria-live="polite" className={`mt-2 text-sm ${result?.ok ? "text-ok" : "text-bad"}`}>
        {result ? (result.ok ? result.message : result.error) : ""}
      </p>
    </article>
  );
}

function KeyField(props: {
  id: string;
  label: string;
  value: string;
  placeholder: string;
  secret?: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <label htmlFor={props.id} className="flex flex-col gap-1 text-xs text-muted">
      {props.label}
      <input
        id={props.id}
        type={props.secret ? "password" : "text"}
        autoComplete="off"
        spellCheck={false}
        value={props.value}
        placeholder={props.placeholder}
        onChange={(event) => props.onChange(event.target.value)}
        className={`${inputClass} w-full`}
      />
    </label>
  );
}

function RedirectAddress({ platform, value }: { platform: AutoPostPlatform; value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="mt-3">
      <p className="text-xs text-muted">Redirect address to paste in the {CONNECTION_GUIDES[platform].label} developer app:</p>
      <div className="mt-1 flex items-center gap-2">
        <code className="min-w-0 flex-1 truncate rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-xs text-cream">{value}</code>
        <button
          type="button"
          className="btn btn-ghost"
          aria-label="Copy the redirect address"
          onClick={() => {
            void navigator.clipboard.writeText(value).then(() => {
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            });
          }}
        >
          {copied ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
        </button>
      </div>
    </div>
  );
}
