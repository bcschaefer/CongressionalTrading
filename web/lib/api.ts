import 'server-only';

/** Raise this when the API contract changes, so that answers cached in the old shape are not used. */
const CONTRACT = '5';

export class ApiUnavailable extends Error {}
export class ApiRejected extends Error {}

/**
 * Reads from the API. The website has no other source of data.
 *
 * Next.js keeps each answer for an hour, then refreshes it in the
 * background. If a refresh fails, it keeps the last good answer, so pages that
 * have been visited still work while the API or its database is down.
 */
export async function api<T>(path: string): Promise<T | null> {
  let response: Response;
  try {
    response = await fetch(`${process.env.API_URL ?? 'http://localhost:8787'}/v1${path}`, { headers: { 'x-contract': CONTRACT }, next: { revalidate: 3600 }, signal: AbortSignal.timeout(20_000) });
  } catch (error) {
    throw new ApiUnavailable(`The API did not answer: ${(error as Error).message}`);
  }
  if (response.status === 404) return null;
  if (response.status === 400) throw new ApiRejected((await response.json()).error.message);
  if (!response.ok) throw new ApiUnavailable(`The API answered ${response.status} for ${path}`);
  return response.json();
}
