export type Playlist = { id: string; name: string; trackIds: string[] };
export const EQ_BANDS = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
export const EQ_LABELS = ["31 Hz", "62 Hz", "125 Hz", "250 Hz", "500 Hz", "1 kHz", "2 kHz", "4 kHz", "8 kHz", "16 kHz"];
export const EQ_PRESETS: Record<string, number[]> = {
  Flat: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  "Bass Boost": [6, 6, 5, 3, 1, 0, 0, 0, 0, 0],
  Rock: [4, 4, 3, 2, -1, -2, 0, 2, 3, 4],
  Pop: [-1, -1, 0, 2, 3, 4, 3, 2, 0, -1],
  Vocal: [-2, -2, -1, 0, 2, 4, 4, 3, 0, -2],
};
const LEGACY_EQ_BANDS = [60, 230, 910, 3600, 14000];
export type PlayerSettings = {
  playlists: Playlist[];
  eqEnabled: boolean;
  eqGains: number[];
};
export const DEFAULT_SETTINGS: PlayerSettings = { playlists: [], eqEnabled: false, eqGains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] };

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
/** Returns one gain per current band; settings saved by the older 5-band equalizer are spread across the 10 bands. */
export function normalizeEqGains(gains: unknown): number[] {
  const flat = EQ_BANDS.map(() => 0);
  if (!Array.isArray(gains) || gains.some((gain) => typeof gain !== "number" || !Number.isFinite(gain))) return flat;
  const values = gains as number[];
  if (values.length === EQ_BANDS.length) return values.map((gain) => Math.max(-12, Math.min(12, Math.round(gain))));
  if (values.length !== LEGACY_EQ_BANDS.length) return flat;
  return EQ_BANDS.map((frequency) => {
    const x = Math.log(frequency);
    const upper = LEGACY_EQ_BANDS.findIndex((band) => band >= frequency);
    if (upper === 0) return values[0] ?? 0;
    if (upper < 0) return values[values.length - 1] ?? 0;
    const lo = Math.log(LEGACY_EQ_BANDS[upper - 1] ?? 1), hi = Math.log(LEGACY_EQ_BANDS[upper] ?? 1);
    const from = values[upper - 1] ?? 0, to = values[upper] ?? 0;
    return Math.round(from + ((to - from) * (x - lo)) / (hi - lo));
  });
}
