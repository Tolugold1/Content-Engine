import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";

const TYPES: Record<string, string> = {
  ".mp3": "audio/mpeg",
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".mp4": "video/mp4",
};

export interface LocalAssets {
  /** http://127.0.0.1 link for a file added under `name`. */
  url(name: string): string;
  close(): Promise<void>;
}

/**
 * Serves files from memory on 127.0.0.1 for the duration of a render. The renderer then reads the
 * voice and photos from this machine instead of downloading signed links from the internet, which
 * on a slow or filtered connection is what makes renders fail with "Error while downloading".
 */
export async function serveAssets(files: Record<string, Buffer>): Promise<LocalAssets> {
  const server = createServer((request, response) => {
    const body = files[decodeURIComponent((request.url ?? "").slice(1).split("?")[0] ?? "")];
    if (!body) {
      response.writeHead(404).end();
      return;
    }
    const name = decodeURIComponent((request.url ?? "").slice(1).split("?")[0] ?? "");
    const headers = {
      "content-type": TYPES[path.extname(name)] ?? "application/octet-stream",
      "accept-ranges": "bytes",
      "access-control-allow-origin": "*",
    };
    // Video needs byte ranges so the renderer can seek.
    const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.range ?? "");
    if (range) {
      const start = range[1] ? Number(range[1]) : 0;
      const end = Math.min(body.length - 1, range[2] ? Number(range[2]) : body.length - 1);
      if (start > end) {
        response.writeHead(416, { "content-range": `bytes */${body.length}` }).end();
        return;
      }
      response.writeHead(206, { ...headers, "content-range": `bytes ${start}-${end}/${body.length}`, "content-length": end - start + 1 });
      response.end(body.subarray(start, end + 1));
      return;
    }
    response.writeHead(200, { ...headers, "content-length": body.length });
    response.end(body);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: (name) => `http://127.0.0.1:${port}/${encodeURIComponent(name)}`,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}
