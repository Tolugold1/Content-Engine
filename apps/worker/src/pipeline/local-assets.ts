import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";

const TYPES: Record<string, string> = { ".mp3": "audio/mpeg", ".jpg": "image/jpeg", ".png": "image/png" };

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
    response.writeHead(200, {
      "content-type": TYPES[path.extname(name)] ?? "application/octet-stream",
      "content-length": body.length,
      "access-control-allow-origin": "*",
    });
    response.end(body);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: (name) => `http://127.0.0.1:${port}/${encodeURIComponent(name)}`,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}
