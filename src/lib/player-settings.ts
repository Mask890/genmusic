export type Playlist = { id: string; name: string; trackIds: string[] };
export const EQ_BANDS = [60, 230, 910, 3600, 14000];
export const EQ_LABELS = ["60 Hz", "230 Hz", "910 Hz", "3.6 kHz", "14 kHz"];
export const EQ_PRESETS: Record<string, number[]> = {
  Flat: [0, 0, 0, 0, 0],
  "Bass Boost": [6, 4, 0, 0, 0],
  Rock: [4, 2, -2, 2, 4],
  Pop: [-1, 2, 4, 2, -1],
  Vocal: [-2, 0, 4, 3, -2],
};
export type PlayerSettings = {
  playlists: Playlist[];
  eqEnabled: boolean;
  eqGains: number[];
};
export const DEFAULT_SETTINGS: PlayerSettings = { playlists: [], eqEnabled: false, eqGains: [0, 0, 0, 0, 0] };

export function playlistQueue<T extends { id: string }>(tracks: T[], playlist?: Playlist): T[] {
  if (!playlist) return tracks;
  const byId = new Map(tracks.map((t) => [t.id, t]));
  return playlist.trackIds.flatMap((id) => { const track = byId.get(id); return track ? [track] : []; });
}

export function setPlaylistTrack(playlist: Playlist, id: string, included: boolean): Playlist {
  return { ...playlist, trackIds: included ? [...new Set([...playlist.trackIds, id])] : playlist.trackIds.filter((t) => t !== id) };
}

export function movePlaylistTrack(playlist: Playlist, id: string, direction: -1 | 1): Playlist {
  const trackIds = [...playlist.trackIds];
  const index = trackIds.indexOf(id);
  const target = index + direction;
  if (index < 0 || target < 0 || target >= trackIds.length) return playlist;
  [trackIds[index], trackIds[target]] = [trackIds[target], trackIds[index]];
  return { ...playlist, trackIds };
}

export function eqHeadroom(enabled: boolean, gains: number[]): number {
  return enabled ? 10 ** (-Math.max(0, ...gains) / 20) : 1;
}