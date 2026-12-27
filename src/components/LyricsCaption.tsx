import { useLayoutEffect, useRef, type CSSProperties } from 'react';
import {
    DEFAULT_LYRICS_APPEARANCE, LYRICS_CAPTION_CSS, lyricFontCss, observeLyricsCaption, type LyricsAppearance
} from '../lyrics-appearance';

export default function LyricsCaption({
    line, translation, appearance = DEFAULT_LYRICS_APPEARANCE, backgroundColor, className = ''
}: {
    line?: string;
    translation?: string;
    appearance?: LyricsAppearance;
    backgroundColor?: string;
    className?: string;
}) {
    const root = useRef<HTMLDivElement>(null);
    const fit = useRef<ReturnType<typeof observeLyricsCaption>>();

    useLayoutEffect(() => {
        if (!root.current) return;
        const watcher = observeLyricsCaption(root.current);
        fit.current = watcher;
        return () => watcher.close();
    }, []);

    useLayoutEffect(() => {
        fit.current?.fit();
    }, [line, translation, appearance]);

    const style = {
        '--lyrics-ink': appearance.color,
        '--lyrics-size': appearance.size,
        '--lyrics-weight': appearance.weight,
        '--lyrics-alignment': appearance.align,
        '--lyrics-local-font': lyricFontCss(appearance.fontFamily),
        backgroundColor
    } as CSSProperties;

    return (
        <div ref={root} className={`lyrics-caption ${className}`}
            aria-label="当前歌词" data-font={appearance.font} data-effect={appearance.effect} style={style}>
            <style>{LYRICS_CAPTION_CSS}</style>
            <div className="lyrics-caption__stack">
                <p className="lyrics-caption__line" hidden={!line}>
                    <span className="lyrics-caption__text">{line}</span>
                </p>
                <p className="lyrics-caption__line lyrics-caption__translation" hidden={!line || !translation}>
                    <span className="lyrics-caption__text">{translation}</span>
                </p>
            </div>
        </div>
    );
}
