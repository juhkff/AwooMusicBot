import WebSocket from 'ws';
import type { LyricsPlayback } from '../src/lyrics';

// Read the local playback timeline without dispatching player commands or
// installing a page script.
const readPlayback = `(() => {
  const root = document.getElementById('root');
  const key = root && Object.keys(root).find(key => key.startsWith('__reactContainer'));
  const slider = document.querySelector('.default-bar-wrapper .slider-default') || document.querySelector('.slider-default');
  const raw = slider?.style.getPropertyValue('--track-precent')?.trim() || '';
  if (!key || !/^\\d+(?:\\.\\d+)?%$/.test(raw)) return null;
  const percent = Number.parseFloat(raw);
  const pending = [root[key]];
  const seen = new Set();
  while (pending.length && seen.size < 30000) {
    const fiber = pending.pop();
    if (!fiber || seen.has(fiber)) continue;
    seen.add(fiber);
    const props = fiber.memoizedProps;
    const store = props?.store ?? props?.value?.store;
    const playing = typeof store?.getState === 'function' ? store.getState()?.playing : null;
    if (playing) {
      return {
        id: String(playing.onlineResourceId ?? playing.resourceTrackId ?? ''),
        percent,
        duration: playing.resourceDuration,
        playing: playing.playingState === 2
      };
    }
    if (fiber.sibling) pending.push(fiber.sibling);
    if (fiber.child) pending.push(fiber.child);
  }
  return null;
})()`;

export function neteaseDebugTarget(targets: unknown, port: number): string | null {
  if (!Array.isArray(targets)) return null;
  for (const target of targets) {
    if (target?.type !== 'page' || typeof target.url !== 'string'
      || !/^orpheus:\/\/orpheus\/pub\/app\.html(?:[?#]|$)/i.test(target.url)
      || typeof target.webSocketDebuggerUrl !== 'string') continue;
    try {
      const url = new URL(target.webSocketDebuggerUrl);
      if (url.protocol === 'ws:' && ['127.0.0.1', 'localhost'].includes(url.hostname)
        && Number(url.port) === port && !url.username && !url.password
        && /^\/devtools\/page\/[\w-]+$/.test(url.pathname) && !url.search && !url.hash) {
        url.hostname = '127.0.0.1';
        return url.href;
      }
    } catch {
      // Ignore a malformed entry and keep looking for the player page.
    }
  }
  return null;
}

export function parseNeteaseTimeline(sample: unknown, trackId: string, sampledAt: number): LyricsPlayback | null {
  if (!sample || typeof sample !== 'object') return null;
  const { id, duration, percent, playing } = sample as Record<string, unknown>;
  if (id !== trackId || !/^[0-9]{1,19}$/.test(trackId)
    || typeof duration !== 'number' || !Number.isFinite(duration) || duration <= 0
    || typeof percent !== 'number' || !Number.isFinite(percent) || percent < 0 || percent > 100
    || typeof playing !== 'boolean') return null;
  return { positionMs: duration * 10 * percent, endMs: duration * 1000, sampledAt, rate: playing ? 1 : 0 };
}

export async function probeNeteaseLyricsEndpoint(port: number, signal?: AbortSignal): Promise<string | null> {
  const timeout = AbortSignal.timeout(1000);
  try {
    const response = await fetch(`http://127.0.0.1:${port}/json/list`, {
      redirect: 'error',
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout
    });
    return response.ok ? neteaseDebugTarget(await response.json(), port) : null;
  } catch {
    return null;
  }
}

export function createNeteaseLyricsTimeline(port: number) {
  const controller = new AbortController();
  let socket: WebSocket | null = null;
  let connecting: Promise<void> | null = null;
  let waiting: { id: number; timer: NodeJS.Timeout } | null = null;
  let sample: { value: unknown; fingerprint: string; sampledAt: number; receivedAt: number } | null = null;
  let sequence = 0;
  let nextProbe = 0;

  async function connect() {
    const target = await probeNeteaseLyricsEndpoint(port, controller.signal);
    if (!target || controller.signal.aborted) return;
    const client = new WebSocket(target, { handshakeTimeout: 1000, maxPayload: 64 * 1024 });
    socket = client;
    client.on('error', () => client.terminate());
    client.on('close', () => {
      if (socket !== client) return;
      socket = null;
      if (waiting) clearTimeout(waiting.timer);
      waiting = null;
      sample = null;
      nextProbe = Date.now() + 2500;
    });
    client.on('message', raw => {
      if (!waiting || socket !== client) return;
      try {
        const reply = JSON.parse(raw.toString());
        if (reply?.id !== waiting.id) return;
        clearTimeout(waiting.timer);
        waiting = null;
        const value = reply.result?.result?.value;
        const fingerprint = JSON.stringify(value) ?? '';
        const now = Date.now();
        // NetEase can report the same whole second several times. Keeping
        // the original anchor avoids jumping back on every duplicate reply.
        const sampledAt = sample?.fingerprint === fingerprint ? sample.sampledAt : now;
        sample = { value, fingerprint, sampledAt, receivedAt: now };
      } catch {
        client.terminate();
      }
    });
  }

  return {
    read(trackId: string): LyricsPlayback | null {
      if (controller.signal.aborted) return null;
      const now = Date.now();
      if (!waiting && now >= nextProbe) {
        if (socket?.readyState === WebSocket.OPEN) {
          const id = ++sequence;
          const client = socket;
          nextProbe = now + 350;
          waiting = { id, timer: setTimeout(() => client.terminate(), 1200) };
          client.send(JSON.stringify({
            id, method: 'Runtime.evaluate',
            params: { expression: readPlayback, returnByValue: true, silent: true }
          }), error => { if (error) client.terminate(); });
        } else if (!socket && !connecting) {
          nextProbe = now + 2500;
          connecting = connect()
            .then(() => { if (socket) nextProbe = Date.now(); })
            .catch(() => undefined)
            .finally(() => { connecting = null; });
        }
      }
      if (!sample || now - sample.receivedAt > 1800) return null;
      const playback = parseNeteaseTimeline(sample.value, trackId, sample.sampledAt);
      if (!playback || now - sample.sampledAt <= 1250) return playback;
      return {
        ...playback,
        positionMs: Math.min(playback.endMs, playback.positionMs + playback.rate * 1250),
        sampledAt: now,
        rate: 0
      };
    },
    close() {
      controller.abort();
      socket?.terminate();
    }
  };
}
