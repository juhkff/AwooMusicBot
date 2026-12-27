import { useState } from 'react';
import { isSongBlocked, type BlockedSong } from '../../electron/blocked-songs';
import { UiIcon } from '../ui-icons';

interface Props {
    songs: BlockedSong[];
    current?: { SongName: string; ArtistName?: string } | null;
    onChange: (songs: BlockedSong[]) => void;
}

export default function BlockedSongsPanel({ songs, current, onChange }: Props) {
    const [title, setTitle] = useState('');
    const [artist, setArtist] = useState('');
    const entry = { title: title.trim(), artist: artist.trim() };
    const duplicate = !!entry.title && isSongBlocked(entry, songs);

    return (
        <section className="bg-white/5 p-6 rounded-xl border border-white/10 space-y-4 mb-6">
            <div className="flex items-center justify-between gap-3 border-b border-white/10 pb-3">
                <h3 className="text-sm font-bold text-blue-400 tracking-widest">
                    <UiIcon name="shield" /> 禁播歌曲列表（{songs.length}）
                </h3>
                {current?.SongName && (
                    <button type="button" className="text-xs text-blue-400 hover:underline"
                        title={current.SongName}
                        onClick={() => {
                            setTitle(current.SongName);
                            setArtist(current.ArtistName === '未知歌手' ? '' : current.ArtistName || '');
                        }}>
                        填入当前歌曲
                    </button>
                )}
            </div>
            <p className="text-xs text-gray-400 leading-relaxed">
                按播放器返回的完整歌名匹配，忽略空格、大小写和全半角。歌手留空时禁播所有同名歌曲。
                保存后会移出匹配的待播歌曲，正在播放的歌可继续播完。
            </p>
            <form className="flex flex-wrap items-end gap-3" onSubmit={event => {
                event.preventDefault();
                if (!entry.title || duplicate) return;
                onChange([entry, ...songs]);
                setTitle('');
                setArtist('');
            }}>
                <label className="flex-1 min-w-[150px] text-xs text-gray-400">
                    歌名
                    <input required value={title} onChange={event => setTitle(event.target.value)}
                        placeholder="输入完整歌名" className="block w-full mt-2 rounded-lg p-2.5 text-sm" />
                </label>
                <label className="flex-1 min-w-[150px] text-xs text-gray-400">
                    歌手（可选）
                    <input value={artist} onChange={event => setArtist(event.target.value)}
                        placeholder="全部歌手" className="block w-full mt-2 rounded-lg p-2.5 text-sm" />
                </label>
                <button type="submit" disabled={!entry.title || duplicate}
                    className="px-4 py-2.5 text-sm font-bold bg-blue-600 rounded-lg disabled:opacity-50">
                    {duplicate ? '已禁播' : '加入禁播'}
                </button>
            </form>
            {songs.length > 0 && (
                <ul className="max-h-60 overflow-y-auto text-sm">
                    {songs.map((song, index) => (
                        <li key={JSON.stringify([song.title, song.artist])}
                            className="flex items-center gap-3 border-t border-white/10 py-2">
                            <span className="flex-1 break-all text-gray-200">{song.title}</span>
                            <span className="flex-1 break-all text-xs text-gray-400">{song.artist || '全部歌手'}</span>
                            <button type="button" className="shrink-0 text-xs text-blue-400 hover:underline px-2 py-1"
                                aria-label={`解除禁播 ${song.title} ${song.artist || '全部歌手'}`}
                                onClick={() => onChange(songs.filter((_, i) => i !== index))}>
                                解除禁播
                            </button>
                        </li>
                    ))}
                </ul>
            )}
        </section>
    );
}
