import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { normalizeLyricFontFamily, type LocalLyricFont } from '../src/lyrics-appearance.ts';

const script = String.raw`
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName PresentationCore
$families = @([System.Windows.Media.Fonts]::SystemFontFamilies)
$userFonts = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'Microsoft\Windows\Fonts'
if ([IO.Directory]::Exists($userFonts)) {
    try {
        $uri = [Uri]::new($userFonts + [IO.Path]::DirectorySeparatorChar)
        $families += @([System.Windows.Media.Fonts]::GetFontFamilies($uri))
    } catch {}
}
$results = @(
    $english = [System.Windows.Markup.XmlLanguage]::GetLanguage('en-us')
    $chinese = [System.Windows.Markup.XmlLanguage]::GetLanguage('zh-cn')
    foreach ($font in $families) {
        $names = $font.FamilyNames
        $family = if ($names.ContainsKey($english)) { $names[$english] } else { $names.Values | Select-Object -First 1 }
        if (-not $family) { continue }
        $label = if ($names.ContainsKey($chinese)) { $names[$chinese] } else { $family }
        @{ family = $family; label = $label }
    }
)
ConvertTo-Json -InputObject $results -Compress
`;

export function normalizeWindowsFonts(value: unknown): LocalLyricFont[] {
    if (!Array.isArray(value)) return [];
    const unique = new Map<string, LocalLyricFont>();
    for (const entry of value) {
        const family = normalizeLyricFontFamily(entry?.family);
        if (!family) continue;
        const key = family.toLowerCase();
        const previous = unique.get(key);
        const label = normalizeLyricFontFamily(entry?.label) || family;
        if (!previous || (previous.label === previous.family && label !== family)) {
            unique.set(key, { family: previous?.family ?? family, label });
        }
    }
    return [...unique.values()].sort((a, b) => a.label.localeCompare(b.label, 'zh-CN'));
}

let pending: Promise<LocalLyricFont[]> | null = null;

export function listWindowsFonts(): Promise<LocalLyricFont[]> {
    if (process.platform !== 'win32') return Promise.resolve([]);
    if (pending) return pending;
    const windows = process.env.SystemRoot || 'C:\\Windows';
    const executable = join(windows, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    pending = new Promise<LocalLyricFont[]>((resolve, reject) => {
        execFile(executable, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', script], {
            windowsHide: true,
            encoding: 'utf8',
            timeout: 10_000,
            maxBuffer: 2 * 1024 * 1024
        }, (error, stdout) => {
            if (error) return reject(new Error('无法列出 Windows 字体'));
            try {
                resolve(normalizeWindowsFonts(JSON.parse(stdout)));
            } catch {
                reject(new Error('无法读取 Windows 字体列表'));
            }
        });
    }).finally(() => { pending = null; });
    return pending;
}
