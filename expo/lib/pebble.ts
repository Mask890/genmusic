// Pebble's player rules, ported from the website's shared player so the phone apps behave the same.
export type Repeat = "off" | "all" | "one";

export interface Track {
  id: string;
  title: string;
  artist: string;
  /** File name inside the app's own documents folder (phones). */
  file?: string;
  /** Direct address, used where the app cannot copy the file. */
  uri?: string;
}

export interface Playlist {
  id: string;
  name: string;
  trackIds: string[];
}

/** Standard tuning first; 432 Hz is left out because the phone player cannot keep a song's length while lowering it. */
export const TUNINGS = [440, 528, 111, 741, 963] as const;

/** How much faster or slower a song plays so that A lands on a multiple of `hz`, folded into one octave. */
export function tuningRatio(hz: number): number {
  let ratio = hz / 440;
  if (!Number.isFinite(ratio) || ratio <= 0) return 1;
  while (ratio >= 1.5) ratio /= 2;
  while (ratio < 0.75) ratio *= 2;
  return ratio;
}

export function tuningNote(hz: number): string {
  const speed = tuningRatio(hz);
  if (hz === 440 || speed === 1) return "The song exactly as recorded.";
  const percent = Math.max(1, Math.round(Math.abs(speed - 1) * 100));
  return speed > 1
    ? `Higher pitch, and the song plays ${percent}% faster.`
    : `Lower pitch, and the song plays ${percent}% slower.`;
}

/**
 * Which song plays next, or null to stop.
 * `auto` is true when a song finished by itself and false when the listener pressed Next.
 */
export function playAfterSong(o: {
  length: number;
  index: number;
  repeat: Repeat;
  shuffle: boolean;
  auto: boolean;
  random?: number;
}): number | null {
  if (o.length <= 0) return null;
  if (o.auto && o.repeat === "one") return Math.max(0, o.index);
  if (o.shuffle && o.length > 1) {
    const pick = Math.min(o.length - 2, Math.floor((o.random ?? Math.random()) * (o.length - 1)));
    return pick >= o.index ? pick + 1 : pick;
  }
  if (o.index + 1 < o.length) return o.index + 1;
  if (!o.auto || o.repeat === "all") return 0;
  return null;
}

/** "Artist - Title.mp3" becomes its two parts; anything else is the title alone. */
export function nameFromFile(fileName: string): { title: string; artist: string } {
  const base = fileName.replace(/\.[a-z0-9]{2,5}$/i, "").replace(/_/g, " ").trim();
  const parts = base.split(" - ");
  const first = parts[0]?.trim();
  if (parts.length >= 2 && first) return { artist: first, title: parts.slice(1).join(" - ").trim() || base };
  return { title: base || "Untitled", artist: "Unknown artist" };
}

export function queueFor(tracks: readonly Track[], playlist: Playlist | undefined): Track[] {
  if (!playlist) return [...tracks];
  const byId = new Map(tracks.map((t) => [t.id, t]));
  return playlist.trackIds.flatMap((id) => {
    const t = byId.get(id);
    return t ? [t] : [];
  });
}

export function clock(seconds: number): string {
  const s = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

const NON_MUSIC_LABELS = ["interview", "interviews", "recording", "recordings", "voice memo", "voice note", "voicemail", "voice mail",
  "call recording", "recorded call", "phone recording", "meeting recording", "podcast", "audiobook", "audio book", "lecture", "recorder"];

/** True for voice notes and recordings (AUD-20240101-WA0001, PTT-…, REC_0012, "Interview Recording"), which are not songs. Same rule as the downloads. */
export function isRecording(fileName: string): boolean {
  const name = fileName.toLowerCase();
  if (/^(aud|ptt|vn|rec|msg|voice|audio|record|recording)[-_ ]*[0-9]{4,}/.test(name) || /-wa[0-9]{3,}/.test(name) || /[.](amr|3gp|3ga|aud)$/.test(name)) return true;
  const words = ` ${name.replace(/[.][a-z0-9]{2,5}$/, "").replace(/[^a-z0-9]+/g, " ").trim()} `;
  return NON_MUSIC_LABELS.some((label) => words.includes(` ${label} `));
}

/** The ten equalizer bands and presets, the same as the website and the downloads. */
export const EQ_BANDS = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000] as const;
export const EQ_FLAT: readonly number[] = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
export const EQ_PRESETS: { name: string; note: string; gains: readonly number[] }[] = [
  { name: "Flat", note: "The song exactly as recorded.", gains: EQ_FLAT },
  { name: "Bass boost", note: "Deeper kick and bass.", gains: [6, 6, 5, 3, 1, 0, 0, 0, 0, 0] },
  { name: "Rock", note: "Strong lows and bright highs.", gains: [4, 4, 3, 2, -1, -2, 0, 2, 3, 4] },
  { name: "Pop", note: "Fuller middle, for vocals and hooks.", gains: [-1, -1, 0, 2, 3, 4, 3, 2, 0, -1] },
  { name: "Vocal", note: "Brings the voice forward.", gains: [-2, -2, -1, 0, 2, 4, 4, 3, 0, -2] },
];

/** The gains to apply: flat when the equalizer is off or the preset is unknown. */
export function eqGains(on: boolean, preset: string): readonly number[] {
  return on ? (EQ_PRESETS.find((p) => p.name === preset)?.gains ?? EQ_FLAT) : EQ_FLAT;
}

/** How much to turn the song down before boosting, so the loudest boosted band never distorts. */
export function eqHeadroom(gains: readonly number[]): number {
  const boost = Math.max(0, ...gains);
  return Math.pow(10, -boost / 20);
}
