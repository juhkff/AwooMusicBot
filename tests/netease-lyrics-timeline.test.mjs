import assert from 'node:assert/strict';
import test from 'node:test';
import { neteaseDebugTarget, parseNeteaseTimeline } from '../electron/netease-lyrics-timeline.ts';

test('progress connects only to a NetEase page on the configured loopback port', () => {
  const page = { type: 'page', url: 'orpheus://orpheus/pub/app.html#/index' };
  assert.equal(neteaseDebugTarget([
    { ...page, webSocketDebuggerUrl: 'ws://remote.example:9229/devtools/page/abc' },
    { ...page, webSocketDebuggerUrl: 'ws://127.0.0.1:9228/devtools/page/abc' },
    { ...page, url: 'https://music.163.com/', webSocketDebuggerUrl: 'ws://127.0.0.1:9229/devtools/page/abc' },
    { ...page, webSocketDebuggerUrl: 'ws://localhost:9229/devtools/page/09-AB' }
  ], 9229), 'ws://127.0.0.1:9229/devtools/page/09-AB');
});

test('local playback observations require the same song ID and respect pause and seek', () => {
  const sample = { id: '30355928', percent: 50, duration: 240, playing: true };
  assert.equal(parseNeteaseTimeline(sample, '1', 1000), null);
  assert.equal(parseNeteaseTimeline({ ...sample, percent: 101 }, sample.id, 1000), null);
  assert.deepEqual(parseNeteaseTimeline(sample, sample.id, 1000), {
    positionMs: 120000, endMs: 240000, sampledAt: 1000, rate: 1
  });
  assert.deepEqual(parseNeteaseTimeline({ ...sample, percent: 12.5, playing: false }, sample.id, 1000), {
    positionMs: 30000, endMs: 240000, sampledAt: 1000, rate: 0
  });
});
