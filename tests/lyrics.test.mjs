import assert from 'node:assert/strict';
import test from 'node:test';
import { currentLyric, lyricLineIndex, lyricsPosition, parseBilingualLrc, parseLrc } from '../src/lyrics.ts';
import { matchLyricsPlayback } from '../electron/lyrics-media-session.ts';

test('LRC sorts repeated timestamps, applies offsets and preserves simultaneous lines', () => {
  const lines = parseLrc('[ti:测试]\n[00:05.12][00:02.5]第一行\n[00:02.500]译行\n[00:06]\n[offset:-200]');
  assert.deepEqual(lines, [
    { timeMs: 2300, text: '第一行\n译行' },
    { timeMs: 4920, text: '第一行' },
    { timeMs: 5800, text: '' }
  ]);
  assert.equal(lyricLineIndex(lines, 2299), -1);
  assert.equal(lyricLineIndex(lines, 2300), 0);
  assert.equal(lyricLineIndex(lines, 5800), 2);
  assert.equal(lyricLineIndex(lines, 2500), 0);
  assert.deepEqual(parseLrc('[ar:测试]\n[00:01]'), []);
});

test('Chinese translations are attached to the nearest single original cue and follow its timing', () => {
  const original = '[00:02.40]Original A\n[00:02.90]Original B\n[00:06]原文\n[00:08]\n[00:10]Original C';
  const translated = '[00:02.36]译文甲\n[00:02.94]译文乙\n[00:06.000]原文\n[00:07.95]无法配对\n[00:12]间隔太远';
  const lines = parseBilingualLrc(original, translated);
  assert.deepEqual(lines, [
    { timeMs: 2400, text: 'Original A', translation: '译文甲' },
    { timeMs: 2900, text: 'Original B', translation: '译文乙' },
    { timeMs: 6000, text: '原文' },
    { timeMs: 8000, text: '' },
    { timeMs: 10000, text: 'Original C' }
  ]);
  const playback = { positionMs: 2899, sampledAt: 100, rate: 1, endMs: 12000 };
  assert.equal(currentLyric(lines, playback, 100).translation, '译文甲');
  assert.equal(currentLyric(lines, playback, 101).translation, '译文乙');
  assert.equal(currentLyric(lines, { ...playback, rate: 0, positionMs: 12000 }, 100), undefined);
  assert.deepEqual(parseBilingualLrc('[00:01]Original\n[00:01]内嵌中文'), [
    { timeMs: 1000, text: 'Original', translation: '内嵌中文' }
  ]);
});

test('lyrics only use the timeline of the matching song and artist', () => {
  const track = { title: '测试曲目', artist: '歌手', player: 'netease', id: '1' };
  const media = { title: '测试 曲目', artist: '歌手', positionMs: 4000, endMs: 12000, updatedAt: 1000, rate: 1 };
  assert.equal(matchLyricsPlayback(track, [{ ...media, artist: '另一位' }], 2000), null);
  assert.equal(matchLyricsPlayback(track, [media, media], 2000), null);
  const playback = matchLyricsPlayback(track, [media, { ...media, artist: '' }], 2000);
  assert.equal(lyricsPosition(playback, 2500), 5500);
  assert.equal(lyricsPosition(playback, 30000), 12000);
  const paused = matchLyricsPlayback(track, [{ ...media, rate: 0 }], 4000);
  assert.equal(lyricsPosition(paused, 5000), 4000);
  const afterSeek = matchLyricsPlayback(track, [{ ...media, positionMs: 750, updatedAt: 5000 }], 5100);
  assert.equal(lyricsPosition(afterSeek, 5200), 950);
  const requestedPlayer = matchLyricsPlayback(track, [
    { ...media, sourceApp: 'Browser' },
    { ...media, sourceApp: 'NetEase.CloudMusic', positionMs: 3000 }
  ], 2000);
  assert.equal(lyricsPosition(requestedPlayer, 2000), 4000);
});
