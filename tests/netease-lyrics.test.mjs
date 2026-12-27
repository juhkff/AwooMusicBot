import assert from 'node:assert/strict';
import test from 'node:test';
import { createNeteaseLyricsLoader } from '../electron/netease-lyrics.ts';

const lrc = '[00:01.00]第一行测试文本\n[00:02.00]第二行测试文本';

test('NetEase lyrics use the exact current song ID and reuse successful requests', async () => {
  const seen = [];
  let reply;
  const load = createNeteaseLyricsLoader((url, options) => {
    seen.push({ url, options });
    return new Promise(resolve => { reply = resolve; });
  });
  assert.deepEqual(await load('local song'), { status: 'unavailable' });
  const a = load('9999999999999999999');
  const b = load('9999999999999999999');
  assert.equal(seen.length, 1);
  assert.equal(seen[0].url.origin, 'https://music.163.com');
  assert.equal(seen[0].url.pathname, '/api/song/lyric');
  assert.equal(seen[0].url.searchParams.get('id'), '9999999999999999999');
  assert.equal(seen[0].url.searchParams.get('tv'), '-1');
  assert.equal(seen[0].options.credentials, 'omit');
  const translatedLrc = '[00:01]测试译文';
  reply(Response.json({ code: 200, lrc: { lyric: lrc }, tlyric: { lyric: translatedLrc } }));
  assert.deepEqual(await a, { status: 'ready', lrc, translatedLrc });
  assert.deepEqual(await b, await a);
  assert.deepEqual(await load('9999999999999999999'), await a);
  assert.equal(seen.length, 1);
});

test('temporary failures can be retried, and instrumentals and absent lyrics are distinct', async () => {
  const responses = [
    Response.json({ code: 200, lrc: { lyric: '只返回了说明文字' } }),
    Response.json({ code: 200, nolyric: true }),
    new Response('Service unavailable', { status: 503 }),
    Response.json({ code: 200, lrc: { lyric: lrc } })
  ];
  const load = createNeteaseLyricsLoader(async () => responses.shift());
  assert.deepEqual(await load('1'), { status: 'unavailable' });
  assert.deepEqual(await load('2'), { status: 'instrumental' });
  assert.deepEqual(await load('3'), { status: 'error' });
  assert.deepEqual(await load('3'), { status: 'ready', lrc });
});
