import { useEffect, useMemo, useRef, useState } from 'react';
import {
    currentLyric, lyricLineIndex, lyricsPosition, parseBilingualLrc, parseLrc,
    type LyricsPlayback, type LyricsTrack, type NeteaseLyricsResult
} from '../lyrics';
import { usePolling } from '../hooks/usePolling';
import { useColorMode } from '../ui-appearance';
import { DEFAULT_LYRICS_APPEARANCE } from '../lyrics-appearance';
import LyricsCaption from './LyricsCaption';
import './lyrics-window.css';

const MAX_LRC_BYTES = 256 * 1024;
const DESKTOP_APPEARANCE = { ...DEFAULT_LYRICS_APPEARANCE, color: 'var(--lyrics-active)', effect: 'plain' } as const;

function loadLrc(key: string): string {
    try {
        return localStorage.getItem(key) || '';
    } catch {
        return '';
    }
}

function decodeLrc(bytes: Uint8Array): string {
    if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
    if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
    try {
        return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
        return new TextDecoder('gb18030').decode(bytes);
    }
}

function TrackLyrics({ track, storageKey, playback }: {
    track: LyricsTrack;
    storageKey: string;
    playback: LyricsPlayback | null;
}) {
    const [localSource, setLocalSource] = useState(() => loadLrc(storageKey));
    const [preferLocal, setPreferLocal] = useState(false);
    const [online, setOnline] = useState<NeteaseLyricsResult>();
    const [attempt, setAttempt] = useState(0);
    const [message, setMessage] = useState('');
    const [now, setNow] = useState(Date.now);
    const [manual, setManual] = useState<{ positionMs: number; startedAt: number | null } | null>(null);
    const importVersion = useRef(0);
    const isNetease = track.player === 'netease';
    const lookup = isNetease && /^[0-9]{1,19}$/.test(track.id) ? window.electronAPI?.getNeteaseLyrics : undefined;
    const onlineSource = online?.status === 'ready' && !preferLocal;
    const source = onlineSource ? online.lrc : localSource;
    const translatedSource = onlineSource ? online.translatedLrc : undefined;
    const lines = useMemo(() => parseBilingualLrc(source, translatedSource), [source, translatedSource]);

    useEffect(() => {
        if (!lookup) return;
        let current = true;
        void lookup(track.id).then(result => {
            if (current) setOnline(result);
        }).catch(() => {
            if (current) setOnline({ status: 'error' });
        });
        return () => { current = false; };
    }, [lookup, track.id, attempt]);

    const emptyMessage = (() => {
        if (!isNetease) return '为这首歌导入带时间标签的本地歌词。';
        if (!lookup) return '当前歌曲没有可用于查询的网易云歌曲 ID。';
        if (!online) return '正在加载网易云歌词…';
        if (online.status === 'instrumental') return '网易云将这首歌标记为纯音乐。';
        if (online.status === 'error') return '网易云歌词加载失败。';
        return '这首歌暂无可同步的网易云歌词。';
    })();

    const fallbackPosition = manual
        ? manual.positionMs + (manual.startedAt === null ? 0 : Math.max(0, now - manual.startedAt))
        : 0;
    const position = manual || !playback ? fallbackPosition : lyricsPosition(playback, now);
    const activeIndex = manual || playback ? lyricLineIndex(lines, position) : -1;
    const line = manual ? lines[activeIndex] : currentLyric(lines, playback, now);
    const ticking = lines.length > 0 && (manual ? manual.startedAt !== null : Boolean(playback?.rate));

    useEffect(() => {
        if (!ticking) return;
        const timer = window.setInterval(() => setNow(Date.now()), 100);
        return () => window.clearInterval(timer);
    }, [ticking]);

    const importLrc = async (file: File) => {
        const version = ++importVersion.current;
        if (file.size > MAX_LRC_BYTES) {
            setMessage('歌词文件超过 256 KB');
            return;
        }
        try {
            const text = decodeLrc(new Uint8Array(await file.arrayBuffer()));
            if (version !== importVersion.current) return;
            if (!parseLrc(text).length) {
                setMessage('歌词文件里没有带时间标签的歌词');
                return;
            }
            setLocalSource(text);
            setPreferLocal(true);
            try {
                localStorage.setItem(storageKey, text);
                setMessage('');
            } catch {
                setMessage('无法保存歌词，本次仍可显示');
            }
        } catch {
            if (version === importVersion.current) setMessage('无法读取歌词文件');
        }
    };

    const startManual = (positionMs: number) => {
        const time = Date.now();
        setNow(time);
        setManual({ positionMs: Math.max(0, positionMs), startedAt: time });
    };
    const pauseManual = () => setManual({ positionMs: position, startedAt: null });

    return <>
        <header className="lyrics-header">
            <div className="lyrics-track">
                <h1 title={track.title}>{track.title}</h1>
                {track.artist && <p title={track.artist}>{track.artist}</p>}
            </div>
            <label className="lyrics-import">
                {lines.length ? '更换 LRC' : '导入 LRC'}
                <input type="file" accept=".lrc" onChange={event => {
                    const file = event.currentTarget.files?.[0];
                    event.currentTarget.value = '';
                    if (file) void importLrc(file);
                }} />
            </label>
        </header>
        {message && <p className="lyrics-message" role="status">{message}</p>}
        {lines.length > 0 ? <>
            <LyricsCaption className="lyrics-display" appearance={DESKTOP_APPEARANCE}
                line={line?.text} translation={line?.translation} />
            <footer className="lyrics-footer">
                <span>{onlineSource && '网易云歌词 · '}{manual ? '手动对齐' : playback ? '跟随播放器' : '暂无播放进度'}</span>
                {(manual || !playback) && <div className="lyrics-actions">
                    <button type="button" onClick={() => startManual(0)}>从头</button>
                    {manual && activeIndex > 0 &&
                        <button type="button" onClick={() => startManual(lines[activeIndex - 1].timeMs)}>上一句</button>}
                    {manual && activeIndex < lines.length - 1 &&
                        <button type="button" onClick={() => startManual(lines[activeIndex + 1].timeMs)}>下一句</button>}
                    {manual && (manual.startedAt === null
                        ? <button type="button" onClick={() => startManual(position)}>继续</button>
                        : <button type="button" onClick={pauseManual}>暂停</button>)}
                    {manual && <button type="button" onClick={() => setManual(null)}>恢复自动</button>}
                </div>}
            </footer>
        </> : <div className="lyrics-empty" role="status">
            <div>
                <p>{emptyMessage}</p>
                {online?.status === 'error' && <div className="lyrics-actions justify-center mt-2">
                    <button type="button" onClick={() => {
                        setOnline(undefined);
                        setAttempt(value => value + 1);
                    }}>重试</button>
                </div>}
            </div>
        </div>}
    </>;
}

export default function LyricsWindow() {
    const { colorMode } = useColorMode();
    const state = usePolling(async () => window.electronAPI?.getLyricsState?.(), { intervalMs: 300 });
    const track = state?.track;
    const key = track
        ? `awoo-lyrics:${JSON.stringify([track.player, track.id || [track.title, track.artist]])}`
        : '';
    return (
        <main className="lyrics-window" data-color-mode={colorMode}>
            {track ? <TrackLyrics key={key} track={track} storageKey={key} playback={state.playback} />
                : <p className="lyrics-empty">等待点歌机识别正在播放的歌曲</p>}
        </main>
    );
}
