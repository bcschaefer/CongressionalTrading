export class HttpError extends Error {
  constructor(readonly status: number, url: string) {
    super(`HTTP ${status} from ${new URL(url).hostname}${new URL(url).pathname}`);
  }
}

const USER_AGENT = 'congressional-trading-pipeline/2.0 (open-source research tool)';
export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

type Options = RequestInit & { timeoutMs?: number; retries?: number };

/** fetch with a timeout, retries on 429/5xx/network errors, and a clear error. */
export async function request(url: string, { timeoutMs = 30_000, retries = 4, ...init }: Options = {}): Promise<Response> {
  for (let attempt = 0; ; attempt += 1) {
    let failure: Error;
    try {
      const response = await fetch(url, {
        ...init,
        headers: { 'user-agent': USER_AGENT, ...(init.headers as Record<string, string>) },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status < 400) return response;
      failure = new HttpError(response.status, url);
      if (response.status !== 429 && response.status < 500) throw failure;
    } catch (error) {
      if (error instanceof HttpError && error.status !== 429 && error.status < 500) throw error;
      failure = error as Error;
    }
    if (attempt >= retries) throw failure;
    await sleep(2 ** attempt * 750 + Math.random() * 500);
  }
}

/** Runs `work` over `items` with a fixed number of workers. */
export async function forEachLimit<T>(items: T[], limit: number, work: (item: T) => Promise<void>): Promise<void> {
  const queue = items.values();
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      for (const item of queue) await work(item);
    })
  );
}
