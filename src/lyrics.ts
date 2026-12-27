export interface LyricsTrack {
    player: string;
    id: string;
    title: string;
    artist: string;
}

export interface LyricsPlayback {
    positionMs: number;
    endMs: number;
    sampledAt: number;
    rate: number;
}

export interface LyricsState {
    track: LyricsTrack | null;
    playback: LyricsPlayback | null;
}

export type NeteaseLyricsResult =
    | { status: 'ready'; lrc: string; translatedLrc?: string }
    | { status: 'instrumental' | 'unavailable' | 'error' };

export interface LyricLine {
    timeMs: number;
    text: string;
    translation?: string;
}

export interface LyricsBackground {
    color: string;
    opacity: number;
}

export function normalizeLyricsBackground(value: unknown): LyricsBackground {
    const { color, opacity } = (value ?? {}) as Partial<LyricsBackground>;
    return {
        color: typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color) ? color.toLowerCase() : '#000000',
        opacity: typeof opacity === 'number' && Number.isFinite(opacity)
            ? Math.min(100, Math.max(0, Math.round(opacity)))
            : 15
    };
}

export function parseLrc(source: string): LyricLine[] {
    const offset = Number(source.match(/^\s*\[offset:\s*([+-]?\d+)\s*\]\s*$/im)?.[1] ?? 0);
    const lines: LyricLine[] = [];
    const timestamps = /\[(\d{1,4}):([0-5]\d)(?:[.:](\d{1,3}))?\]/g;
    for (const row of source.split(/\r?\n/)) {
        const text = row.replace(timestamps, '').trim();
        for (const tag of row.matchAll(timestamps)) {
            const timeMs = (Number(tag[1]) * 60 + Number(tag[2])) * 1000
                + Number((tag[3] ?? '').padEnd(3, '0'));
            lines.push({ timeMs: timeMs + (Number.isSafeInteger(offset) ? offset : 0), text });
        }
    }
    lines.sort((a, b) => a.timeMs - b.timeMs);
    const combined: LyricLine[] = [];
    for (const line of lines) {
        const previous = combined[combined.length - 1];
        if (previous?.timeMs === line.timeMs) {
            if (line.text && !previous.text.split('\n').includes(line.text)) {
                previous.text = previous.text ? previous.text + '\n' + line.text : line.text;
            }
        } else {
            combined.push(line);
        }
    }
    return combined.some(line => line.text) ? combined : [];
}

export function lyricLineIndex(lines: LyricLine[], positionMs: number): number {
    let first = 0;
    let end = lines.length;
    while (first < end) {
        const middle = Math.floor((first + end) / 2);
        if (lines[middle].timeMs <= positionMs) first = middle + 1;
        else end = middle;
    }
    return first - 1;
}

export function lyricsPosition(playback: LyricsPlayback, now: number): number {
    const elapsed = Math.max(0, now - playback.sampledAt);
    return Math.min(playback.endMs, playback.positionMs + elapsed * playback.rate);
}

export function parseBilingualLrc(source: string, translatedSource = ''): LyricLine[] {
    const chinese = /\p{Script=Han}/u;
    const original = parseLrc(source).map(({ timeMs, text }): LyricLine => {
        const [line, ...parallel] = text.split('\n');
        const translation = parallel.find(text => chinese.test(text) && text !== line);
        return translation ? { timeMs, text: line, translation } : { timeMs, text: line };
    });
    const matchDistances = new Map<number, number>();
    for (const translated of parseLrc(translatedSource)) {
        const translation = translated.text.split('\n').find(text => chinese.test(text));
        if (!translation) continue;
        // Providers sometimes round one track to centiseconds. Pair each
        // translated cue with only its nearest original cue, up to 750 ms.
        const before = lyricLineIndex(original, translated.timeMs);
        const after = before + 1;
        const difference = (index: number) => original[index]
            ? Math.abs(original[index].timeMs - translated.timeMs)
            : Infinity;
        const index = difference(before) <= difference(after) ? before : after;
        const distance = difference(index);
        const line = original[index];
        if (!line?.text || line.text.normalize('NFKC') === translation.normalize('NFKC')
            || distance > 750 || distance >= (matchDistances.get(index) ?? Infinity)) continue;
        line.translation = translation;
        matchDistances.set(index, distance);
    }
    return original;
}

export function currentLyric(lines: LyricLine[], playback: LyricsPlayback | null, now: number): LyricLine | undefined {
    if (!playback) return undefined;
    const position = lyricsPosition(playback, now);
    return position < playback.endMs ? lines[lyricLineIndex(lines, position)] : undefined;
}
