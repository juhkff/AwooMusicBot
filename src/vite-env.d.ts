/// <reference types="vite/client" />

interface Window {
  electronAPI?: {
    internalApiOrigin: string;
    setWindowColorMode?: (mode: 'light' | 'dark') => void;
    getOverlayAlwaysOnTop?: () => boolean;
    setOverlayAlwaysOnTop?: (enabled: boolean) => boolean;
    openAdmin: (tab?: string) => void;
    openLyrics?: () => void;
    getLyricsState?: () => Promise<import('./lyrics').LyricsState>;
    listLyricsFonts?: () => Promise<import('./lyrics-appearance').LocalLyricFont[]>;
    launchNeteaseForLyrics?: () => Promise<import('../electron/netease-lyrics-launcher').NeteaseLyricsLaunchResult>;
    getNeteaseLyrics?: (id: string) => Promise<import('./lyrics').NeteaseLyricsResult>;
    openExternal: (url: string) => Promise<void>;
    claimWelcomeHint: (legacyHintWasShown: boolean) => Promise<boolean>;
    onAdminNavigate: (callback: (tab: string) => void) => () => void;
    onFlushPendingSaves?: (callback: () => Promise<unknown> | void) => () => void;
    closeWindow: () => void;
    minimizeWindow: () => void;
    resizeOverlay: (width: number, height: number) => void;
  };
}
