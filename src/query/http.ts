// Fetch helpers for queries: a failed response throws, so TanStack Query
// sees it as an error (and retries it, unless it's a 4xx).

/** A response that wasn't ok. `status` 0: no response at all. */
export class HttpError extends Error {
  readonly status: number
  readonly url: string
  /** The JSON the server answered with, if any. */
  readonly body?: unknown
  constructor(status: number, url: string, body?: unknown) {
    super(`${url}: ${status || 'no response'}`)
    this.status = status
    this.url = url
    this.body = body
  }
}

const isJson = (res: Response) => (res.headers.get('content-type') ?? '').includes('json')

/**
 * GET (or `init`) a JSON file. Throws HttpError when it's missing or isn't
 * JSON: `vite` dev answers a missing file with the game's index.html, and
 * so does a Worker without the API.
 */
export async function getJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init)
  if (!res.ok || !isJson(res)) throw new HttpError(res.ok ? 404 : res.status, url, isJson(res) ? await res.json().catch(() => undefined) : undefined)
  return (await res.json()) as T
}

/** Same, but sends `body` as JSON (POST unless `method` says otherwise). */
export const sendJson = <T>(url: string, body: unknown, method = 'POST', init?: RequestInit) =>
  getJson<T>(url, { ...init, method, headers: { 'content-type': 'application/json', ...init?.headers }, body: JSON.stringify(body) })

/** Retry network trouble and 5xx a few times; a 4xx won't get better. */
export function retry(failures: number, error: unknown) {
  if (error instanceof HttpError && error.status >= 400 && error.status < 500) return false
  return failures < 3
}

/** A file the game serves (from R2 in production), under the site root. */
export const site = (path: string) => `${import.meta.env.BASE_URL}${path}`
