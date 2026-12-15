import { bundle } from "@remotion/bundler";
import { renderMedia, renderStill, selectComposition, type CancelSignal } from "@remotion/renderer";
import { fileURLToPath } from "node:url";
import type { VideoProps } from "./props";

export interface RenderOptions {
  /** Path to Chrome/Chromium; omit to let Remotion download its own headless shell. */
  browserExecutable?: string | null;
  licenseKey?: string | null;
  /** Frames rendered at once; defaults to 2. */
  concurrency?: number;
  /** Abort the render when this fires (see makeCancelSignal). */
  cancelSignal?: CancelSignal;
  onProgress?: (progress: number) => void;
}

let serveUrl: Promise<string> | undefined;

/** Bundles the compositions once per process; later renders reuse the bundle. */
function getServeUrl(): Promise<string> {
  serveUrl ??= bundle({ entryPoint: fileURLToPath(new URL("./remotion/index.ts", import.meta.url)) });
  return serveUrl;
}

export async function renderVideoFile(props: VideoProps, outputLocation: string, options: RenderOptions = {}): Promise<void> {
  const url = await getServeUrl();
  const inputProps = props as unknown as Record<string, unknown>;
  const browserExecutable = options.browserExecutable ?? null;
  const composition = await selectComposition({ serveUrl: url, id: "GoldenGist", inputProps, browserExecutable });
  await renderMedia({
    composition,
    serveUrl: url,
    codec: "h264",
    crf: 20,
    audioCodec: "aac",
    outputLocation,
    inputProps,
    browserExecutable,
    licenseKey: options.licenseKey ?? null,
    concurrency: options.concurrency ?? 2,
    ...(options.cancelSignal ? { cancelSignal: options.cancelSignal } : {}),
    onProgress: ({ progress }) => options.onProgress?.(progress),
  });
}

export async function renderStillFile(props: VideoProps, outputLocation: string, options: RenderOptions = {}): Promise<void> {
  const url = await getServeUrl();
  const inputProps = props as unknown as Record<string, unknown>;
  const browserExecutable = options.browserExecutable ?? null;
  const composition = await selectComposition({ serveUrl: url, id: "GoldenGistStill", inputProps, browserExecutable });
  // JPEG: a fraction of the size of PNG, so cards and the player poster load fast.
  await renderStill({
    composition,
    serveUrl: url,
    output: outputLocation,
    inputProps,
    browserExecutable,
    imageFormat: "jpeg",
    jpegQuality: 85,
  });
}
