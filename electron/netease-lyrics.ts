import { parseLrc, type NeteaseLyricsResult } from '../src/lyrics.ts';

const MAX_RESPONSE_BYTES = 512 * 1024;
const MAX_CACHED_SONGS = 32;

export function isNeteaseLyricsId(id: unknown): id is string {
  return typeof id === 'string' && /^[0-9]{1,19}$/.test(id);
}

async function readLyricsResponse(response: Response): Promise<unknown> {
  if (!response.ok || !response.body) throw new Error('歌词请求失败');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  let size = 0;
  try {
    for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
      size += chunk.value.byteLength;
      if (size > MAX_RESPONSE_BYTES) throw new Error('歌词响应过大');
      text += decoder.decode(chunk.value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

async function fetchNeteaseLyrics(id: string, request: typeof fetch): Promise<NeteaseLyricsResult> {
  const url = new URL('https://music.163.com/api/song/lyric');
  url.search = new URLSearchParams({ id, lv: '-1', kv: '1', tv: '-1' }).toString();
  const response = await request(url, {
    signal: AbortSignal.timeout(8000),
    headers: { Accept: 'application/json' },
    credentials: 'omit',
    redirect: 'error'
  });
  const payload = await readLyricsResponse(response) as {
    code?: number;
    nolyric?: boolean;
    uncollected?: boolean;
    lrc?: { lyric?: unknown };
    tlyric?: { lyric?: unknown };
  } | null;
  if (payload?.code === 404) return { status: 'unavailable' };
  if (payload?.code !== 200) return { status: 'error' };
  if (payload.nolyric === true) return { status: 'instrumental' };
  const lrc = payload.lrc?.lyric;
  if (payload.uncollected === true || typeof lrc !== 'string' || !parseLrc(lrc).length) {
    return { status: 'unavailable' };
  }
  const translatedLrc = payload.tlyric?.lyric;
  return typeof translatedLrc === 'string' && translatedLrc.trim()
    ? { status: 'ready', lrc, translatedLrc }
    : { status: 'ready', lrc };
}

export function createNeteaseLyricsLoader(request: typeof fetch = fetch) {
  const cache = new Map<string, NeteaseLyricsResult>();
  const pending = new Map<string, Promise<NeteaseLyricsResult>>();

  return async (id: unknown): Promise<NeteaseLyricsResult> => {
    if (!isNeteaseLyricsId(id)) return { status: 'unavailable' };
    const cached = cache.get(id);
    if (cached) {
      cache.delete(id);
      cache.set(id, cached);
      return cached;
    }
    const existing = pending.get(id);
    if (existing) return existing;
    const operation = fetchNeteaseLyrics(id, request)
      .then(result => {
        if (result.status !== 'error') {
          cache.set(id, result);
          if (cache.size > MAX_CACHED_SONGS) {
            const oldest = cache.keys().next().value;
            if (oldest !== undefined) cache.delete(oldest);
          }
        }
        return result;
      })
      .catch((): NeteaseLyricsResult => ({ status: 'error' }))
      .finally(() => pending.delete(id));
    pending.set(id, operation);
    return operation;
  };
}
