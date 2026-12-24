// CelesTrak GP data for the "visual" group. CelesTrak firewalls clients that repeat failing
// requests, so this client never retries on its own and keeps successful data for at least 2 h.
import { parseGpCsv } from './gpCsv';
import { parseOmmList, type Satellite } from './orbit';

/** CSV because the usage policy asks for it: JSON is about 3 times the size (https://celestrak.org/usage-policy.php, read 20261223). */
export const CELESTRAK_VISUAL_URL = 'https://celestrak.org/NORAD/elements/gp.php?GROUP=visual&FORMAT=CSV';
/** CelesTrak updates GP data every 2 h; never fetch the same data sooner. Also the pause after an error. */
export const CELESTRAK_MIN_REFETCH_MS = 7_200_000;
/** Minimum gap between a manual retry and the previous request. */
export const MANUAL_RETRY_MIN_MS = 60_000;
/** A request without an answer by then is abandoned and stored as an error (no automatic retry), ms. */
export const CELESTRAK_TIMEOUT_MS = 30_000;
/** Longest accepted answer, characters. The group has about 155 satellites, one line each. */
export const CELESTRAK_MAX_CHARS = 1_000_000;
const STORAGE_KEY = 'celestrak-visual-v1';

export interface CatalogState {
  sats: Satellite[];
  /** When the data in `sats` was downloaded (ms since epoch). */
  fetchedAt: number | null;
  error: string | null;
  errorAt: number | null;
}

interface Stored {
  raw: unknown[] | null;
  fetchedAt: number | null;
  lastAttemptAt: number | null;
  error: string | null;
  errorAt: number | null;
}

const EMPTY: Stored = { raw: null, fetchedAt: null, lastAttemptAt: null, error: null, errorAt: null };
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

function read(storage: Pick<Storage, 'getItem'>): Stored {
  try {
    const o = JSON.parse(storage.getItem(STORAGE_KEY) ?? 'null') as Record<string, unknown> | null;
    if (!o || typeof o !== 'object') return { ...EMPTY };
    return {
      raw: Array.isArray(o.raw) ? o.raw : null,
      fetchedAt: num(o.fetchedAt),
      lastAttemptAt: num(o.lastAttemptAt),
      error: typeof o.error === 'string' ? o.error : null,
      errorAt: num(o.errorAt),
    };
  } catch {
    return { ...EMPTY };
  }
}

function write(storage: Pick<Storage, 'setItem'>, s: Stored): void {
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(s));
  } catch {
    // Storage full or disabled: the in-memory state still works for this page.
  }
}

function toState(s: Stored): CatalogState {
  return { sats: parseOmmList(s.raw).sats, fetchedAt: s.raw ? s.fetchedAt : null, error: s.error, errorAt: s.errorAt };
}

async function download(fetchFn: typeof fetch, timeoutMs: number): Promise<{ raw: unknown[] } | { error: string }> {
  const signal = AbortSignal.timeout(timeoutMs);
  const timedOut = { error: `CelesTrak 在 ${Math.round(timeoutMs / 1000)} s 內沒有回應` };
  let res: Response;
  try {
    res = await fetchFn(CELESTRAK_VISUAL_URL, { signal });
  } catch {
    return signal.aborted ? timedOut : { error: '無法連線到 CelesTrak' };
  }
  if (!res.ok) return { error: `CelesTrak 回應 HTTP ${res.status}` };
  const unreadable = { error: 'CelesTrak 回傳的資料無法讀取' };
  let text: string;
  try {
    text = await res.text();
  } catch {
    return signal.aborted ? timedOut : unreadable;
  }
  // A plain error message or an HTML page with HTTP 200 is not GP CSV either.
  const raw = text.length > CELESTRAK_MAX_CHARS ? null : parseGpCsv(text);
  if (!raw) return unreadable;
  if (parseOmmList(raw).sats.length === 0) return { error: 'CelesTrak 回傳的資料沒有可用的軌道根數' };
  return { raw };
}

export function createCelestrakClient(deps: {
  fetchFn: typeof fetch;
  storage: Pick<Storage, 'getItem' | 'setItem'>;
  now: () => number;
  /** Request timeout, ms; CELESTRAK_TIMEOUT_MS when omitted. */
  timeoutMs?: number;
}): { load(opts?: { manual?: boolean }): Promise<CatalogState> } {
  let inflight: Promise<CatalogState> | null = null;

  const run = async (manual: boolean): Promise<CatalogState> => {
    const s = read(deps.storage);
    const now = deps.now();
    const fresh = s.raw && s.fetchedAt !== null && now - s.fetchedAt < CELESTRAK_MIN_REFETCH_MS;
    const lastFailed = s.errorAt !== null && (s.fetchedAt === null || s.errorAt > s.fetchedAt);
    const blockedAuto = lastFailed && now - s.errorAt! < CELESTRAK_MIN_REFETCH_MS;
    const blockedManual = s.lastAttemptAt !== null && now - s.lastAttemptAt < MANUAL_RETRY_MIN_MS;
    if (fresh || (manual ? blockedManual : blockedAuto)) return toState(s);

    const r = await download(deps.fetchFn, deps.timeoutMs ?? CELESTRAK_TIMEOUT_MS);
    const next: Stored =
      'raw' in r
        ? { raw: r.raw, fetchedAt: now, lastAttemptAt: now, error: null, errorAt: null }
        : { ...s, lastAttemptAt: now, error: r.error, errorAt: now };
    write(deps.storage, next);
    return toState(next);
  };

  return {
    load(opts = {}) {
      if (!inflight) inflight = run(!!opts.manual).finally(() => (inflight = null));
      return inflight;
    },
  };
}
