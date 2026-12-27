import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  currentLyric, normalizeLyricsBackground, parseBilingualLrc,
  type LyricLine, type LyricsPlayback, type LyricsTrack, type NeteaseLyricsResult
} from '../src/lyrics.ts';
import { isNeteaseLyricsId } from './netease-lyrics.ts';
import { LYRICS_CAPTION_CSS, lyricFontCss, normalizeLyricsAppearance, observeLyricsCaption } from '../src/lyrics-appearance.ts';

const page = `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>嗷呜点歌机 · 直播歌词</title>
  <link rel="stylesheet" href="/lyrics/style.css">
  <script src="/lyrics/display.js" defer></script>
</head>
<body class="lyrics-caption" data-font="system" data-effect="shadow">
  <div class="lyrics-caption__stack">
    <p class="lyrics-caption__line" hidden><span id="lyric" class="lyrics-caption__text"></span></p>
    <p class="lyrics-caption__line lyrics-caption__translation" hidden><span id="translation" class="lyrics-caption__text"></span></p>
  </div>
  <p id="preview-status" role="status" hidden></p>
</body>
</html>`;

const style = `
html,body{margin:0;width:100%;height:100%;overflow:hidden;background:transparent}
#preview-status{position:absolute;bottom:8px;left:12px;margin:0;padding:5px 9px;border-radius:6px;background:#172333;color:#f3f7fc;font:13px/1.4 system-ui,sans-serif}
${LYRICS_CAPTION_CSS}
`;

const script = `
const display = document.getElementById('lyric');
const translated = document.getElementById('translation');
const status = document.getElementById('preview-status');
const query = new URLSearchParams(location.search);
const preview = query.get('preview') === '1';
const root = document.body;
const captionFit = (${observeLyricsCaption.toString()})(root);
let lastAppearance = '';
const messages = {
  'no-track': '等待点歌机识别当前歌曲',
  'unsupported': '当前歌曲暂无可用的网易云歌曲 ID',
  'loading': '正在加载网易云歌词',
  'no-lyrics': '这首歌暂无可同步的网易云歌词',
  'lyric-error': '网易云歌词加载失败，稍后自动重试',
  'no-position': '歌词已加载，正在等待网易云播放进度',
  'ready': '播放进度已同步',
  'offline': '点歌机服务未连接'
};
function setRow(element, text) {
  if (element.textContent === text) return false;
  element.textContent = text;
  element.parentElement.hidden = !text;
  return true;
}
function paint(line, translation, state, background, appearance) {
  const text = line || (preview ? 'The melody stays with us tonight' : '');
  const chinese = line ? translation : preview ? '让旋律停留在此刻' : '';
  const lineChanged = setRow(display, text);
  const translationChanged = setRow(translated, chinese);
  root.style.backgroundColor = text && /^#[0-9a-f]{8}$/i.test(background) ? background : 'transparent';
  let styleChanged = false;
  if (appearance) {
    const serialized = JSON.stringify(appearance);
    if (serialized !== lastAppearance) {
      lastAppearance = serialized;
      styleChanged = true;
      root.dataset.font = appearance.font;
      root.dataset.effect = appearance.effect;
      root.style.setProperty('--lyrics-local-font', appearance.localFontCss || '');
      root.style.setProperty('--lyrics-ink', appearance.color);
      root.style.setProperty('--lyrics-size', appearance.size);
      root.style.setProperty('--lyrics-weight', appearance.weight);
      root.style.setProperty('--lyrics-alignment', appearance.align);
    }
  }
  if (lineChanged || translationChanged || styleChanged) captionFit.fit();
  if (preview) {
    status.hidden = false;
    status.textContent = Object.prototype.hasOwnProperty.call(messages, state) ? messages[state] : messages.offline;
  }
}
paint('', '', 'offline');
async function refresh() {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 2000);
  try {
    const response = await fetch('/lyrics/line', { cache: 'no-store', signal: controller.signal });
    if (!response.ok) throw new Error('Lyrics unavailable');
    const { line, translation, state, background, appearance } = await response.json();
    paint(typeof line === 'string' ? line : '', typeof translation === 'string' ? translation : '', state, background, appearance);
  } catch {
    paint('', '', 'offline');
  } finally {
    clearTimeout(timeout);
    setTimeout(refresh, 180);
  }
}
void refresh();
`;

export function createObsLyricsHost({
  getTrack, getPlayback, loadLyrics, getBackground = () => undefined,
  getAppearance = () => undefined, now = Date.now
}: {
  getTrack: () => LyricsTrack | null;
  getPlayback: (track: LyricsTrack) => LyricsPlayback | null;
  loadLyrics: (id: string) => Promise<NeteaseLyricsResult>;
  getBackground?: () => unknown;
  getAppearance?: () => unknown;
  now?: () => number;
}) {
  let active: {
    id: string;
    lines: LyricLine[];
    phase: 'loading' | 'ready' | 'no-lyrics' | 'lyric-error';
    retryAt: number;
  } | null = null;

  function readLine(): { line: string; translation?: string; state: string } {
    const track = getTrack();
    if (track?.player !== 'netease' || !isNeteaseLyricsId(track.id)) {
      active = null;
      return { line: '', state: track ? 'unsupported' : 'no-track' };
    }
    const time = now();
    if (active?.id !== track.id || active.retryAt <= time) {
      const request: NonNullable<typeof active> = { id: track.id, lines: [], phase: 'loading', retryAt: Infinity };
      active = request;
      const retry = () => {
        request.phase = 'lyric-error';
        request.retryAt = now() + 12_000;
      };
      void loadLyrics(track.id).then(result => {
        if (result.status === 'error') return retry();
        if (result.status === 'ready') request.lines = parseBilingualLrc(result.lrc, result.translatedLrc);
        request.phase = request.lines.length ? 'ready' : 'no-lyrics';
      }).catch(retry);
    }
    // Both the worker and the request are shared by every browser source.
    const playback = getPlayback(track);
    if (active.phase !== 'ready') return { line: '', state: active.phase };
    if (!playback) return { line: '', state: 'no-position' };
    const current = currentLyric(active.lines, playback, time);
    return { line: current?.text ?? '', translation: current?.translation, state: 'ready' };
  }

  return {
    serve(req: IncomingMessage, res: ServerResponse, pathname: string): boolean {
      if (pathname !== '/lyrics' && !pathname.startsWith('/lyrics/')) return false;
      res.removeHeader('Access-Control-Allow-Origin');
      res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
      const origin = req.headers.origin;
      const site = req.headers['sec-fetch-site'];
      if ((origin && origin !== `http://${req.headers.host}`)
        || site === 'cross-site' || site === 'same-site') {
        res.writeHead(403).end();
      } else if (pathname === '/lyrics') {
        res.writeHead(302, { Location: '/lyrics/' }).end();
      } else if (pathname === '/lyrics/') {
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Content-Security-Policy': "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'"
        }).end(page);
      } else if (pathname === '/lyrics/style.css') {
        res.writeHead(200, { 'Content-Type': 'text/css; charset=utf-8' }).end(style);
      } else if (pathname === '/lyrics/display.js') {
        res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8' }).end(script);
      } else if (pathname === '/lyrics/line') {
        const { color, opacity } = normalizeLyricsBackground(getBackground());
        const alpha = Math.round(opacity * 255 / 100).toString(16).padStart(2, '0');
        const appearance = normalizeLyricsAppearance(getAppearance());
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' })
          .end(JSON.stringify({
            ...readLine(),
            background: color + alpha,
            appearance: appearance.fontFamily
              ? { ...appearance, localFontCss: lyricFontCss(appearance.fontFamily) }
              : appearance
          }));
      } else {
        res.writeHead(404).end();
      }
      return true;
    }
  };
}
