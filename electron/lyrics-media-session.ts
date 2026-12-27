import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { createJsonlLineBuffer } from './jsonl-line-buffer.ts';
import type { LyricsPlayback, LyricsTrack } from '../src/lyrics';

// This helper only reads the public Windows media-session API. It lives as
// long as a lyrics display needs it, and exits if the parent's stdin closes.
const script = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$managerType = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager,Windows.Media.Control,ContentType=WindowsRuntime]
$propertiesType = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties,Windows.Media.Control,ContentType=WindowsRuntime]
$asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.IsGenericMethod -and $_.GetParameters().Count -eq 1 -and
    $_.GetParameters()[0].ParameterType.Name.StartsWith('IAsyncOperation')
} | Select-Object -First 1
function Wait-WinRtResult($operation, $type) {
    $task = $asTask.MakeGenericMethod($type).Invoke($null, @($operation))
    if (-not $task.Wait(1200)) { throw 'Media session query timed out' }
    return $task.Result
}
$manager = Wait-WinRtResult ($managerType::RequestAsync()) $managerType
$parentClosed = [Console]::OpenStandardInput().ReadAsync([byte[]]::new(1), 0, 1)
while (-not $parentClosed.IsCompleted) {
    $samples = @(foreach ($media in $manager.GetSessions()) {
        try {
            $properties = Wait-WinRtResult ($media.TryGetMediaPropertiesAsync()) $propertiesType
            $timeline = $media.GetTimelineProperties()
            $info = $media.GetPlaybackInfo()
            if ($null -eq $properties -or $timeline.EndTime -le $timeline.StartTime) { continue }
            $rate = 0
            if ($info.PlaybackStatus.ToString() -eq 'Playing') {
                $rate = 1
                if ($info.PlaybackRate -gt 0) { $rate = $info.PlaybackRate }
            } elseif ($info.PlaybackStatus.ToString() -ne 'Paused') {
                continue
            }
            @{
                sourceApp = $media.SourceAppUserModelId
                title = $properties.Title
                artist = $properties.Artist
                positionMs = ($timeline.Position - $timeline.StartTime).TotalMilliseconds
                endMs = ($timeline.EndTime - $timeline.StartTime).TotalMilliseconds
                updatedAt = $timeline.LastUpdatedTime.ToUnixTimeMilliseconds()
                rate = $rate
            }
        } catch {
            continue
        }
    })
    [Console]::WriteLine((ConvertTo-Json -InputObject @{ sessions = $samples } -Depth 3 -Compress))
    Start-Sleep -Milliseconds 350
}
`;

function metadataKey(value: unknown): string {
    return typeof value === 'string' ? value.normalize('NFKC').replace(/\s+/gu, '').toLowerCase() : '';
}

export function matchLyricsPlayback(track: LyricsTrack, sessions: unknown[], now: number): LyricsPlayback | null {
    const title = metadataKey(track.title);
    const artist = metadataKey(track.artist);
    const candidates = sessions.filter((sample): sample is Record<string, unknown> => {
        if (!sample || typeof sample !== 'object') return false;
        const media = sample as Record<string, unknown>;
        const mediaArtist = metadataKey(media.artist);
        return !!title && title === metadataKey(media.title) && (!mediaArtist || !artist || mediaArtist === artist);
    });
    const netease = track.player === 'netease' ? candidates.filter(media =>
        typeof media.sourceApp === 'string' && /cloudmusic|netease|orpheus|music\.163/i.test(media.sourceApp)
    ) : [];
    const pool = netease.length ? netease : candidates;
    const exact = artist ? pool.filter(media => metadataKey(media.artist) === artist) : [];
    const matches = exact.length ? exact : pool;
    if (matches.length !== 1) return null;
    const { positionMs, endMs, updatedAt, rate } = matches[0];
    if (typeof positionMs !== 'number' || !Number.isFinite(positionMs) || positionMs < 0
        || typeof endMs !== 'number' || !Number.isFinite(endMs) || endMs <= 0 || positionMs > endMs
        || typeof updatedAt !== 'number' || !Number.isFinite(updatedAt)
        || typeof rate !== 'number' || !Number.isFinite(rate) || rate < 0) return null;
    return {
        positionMs: Math.min(endMs, positionMs + Math.max(0, now - updatedAt) * rate),
        endMs,
        rate,
        sampledAt: now
    };
}

export function startLyricsMediaSession() {
    const executable = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    let snapshot: { sessions: unknown[]; receivedAt: number } | null = null;
    const child = process.platform === 'win32'
        ? spawn(executable, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', script], {
            windowsHide: true,
            stdio: ['pipe', 'pipe', 'ignore']
        })
        : null;
    if (child) {
        const buffer = createJsonlLineBuffer({
            maxBufferedChars: 128 * 1024,
            onMessage(value) {
                if (Array.isArray(value.sessions)) snapshot = { sessions: value.sessions, receivedAt: Date.now() };
            },
            onInvalid() {},
            onOverflow() {}
        });
        child.stdout.setEncoding('utf8').on('data', chunk => buffer.push(chunk));
        child.stdin.on('error', () => {});
        child.on('error', () => { snapshot = null; });
        child.on('close', () => { snapshot = null; });
    }
    return {
        read(track: LyricsTrack): LyricsPlayback | null {
            const now = Date.now();
            return snapshot && now - snapshot.receivedAt <= 3500
                ? matchLyricsPlayback(track, snapshot.sessions, now)
                : null;
        },
        close() {
            child?.kill();
        }
    };
}
