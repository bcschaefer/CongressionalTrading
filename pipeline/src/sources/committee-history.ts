import { request } from '../lib/http.ts';

// The public-domain list of committee members is kept in git, so its history
// says who sat on which committee at any time since November 2012.
const REPO = 'unitedstates/congress-legislators';
const FILE = 'committee-membership-current.yaml';

export type Version = { sha: string; listedOn: string };

/** Versions published after one day and before another, oldest first. */
export async function listVersions(after: string | null, before: string): Promise<Version[]> {
  const versions: Version[] = [];
  let url: string | null = `https://api.github.com/repos/${REPO}/commits?path=${FILE}&per_page=100${after ? `&since=${after}T00:00:00Z` : ''}`;
  // GitHub limits anonymous requests per address, and hosted jobs share addresses.
  const token = process.env.GITHUB_TOKEN;
  while (url) {
    const response = await request(url, { headers: token ? { authorization: `Bearer ${token}` } : {} });
    const page = (await response.json()) as { sha: string; commit: { committer: { date: string } } }[];
    versions.push(...page.map(({ sha, commit }) => ({ sha, listedOn: commit.committer.date.slice(0, 10) })));
    url = /<([^>]+)>; rel="next"/.exec(response.headers.get('link') ?? '')?.[1] ?? null;
  }
  return lastOfEachDay(versions.reverse()).filter(({ listedOn }) => listedOn < before && (!after || listedOn > after));
}

/** The list is often edited several times in a row. Only the last version of a day counts. */
export const lastOfEachDay = (versions: Version[]): Version[] => [...new Map(versions.map((version) => [version.listedOn, version])).values()];

export type Seats = Set<string>; // 'HSAS/A000001'

export const loadVersion = async (sha: string): Promise<Seats> =>
  parseSeats(await (await request(`https://raw.githubusercontent.com/${REPO}/${sha}/${FILE}`, { timeoutMs: 60_000 })).text());

/** Reads full committees only. Subcommittee codes have digits after the four letters. */
export function parseSeats(yaml: string): Seats {
  const seats: Seats = new Set();
  let committee = '';
  for (const line of yaml.split('\n')) {
    const heading = /^['"]?([A-Z]{4}\d*)['"]?:/.exec(line)?.[1];
    if (heading) committee = heading;
    const person = /\bbioguide: ['"]?([A-Z]\d{6})/.exec(line)?.[1];
    if (person && committee.length === 4) seats.add(`${committee}/${person}`);
  }
  return seats;
}
