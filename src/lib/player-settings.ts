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
  tuning: number;
  hiddenTrackIds: string[];
};
export const DEFAULT_SETTINGS: PlayerSettings = { playlists: [], eqEnabled: false, eqGains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], tuning: 440, hiddenTrackIds: [] };

export function playlistQueue<T extends { id: string }>(tracks: T[], playlist?: Playlist): T[] {
  if (!playlist) return tracks;
  const byId = new Map(tracks.map((t) => [t.id, t]));
  return playlist.trackIds.flatMap((id) => { const track = byId.get(id); return track ? [track] : []; });
}

/** What the player does when a song finishes, or fails to play: play it again, go to the next song, or stop. */
export function playAfterSong(o: { repeat: "off" | "all" | "one"; shuffle: boolean; queueLength: number; index: number; failed?: boolean; failedInARow?: number }): "restart" | "next" | "stop" {
  if (o.failed) {
    // Skip a song that cannot be played, but stop once every song in the list has failed.
    if (o.queueLength <= 1 || (o.failedInARow ?? 0) >= o.queueLength) return "stop";
    return o.repeat === "off" && !o.shuffle && o.index === o.queueLength - 1 ? "stop" : "next";
  }
  if (o.repeat === "one") return "restart";
  if (o.repeat === "off" && o.index === o.queueLength - 1) return "stop";
  if (o.queueLength === 0) return "stop";
  return o.queueLength === 1 && o.index === 0 ? "restart" : "next";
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

export const STANDARD_TUNING = 440;
export const TUNINGS = [440, 432, 528, 111, 741, 963];
/** Tunings that shift the pitch but keep the song's original length; every other tuning plays like a record at a different speed. */
const KEEP_LENGTH_TUNINGS = [432];

export function normalizeTuning(hz: unknown): number {
  return typeof hz === "number" && TUNINGS.includes(hz) ? hz : STANDARD_TUNING;
}

/** How far the song shifts so the note A (440 Hz) lands on the chosen frequency or one of its octaves. */
export function tuningRatio(hz: number): number {
  let ratio = hz / STANDARD_TUNING;
  while (ratio > Math.SQRT2) ratio /= 2;
  while (ratio < Math.SQRT1_2) ratio *= 2;
  return ratio;
}

/** speed: how fast the song plays (1 = original length). pitch: extra pitch shift applied without changing length. */
export function tuningPlayback(hz: number): { speed: number; pitch: number } {
  const ratio = tuningRatio(normalizeTuning(hz));
  return KEEP_LENGTH_TUNINGS.includes(hz) ? { speed: 1, pitch: ratio } : { speed: ratio, pitch: 1 };
}

export function tuningNote(hz: number): string {
  const { speed, pitch } = tuningPlayback(hz);
  if (speed === 1 && pitch === 1) return "The song exactly as recorded.";
  if (speed === 1) return `Slightly ${pitch < 1 ? "lower and warmer" : "higher and brighter"}. The song keeps its original length.`;
  const percent = Math.max(1, Math.round(Math.abs(speed - 1) * 100));
  return speed > 1 ? `Higher pitch, and the song plays ${percent}% faster.` : `Lower pitch, and the song plays ${percent}% slower.`;
}

/** Folders that hold audio shared through chat apps or recorded on the phone, never the listener's music. */
const NON_MUSIC_FOLDERS = ["whatsapp", "telegram", "signal", "messenger", "viber", "recordings", "voice recorder", "call recordings",
  "org.telegram.messenger", "com.facebook.orca", "org.thoughtcrime.securesms", "com.whatsapp", "com.viber.voip"];

const NON_MUSIC_LABELS = ["interview", "interviews", "recording", "recordings", "voice memo", "voice note", "voicemail", "voice mail",
  "call recording", "recorded call", "phone recording", "meeting recording", "podcast", "audiobook", "audio book", "lecture", "recorder"];

/** Match whole words or phrases so a song such as "Signal" is not caught by the Signal folder rule. */
export function hasNonMusicLabel(value?: string): boolean {
  if (typeof value !== "string") return false;
  const normalized = ` ${value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()} `;
  return NON_MUSIC_LABELS.some((label) => normalized.includes(` ${label} `));
}

/** File names phones and chat apps give to voice notes and recordings (AUD-20240101-WA0001, PTT-…, REC_0012), and recorder-only file types. */
export function looksLikeRecordingFile(fileName?: string): boolean {
  if (typeof fileName !== "string") return false;
  const name = fileName.toLowerCase();
  return /^(aud|ptt|vn|rec|msg|voice|audio|record|recording)[-_ ]*[0-9]{4,}/.test(name) || /-wa[0-9]{3,}/.test(name) || /[.](amr|3gp|3ga|aud)$/.test(name);
}

export function isSharedOrRecordedAudio(path: string): boolean {
  const folders = path.toLowerCase().split("/").slice(0, -1);
  return folders.some((folder) => NON_MUSIC_FOLDERS.some((name) => folder === name || folder.startsWith(`${name} `))) || hasNonMusicLabel(path.split("/").pop()) || looksLikeRecordingFile(path.split("/").pop());
}

/** Songs saved by an earlier version: recordings added before the filter existed are left out when the library loads. */
export function savedMusic<T extends { name: string; title?: string; artist?: string }>(stored: T[]): T[] {
  return stored.filter((track) => !isSharedOrRecordedAudio(track.name) && !hasNonMusicLabel(track.title) && !hasNonMusicLabel(track.artist));
}

/** Songs found on the device that may enter the library: no chat-app or recorded audio, and nothing the listener hid. */
export function deviceMusic<T extends { id: string; path: string; title?: string; artist?: string; album?: string }>(found: T[], hiddenTrackIds: string[]): T[] {
  const hidden = new Set(hiddenTrackIds);
  return found.filter((track) => !hidden.has(track.id) && !isSharedOrRecordedAudio(track.path)
    && !hasNonMusicLabel(track.title) && !hasNonMusicLabel(track.artist) && !hasNonMusicLabel(track.album));
}

export function normalizeHiddenTrackIds(ids: unknown): string[] {
  return Array.isArray(ids) ? [...new Set(ids.filter((id): id is string => typeof id === "string"))] : [];
}
