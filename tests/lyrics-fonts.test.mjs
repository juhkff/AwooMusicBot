import assert from 'node:assert/strict';
import test from 'node:test';
import { lyricFontCss, normalizeLyricsAppearance } from '../src/lyrics-appearance.ts';
import { normalizeWindowsFonts } from '../electron/windows-fonts.ts';

test('font names with whitespace, punctuation and quotes remain one CSS family', () => {
  assert.equal(lyricFontCss(' Latin, "Display"\\Alt '), '"Latin, \\"Display\\"\\\\Alt"');
  assert.equal(lyricFontCss('bad\nname'), '');
  const selected = normalizeLyricsAppearance({ font: 'system', fontFamily: ' 宋体 ' });
  assert.equal(selected.font, 'system');
  assert.equal(selected.fontFamily, '宋体');
  assert.equal(normalizeLyricsAppearance({ ...selected, font: 'serif' }).fontFamily, undefined);
  assert.equal(normalizeLyricsAppearance({ font: 'system', fontFamily: '' }).fontFamily, 'Microsoft YaHei');
});

test('a family installed in multiple places is listed once with its localized name', () => {
  const entries = normalizeWindowsFonts([
    { family: 'Microsoft YaHei', label: 'Microsoft YaHei' },
    { family: 'microsoft yahei', label: '微软雅黑' },
    { family: 'Arial', label: 'Arial' },
    {}
  ]);
  assert.equal(entries.length, 2);
  assert.deepEqual(entries.find(entry => entry.family === 'Microsoft YaHei'), {
    family: 'Microsoft YaHei', label: '微软雅黑'
  });
});
