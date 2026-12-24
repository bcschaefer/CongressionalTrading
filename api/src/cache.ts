import { createHash } from 'node:crypto';

export type Entry = { body: string; etag: string; version: string; status: 200 | 404 };
export type Lookup = Entry & { state: 'hit' | 'miss' | 'stale' };

/**
 * Remembers responses until the data changes.
 *
 * Disclosures change once a day, so a response stays valid until the next sync
 * finishes. The database is asked "has anything changed?" at most every ten
 * minutes, which lets hosts that bill by the hour put it to sleep in between.
 * If it cannot answer, the last good response is served instead.
 */
export class ResponseCache {
  private entries = new Map<string, Entry>();
  private inFlight = new Map<string, Promise<Entry>>();
  private version: string | null = null;
  private checkedAt = -Infinity;
  private checking: Promise<void> | null = null;

  constructor(
    private readonly readVersion: () => Promise<string>,
    private readonly options: { maxEntries: number; recheckMs: number; now?: () => number }
  ) {}

  private now = () => (this.options.now ?? Date.now)();

  private async refreshVersion(): Promise<boolean> {
    if (this.now() - this.checkedAt < this.options.recheckMs) return true;
    this.checking ??= this.readVersion()
      .then((version) => {
        this.version = version;
        this.checkedAt = this.now();
      })
      .finally(() => {
        this.checking = null;
      });
    try {
      await this.checking;
      return true;
    } catch {
      return false;
    }
  }

  async get(key: string, produce: () => Promise<{ value: unknown; status: 200 | 404 }>): Promise<Lookup> {
    const databaseUp = await this.refreshVersion();
    const cached = this.entries.get(key);
    if (cached && (cached.version === this.version || !databaseUp)) {
      // Re-inserting keeps the map ordered by last use.
      this.entries.delete(key);
      this.entries.set(key, cached);
      return { ...cached, state: databaseUp ? 'hit' : 'stale' };
    }
    try {
      let pending = this.inFlight.get(key);
      if (!pending) {
        const version = this.version ?? 'unknown';
        pending = produce()
          .then(({ value, status }) => {
            const body = JSON.stringify(value);
            const entry: Entry = { body, status, version, etag: `"${createHash('sha1').update(body).digest('base64url')}"` };
            this.entries.set(key, entry);
            if (this.entries.size > this.options.maxEntries) this.entries.delete(this.entries.keys().next().value!);
            return entry;
          })
          .finally(() => this.inFlight.delete(key));
        this.inFlight.set(key, pending);
      }
      return { ...(await pending), state: 'miss' };
    } catch (error) {
      if (cached) return { ...cached, state: 'stale' };
      throw error;
    }
  }
}
