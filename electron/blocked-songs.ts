import type { QueueSongLike } from './queue-head-policy.ts';

export interface BlockedSong {
  title: string;
  /** Empty matches every artist with this title. */
  artist: string;
}

function matchKey(value: unknown): string {
  return typeof value === 'string'
    ? value.normalize('NFKC').replace(/\s+/gu, '').toLowerCase()
    : '';
}

export function normalizeBlockedSongs(value: unknown): BlockedSong[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const songs: BlockedSong[] = [];
  for (const entry of value) {
    if (typeof entry?.title !== 'string' || !matchKey(entry.title)) continue;
    // A malformed artist must not turn a specific rule into an all-artist ban.
    if (entry.artist !== undefined && typeof entry.artist !== 'string') continue;
    const title = entry.title.trim();
    const artist = entry.artist?.trim() ?? '';
    const key = JSON.stringify([matchKey(title), matchKey(artist)]);
    if (seen.has(key)) continue;
    seen.add(key);
    songs.push({ title, artist });
  }
  return songs;
}

/** Match the player's resolved metadata, including requests made by ID or link. */
export function isSongBlocked(song: QueueSongLike, rules: readonly BlockedSong[] = []): boolean {
  if (!rules.length) return false;
  const title = matchKey(song.SongName ?? song.title);
  const artist = matchKey(song.ArtistName ?? song.artist);
  return rules.some(rule => matchKey(rule.title) === title
    && (!rule.artist || matchKey(rule.artist) === artist));
}
