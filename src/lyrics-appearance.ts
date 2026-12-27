export const LYRIC_FONTS = [
    { value: 'sans', label: '现代无衬线' },
    { value: 'serif', label: '经典衬线' },
    { value: 'rounded', label: '圆润' }
] as const;

export const LYRIC_ALIGNMENTS = [
    { value: 'left', label: '左对齐' },
    { value: 'center', label: '居中' },
    { value: 'right', label: '右对齐' }
] as const;

export const LYRIC_EFFECTS = [
    { value: 'shadow', label: '柔和阴影' },
    { value: 'outline', label: '细描边' },
    { value: 'glow', label: '柔光' },
    { value: 'plain', label: '无效果' }
] as const;

export interface LyricsAppearance {
    color: string;
    font: typeof LYRIC_FONTS[number]['value'] | 'system';
    fontFamily?: string;
    size: number;
    weight: 400 | 600 | 700;
    align: typeof LYRIC_ALIGNMENTS[number]['value'];
    effect: typeof LYRIC_EFFECTS[number]['value'];
}

export interface LocalLyricFont {
    family: string;
    label: string;
}

export function normalizeLyricFontFamily(value: unknown): string {
    if (typeof value !== 'string' || /\p{Cc}/u.test(value)) return '';
    const family = value.trim().normalize('NFC');
    return family.length <= 256 ? family : '';
}

// A font family is a single quoted CSS string, even if its name has a comma
// or is spelled like a CSS keyword. It must never become a CSS font list.
export function lyricFontCss(family: string | undefined): string {
    const name = normalizeLyricFontFamily(family);
    return name ? '"' + name.replace(/["\\]/g, '\\$&') + '"' : '';
}

export const LYRIC_SIZE_MIN = 22;
export const LYRIC_SIZE_MAX = 90;
export const DEFAULT_LYRICS_FONT = 'Microsoft YaHei';
export const DEFAULT_LYRICS_APPEARANCE: Readonly<LyricsAppearance> = {
    color: '#f7f5ff',
    font: 'system',
    fontFamily: DEFAULT_LYRICS_FONT,
    size: 50,
    weight: 600,
    align: 'center',
    effect: 'shadow'
};

export const LYRICS_PRESETS: readonly { label: string; style: LyricsAppearance }[] = [
    { label: '柔和白', style: { ...DEFAULT_LYRICS_APPEARANCE } },
    { label: '浅底深字', style: { ...DEFAULT_LYRICS_APPEARANCE, color: '#252039', effect: 'plain' } },
    { label: '淡紫柔光', style: { ...DEFAULT_LYRICS_APPEARANCE, color: '#e8dbff', effect: 'glow' } },
    { label: '高对比', style: { ...DEFAULT_LYRICS_APPEARANCE, color: '#ffffff', weight: 700, effect: 'outline' } }
];

function fromOptions<T extends string>(
    value: unknown, options: readonly { value: T }[], fallback: T
): T {
    return options.find(option => option.value === value)?.value ?? fallback;
}

export function normalizeLyricsAppearance(value: unknown): LyricsAppearance {
    const { color, font, fontFamily, size, weight, align, effect } = (value ?? {}) as Partial<LyricsAppearance>;
    const defaults = DEFAULT_LYRICS_APPEARANCE;
    const quickFont = LYRIC_FONTS.find(option => option.value === font)?.value;
    const localFamily = font === 'system' ? normalizeLyricFontFamily(fontFamily) : '';
    return {
        color: typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color) ? color.toLowerCase() : defaults.color,
        ...(quickFont ? { font: quickFont }
            : { font: 'system' as const, fontFamily: localFamily || DEFAULT_LYRICS_FONT }),
        size: typeof size === 'number' && Number.isFinite(size)
            ? Math.max(LYRIC_SIZE_MIN, Math.min(LYRIC_SIZE_MAX, Math.round(size)))
            : defaults.size,
        weight: weight === 400 || weight === 600 || weight === 700 ? weight : defaults.weight,
        align: fromOptions(align, LYRIC_ALIGNMENTS, defaults.align),
        effect: fromOptions(effect, LYRIC_EFFECTS, defaults.effect)
    };
}

// Both the actual browser source and the control panel preview use these
// rules. The size setting is in pixels for a 960-pixel-wide source.
export const LYRICS_CAPTION_CSS = `
.lyrics-caption {
    --lyrics-ink: #f7f5ff;
    --lyrics-size: 50;
    --lyrics-weight: 600;
    --lyrics-alignment: center;
    container-type: size;
    display: grid;
    align-items: center;
    box-sizing: border-box;
    width: 100%;
    height: 100%;
    overflow: hidden;
    color: var(--lyrics-ink);
    text-align: var(--lyrics-alignment);
    font-family: "Microsoft YaHei", "Segoe UI", sans-serif;
}
.lyrics-caption[data-font="sans"] {
    font-family: "Segoe UI Variable", "Segoe UI", "Microsoft YaHei UI", sans-serif;
}
.lyrics-caption[data-font="serif"] {
    font-family: Georgia, "Songti SC", SimSun, serif;
}
.lyrics-caption[data-font="rounded"] {
    font-family: "Arial Rounded MT Bold", "Trebuchet MS", "Microsoft YaHei UI", sans-serif;
}
.lyrics-caption[data-font="system"] {
    font-family: var(--lyrics-local-font, "Microsoft YaHei"), "Microsoft YaHei", "Segoe UI", sans-serif;
}
.lyrics-caption__stack {
    min-width: 0;
    padding: 6px 4.6%;
}
.lyrics-caption__line {
    display: flex;
    justify-content: var(--lyrics-alignment);
    margin: 0;
    min-width: 0;
    font-size: clamp(12px, min(calc(var(--lyrics-size) * 0.104167vw), 32vh), 100px);
    font-size: clamp(12px, min(calc(var(--lyrics-size) * 0.104167cqw), 32cqh), 100px);
    font-weight: var(--lyrics-weight);
    line-height: 1.24;
    letter-spacing: 0.012em;
}
.lyrics-caption__line[hidden] { display: none; }
.lyrics-caption__translation {
    font-size: clamp(10px, min(calc(var(--lyrics-size) * 0.08125vw), 25vh), 78px);
    font-size: clamp(10px, min(calc(var(--lyrics-size) * 0.08125cqw), 25cqh), 78px);
    opacity: .86;
}
.lyrics-caption__text {
    display: block;
    flex: none;
    white-space: nowrap;
    transform: scale(var(--lyrics-fit, 1));
    transform-origin: var(--lyrics-alignment) center;
}
.lyrics-caption[data-effect="shadow"] .lyrics-caption__line {
    text-shadow: 0 0.035em 0.12em rgb(13 10 29 / 64%), 0 0.12em 0.42em rgb(13 10 29 / 36%);
}
.lyrics-caption[data-effect="outline"] .lyrics-caption__line {
    paint-order: stroke fill;
    -webkit-text-stroke: 0.055em rgb(17 15 31 / 90%);
    text-shadow: 0 0.07em 0.23em rgb(13 10 29 / 58%);
}
.lyrics-caption[data-effect="glow"] .lyrics-caption__line {
    text-shadow: 0 0.035em 0.14em rgb(22 15 43 / 76%), 0 0 0.42em rgb(156 121 239 / 76%);
}
`;

// Kept self-contained so the same resize behavior can run in the built-in
// OBS page, the desktop window and the appearance preview.
export function observeLyricsCaption(caption: HTMLElement) {
    let frame = 0;
    function fit() {
        caption.style.setProperty('--lyrics-fit', '1');
        let ratio = 1;
        caption.querySelectorAll<HTMLElement>('.lyrics-caption__line:not([hidden])').forEach(row => {
            const width = row.firstElementChild?.getBoundingClientRect().width || 0;
            if (width > 0) ratio = Math.min(ratio, Math.max(0, row.clientWidth - 3) / width);
        });
        if (ratio < 1) caption.style.setProperty('--lyrics-fit', String(ratio));
    }
    function schedule() {
        if (frame) return;
        frame = requestAnimationFrame(() => {
            frame = 0;
            fit();
        });
    }
    const resize = new ResizeObserver(schedule);
    resize.observe(caption);
    document.fonts?.addEventListener('loadingdone', schedule);
    return {
        fit,
        schedule,
        close() {
            resize.disconnect();
            document.fonts?.removeEventListener('loadingdone', schedule);
            if (frame) cancelAnimationFrame(frame);
        }
    };
}
