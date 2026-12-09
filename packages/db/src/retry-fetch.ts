/** Connection errors where the request never reached the server, so repeating it cannot double-apply anything. */
const NOT_SENT = new Set(["UND_ERR_CONNECT_TIMEOUT", "ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN"]);

function errorCode(error: unknown): string | undefined {
  const cause = (error as { cause?: { code?: string } } | null)?.cause;
  return cause?.code ?? (error as { code?: string } | null)?.code;
}

/**
 * `fetch` that tries again when the connection could not be made (or, for reads, when it dropped).
 * A flaky link otherwise fails a whole scan or render on one "fetch failed". Writes are only
 * repeated when the request provably never left this machine.
 */
export function retryingFetch(base: typeof fetch = fetch, options: { attempts?: number; delayMs?: number } = {}): typeof fetch {
  const attempts = options.attempts ?? 3;
  const delayMs = options.delayMs ?? 500;
  return async (input, init) => {
    const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
    const isRead = method === "GET" || method === "HEAD";
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await base(input, init);
      } catch (error) {
        const code = errorCode(error);
        const retryable = isRead ? error instanceof TypeError : code !== undefined && NOT_SENT.has(code);
        if (!retryable || attempt >= attempts) throw error;
        await new Promise((resolve) => setTimeout(resolve, delayMs * attempt));
      }
    }
  };
}
