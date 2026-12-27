import { useEffect, useState } from 'react';
import {
    LYRICS_PRESETS, LYRIC_ALIGNMENTS, LYRIC_EFFECTS, LYRIC_FONTS,
    LYRIC_SIZE_MIN, LYRIC_SIZE_MAX, type LocalLyricFont, type LyricsAppearance
} from '../lyrics-appearance';
import type { LyricsBackground } from '../lyrics';
import LyricsCaption from './LyricsCaption';
import './lyrics-appearance-controls.css';

interface Props {
    appearance: LyricsAppearance;
    background: LyricsBackground;
    onAppearanceChange: (change: Partial<LyricsAppearance>) => void;
    onBackgroundChange: (change: Partial<LyricsBackground>) => void;
}

const matchingPreset = (appearance: LyricsAppearance, preset: LyricsAppearance) =>
    (Object.keys(preset) as (keyof LyricsAppearance)[]).every(key => preset[key] === appearance[key]);

const systemFontOption = (family: string) => `system:${family}`;

function LyricsFontPicker({ appearance, onChange }: {
    appearance: LyricsAppearance;
    onChange: Props['onAppearanceChange'];
}) {
    const [fonts, setFonts] = useState<LocalLyricFont[]>([]);
    const [filter, setFilter] = useState('');
    const [refresh, setRefresh] = useState(0);
    const listFonts = window.electronAPI?.listLyricsFonts;
    const [status, setStatus] = useState<'loading' | 'ready' | 'error'>(listFonts ? 'loading' : 'ready');
    const query = filter.trim().normalize('NFKC').toLocaleLowerCase('zh-CN');
    const filtered = fonts.filter(({ family, label }) => [family, label].some(name =>
        name.normalize('NFKC').toLocaleLowerCase('zh-CN').includes(query)
    ));
    const selectedFamily = appearance.font === 'system' ? appearance.fontFamily : undefined;
    const value = selectedFamily ? systemFontOption(selectedFamily) : appearance.font;
    const selectedFont = selectedFamily && fonts.find(font => font.family === selectedFamily);

    useEffect(() => {
        let cancelled = false;
        listFonts?.().then(fonts => {
            if (!cancelled) {
                setFonts(fonts);
                setStatus('ready');
            }
        }).catch(() => { if (!cancelled) setStatus('error'); });
        return () => { cancelled = true; };
    }, [listFonts, refresh]);

    return (
        <div className="lyrics-font-picker">
            <label>
                字体
                <select aria-label="字体" title={selectedFont ? `${selectedFont.label} · ${selectedFont.family}` : selectedFamily}
                    value={value} onChange={event => {
                    const next = event.target.value;
                    if (next.startsWith('system:')) onChange({ font: 'system', fontFamily: next.slice('system:'.length) });
                    else onChange({ font: next as LyricsAppearance['font'], fontFamily: undefined });
                }}>
                    <optgroup label="快捷字体">
                        {LYRIC_FONTS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
                    </optgroup>
                    {selectedFamily && !filtered.some(font => font.family === selectedFamily) && (
                        <option value={value}>{selectedFont ? selectedFont.label : selectedFamily}（当前字体）</option>
                    )}
                    {filtered.length > 0 && (
                        <optgroup label="本机字体">
                            {filtered.map(({ family, label }) => (
                                <option key={family} value={systemFontOption(family)}>
                                    {label === family ? family : `${label} · ${family}`}
                                </option>
                            ))}
                        </optgroup>
                    )}
                </select>
            </label>
            <label>
                搜索本机字体
                <input type="search" aria-label="搜索本机字体" placeholder="输入中英文名称"
                    value={filter} onChange={event => setFilter(event.target.value)} />
            </label>
            <div className="lyrics-font-status">
                <span role="status">
                    {status === 'error' ? '读取字体失败' : status === 'loading' ? '正在读取字体…'
                        : query ? `${filtered.length} 个搜索结果` : `${fonts.length} 个本机字体`}
                </span>
                <button type="button" disabled={status === 'loading' || !listFonts}
                    onClick={() => { setStatus('loading'); setRefresh(value => value + 1); }}>
                    刷新字体
                </button>
            </div>
        </div>
    );
}

export default function LyricsAppearanceControls({
    appearance, background, onAppearanceChange, onBackgroundChange
}: Props) {
    const [darkPreview, setDarkPreview] = useState(false);
    const alpha = Math.round(background.opacity * 255 / 100).toString(16).padStart(2, '0');
    return (
        <section className="lyrics-style-controls" aria-label="直播歌词样式">
            <div className="lyrics-style-presets" aria-label="样式预设">
                {LYRICS_PRESETS.map(preset => (
                    <button key={preset.label} type="button"
                        aria-pressed={matchingPreset(appearance, preset.style)}
                        onClick={() => onAppearanceChange(preset.style)}>
                        {preset.label}
                    </button>
                ))}
            </div>
            <div className="lyrics-style-preview">
                <div className="lyrics-style-preview-bar">
                    <span>效果预览</span>
                    <button type="button" aria-pressed={darkPreview} onClick={() => setDarkPreview(value => !value)}>
                        {darkPreview ? '切换到浅底预览' : '切换到深底预览'}
                    </button>
                </div>
                <div className="lyrics-style-preview-stage" data-dark={darkPreview}>
                    <LyricsCaption appearance={appearance} backgroundColor={background.color + alpha}
                        line="The melody stays with us tonight" translation="让旋律停留在此刻" />
                </div>
            </div>
            <fieldset className="lyrics-style-fields">
                <legend>文字</legend>
                <LyricsFontPicker appearance={appearance} onChange={onAppearanceChange} />
                <label>
                    粗细
                    <select aria-label="粗细" value={appearance.weight} onChange={event => onAppearanceChange({
                        weight: Number(event.target.value) as LyricsAppearance['weight']
                    })}>
                        <option value={400}>常规</option>
                        <option value={600}>半粗</option>
                        <option value={700}>粗体</option>
                    </select>
                </label>
                <label>
                    对齐
                    <select aria-label="对齐" value={appearance.align} onChange={event => onAppearanceChange({
                        align: event.target.value as LyricsAppearance['align']
                    })}>
                        {LYRIC_ALIGNMENTS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
                    </select>
                </label>
                <label>
                    文字效果
                    <select aria-label="文字效果" value={appearance.effect} onChange={event => onAppearanceChange({
                        effect: event.target.value as LyricsAppearance['effect']
                    })}>
                        {LYRIC_EFFECTS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
                    </select>
                </label>
                <label>
                    文字颜色
                    <span className="lyrics-style-swatch">
                        <input type="color" aria-label="文字颜色" value={appearance.color}
                            onChange={event => onAppearanceChange({ color: event.target.value })} />
                        <span aria-hidden="true">{appearance.color.toUpperCase()}</span>
                    </span>
                </label>
                <label>
                    <span className="lyrics-style-field-label">字号 <span>{appearance.size} px</span></span>
                    <input type="range" min={LYRIC_SIZE_MIN} max={LYRIC_SIZE_MAX} value={appearance.size}
                        aria-label="字号" aria-valuetext={`${appearance.size} 像素，以 960 像素宽的来源为准`}
                        onChange={event => onAppearanceChange({ size: event.target.valueAsNumber })} />
                </label>
            </fieldset>
            <fieldset className="lyrics-style-fields">
                <legend>背景</legend>
                <label>
                    背景颜色
                    <span className="lyrics-style-swatch">
                        <input type="color" aria-label="背景颜色" value={background.color}
                            onChange={event => onBackgroundChange({ color: event.target.value })} />
                        <span aria-hidden="true">{background.color.toUpperCase()}</span>
                    </span>
                </label>
                <label>
                    <span className="lyrics-style-field-label">背景不透明度 <span>{background.opacity}%</span></span>
                    <input type="range" min="0" max="100" value={background.opacity}
                        aria-label="背景不透明度"
                        onChange={event => onBackgroundChange({ opacity: event.target.valueAsNumber })} />
                </label>
            </fieldset>
        </section>
    );
}
