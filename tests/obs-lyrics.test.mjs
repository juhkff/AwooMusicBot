import assert from 'node:assert/strict';
import test from 'node:test';
import { createExternalApiServer } from '../electron/external-api-server.ts';
import { createObsLyricsHost } from '../electron/obs-lyrics.ts';

const song = id => ({ player: 'netease', id, title: '测试歌曲', artist: '测试歌手' });

test('the independent source receives only the current timed line on playback, pause, seek and song change', async t => {
  let time = 1000;
  let track = song('1');
  let playback = { positionMs: 500, sampledAt: time, rate: 1, endMs: 7000 };
  let background;
  let appearance;
  const loads = new Map();
  const host = createObsLyricsHost({
    getTrack: () => track,
    getPlayback: () => playback,
    getBackground: () => background,
    getAppearance: () => appearance,
    loadLyrics: id => new Promise(resolve => loads.set(id, resolve)),
    now: () => time
  });
  const api = createExternalApiServer({
    getSettings: () => ({ httpEnabled: true, wsEnabled: false, port: 0 }),
    appVersion: '1.2.7',
    buildState: () => { throw new Error('A lyric request must not build queue state'); },
    getOverlayPublicState: async () => ({}),
    serveOverlay: async (request, response, path) => host.serve(request, response, path),
    log() {}
  });
  t.after(() => api.stop());
  await api.restart();
  const url = `http://127.0.0.1:${api.getInfo().port}`;
  const readState = () => fetch(`${url}/lyrics/line`).then(response => response.json());
  const read = async () => (await readState()).line;
  const page = await fetch(`${url}/lyrics/`);
  assert.equal(page.status, 200);
  assert.equal(page.headers.get('access-control-allow-origin'), null);
  const markup = await page.text();
  assert.match(markup, /<span id="lyric" class="lyrics-caption__text"><\/span>/);
  assert.match(markup, /<span id="translation" class="lyrics-caption__text"><\/span>/);
  assert.doesNotMatch(markup, /<button|<iframe|<ol/);
  assert.equal(await read(), '');
  assert.equal((await readState()).state, 'loading');
  loads.get('1')({ status: 'ready', lrc: '[00:00.10]一句\n[00:02]二句\n[00:04]三句', translatedLrc: '[00:00.12]翻译' });
  assert.equal(await read(), '一句');
  assert.equal((await readState()).translation, '翻译');
  assert.equal((await readState()).background, '#00000026');
  background = { color: '#0878A3', opacity: 50 };
  assert.equal((await readState()).background, '#0878a380');
  appearance = { align: 'left', effect: 'outline', color: '#abcDEF', size: 70 };
  assert.deepEqual((await readState()).appearance, {
    align: 'left', effect: 'outline', color: '#abcdef', size: 70,
    font: 'system', fontFamily: 'Microsoft YaHei', localFontCss: '"Microsoft YaHei"', weight: 600
  });
  appearance = { font: 'system', fontFamily: 'Microsoft YaHei' };
  const chosenFont = (await readState()).appearance;
  assert.equal(chosenFont.font, 'system');
  assert.equal(chosenFont.fontFamily, 'Microsoft YaHei');
  assert.equal(chosenFont.localFontCss, '"Microsoft YaHei"');
  time = 2600;
  assert.equal(await read(), '二句');
  assert.equal((await readState()).translation, undefined);
  playback = { ...playback, positionMs: 2100, sampledAt: time, rate: 0 };
  time += 4000;
  assert.equal(await read(), '二句');
  playback = { ...playback, positionMs: 5300, sampledAt: time };
  assert.equal(await read(), '三句');
  track = song('2');
  assert.equal(await read(), '');
  track = song('3');
  assert.equal(await read(), '');
  loads.get('2')({ status: 'ready', lrc: '[00:00]上一首的过期歌词' });
  loads.get('3')({ status: 'ready', lrc: '[00:00]新歌曲的当前句' });
  assert.equal(await read(), '新歌曲的当前句');
  playback = null;
  assert.equal((await readState()).state, 'no-position');
  assert.equal(await read(), '');
  const blocked = await fetch(`${url}/lyrics/line`, { headers: { Origin: 'https://example.org' } });
  assert.equal(blocked.status, 403);
});
