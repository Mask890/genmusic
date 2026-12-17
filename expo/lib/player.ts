import AsyncStorage from "@react-native-async-storage/async-storage";
import { createAudioPlayer, setAudioModeAsync } from "expo-audio";
import * as DocumentPicker from "expo-document-picker";
import { File, Paths } from "expo-file-system";
import { useSyncExternalStore } from "react";
import { Platform } from "react-native";

import { isRecording, nameFromFile, playAfterSong, queueFor, tuningRatio, type Playlist, type Repeat, type Track } from "./pebble";

const KEY = "pebble.library.v1";
// Phones copy each song into the app's own folder so it stays; the browser preview cannot, so songs last one visit there.
const keepsFiles = Platform.OS !== "web";

export interface PebbleState {
  ready: boolean;
  tracks: Track[];
  playlists: Playlist[];
  playlistId: string | null;
  picking: boolean;
  currentId: string | null;
  repeat: Repeat;
  shuffle: boolean;
  tuning: number;
}

let state: PebbleState = {
  ready: false,
  tracks: [],
  playlists: [],
  playlistId: null,
  picking: false,
  currentId: null,
  repeat: "off",
  shuffle: false,
  tuning: 440,
};

const listeners = new Set<() => void>();
export const player = createAudioPlayer(null, { updateInterval: 250 });

function set(patch: Partial<PebbleState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
  if (!state.ready) return;
  const { tracks, playlists, playlistId, currentId, repeat, shuffle, tuning } = state;
  const saved = { tracks: keepsFiles ? tracks : [], playlists: keepsFiles ? playlists : [], playlistId, currentId, repeat, shuffle, tuning };
  AsyncStorage.setItem(KEY, JSON.stringify(saved)).catch(() => {});
}

export function usePebble(): PebbleState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
    () => state,
  );
}

function uriOf(track: Track): string {
  return track.file ? new File(Paths.document, track.file).uri : (track.uri ?? "");
}

const newId = () => `${Date.now().toString(36)}${Math.floor(Math.random() * 1e9).toString(36)}`;

export function currentQueue(s: PebbleState = state): Track[] {
  return queueFor(s.tracks, s.playlists.find((p) => p.id === s.playlistId));
}

function applyTuning() {
  try {
    player.shouldCorrectPitch = false;
    player.setPlaybackRate(tuningRatio(state.tuning));
  } catch {
    // The song still plays at its recorded speed.
  }
}

let handledEnd = false;

function load(track: Track, autoplay: boolean) {
  handledEnd = false;
  set({ currentId: track.id });
  player.replace({ uri: uriOf(track) });
  applyTuning();
  try {
    player.setActiveForLockScreen(true, { title: track.title, artist: track.artist });
  } catch {
    // Lock-screen details are optional.
  }
  if (autoplay) player.play();
}

export function playTrack(id: string) {
  const track = state.tracks.find((t) => t.id === id);
  if (track) load(track, true);
}

export function togglePlay() {
  if (player.playing) {
    player.pause();
    return;
  }
  const queue = currentQueue();
  const current = state.tracks.find((t) => t.id === state.currentId);
  if (!current) {
    const first = queue[0];
    if (first) load(first, true);
    return;
  }
  if (!player.isLoaded) load(current, true);
  else player.play();
}

function step(auto: boolean) {
  const queue = currentQueue();
  const index = queue.findIndex((t) => t.id === state.currentId);
  const next = playAfterSong({ length: queue.length, index, repeat: state.repeat, shuffle: state.shuffle, auto });
  const track = next === null ? undefined : queue[next];
  if (!track) {
    player.pause();
    void player.seekTo(0);
    return;
  }
  if (track.id === state.currentId && player.isLoaded) {
    handledEnd = false;
    void player.seekTo(0).then(() => player.play());
  } else load(track, true);
}

export const next = () => step(false);

export function previous() {
  if (player.currentTime > 3) {
    void player.seekTo(0);
    return;
  }
  const queue = currentQueue();
  const index = queue.findIndex((t) => t.id === state.currentId);
  const track = queue[index > 0 ? index - 1 : queue.length - 1];
  if (track) load(track, true);
}

export const cycleRepeat = () => set({ repeat: state.repeat === "off" ? "all" : state.repeat === "all" ? "one" : "off" });
export const toggleShuffle = () => set({ shuffle: !state.shuffle });

export function setTuning(hz: number) {
  set({ tuning: hz });
  applyTuning();
}

export const showPlaylist = (id: string | null) => set({ playlistId: id, picking: false });
export const setPicking = (picking: boolean) => set({ picking });

export function createPlaylist(name: string) {
  const playlist: Playlist = { id: newId(), name, trackIds: [] };
  set({ playlists: [...state.playlists, playlist], playlistId: playlist.id, picking: state.tracks.length > 0 });
}

/** Removes the playlist and returns a way to put it back. */
export function deletePlaylist(id: string): () => void {
  const before = state.playlists;
  set({ playlists: before.filter((p) => p.id !== id), playlistId: null, picking: false });
  return () => set({ playlists: before, playlistId: id });
}

export function toggleInPlaylist(playlistId: string, trackId: string) {
  set({
    playlists: state.playlists.map((p) =>
      p.id !== playlistId
        ? p
        : { ...p, trackIds: p.trackIds.includes(trackId) ? p.trackIds.filter((t) => t !== trackId) : [...p.trackIds, trackId] },
    ),
  });
}

/** Takes the song out of Pebble and returns a way to put it back; its copy is deleted only once Undo has passed. */
export function removeTrack(id: string): () => void {
  const before = { tracks: state.tracks, playlists: state.playlists };
  const track = state.tracks.find((t) => t.id === id);
  if (state.currentId === id) {
    player.pause();
    set({ currentId: null });
  }
  set({
    tracks: state.tracks.filter((t) => t.id !== id),
    playlists: state.playlists.map((p) => ({ ...p, trackIds: p.trackIds.filter((t) => t !== id) })),
  });
  let restored = false;
  setTimeout(() => {
    if (restored || !track?.file) return;
    try {
      new File(Paths.document, track.file).delete();
    } catch {
      // Nothing to clean up.
    }
  }, 8000);
  return () => {
    restored = true;
    set(before);
  };
}

/** Opens the phone's file picker and adds the chosen songs. Returns how many were added and how many recordings were left out, or null when it could not open. */
export async function addSongs(): Promise<{ added: number; skipped: number } | null> {
  let picked: DocumentPicker.DocumentPickerResult;
  try {
    picked = await DocumentPicker.getDocumentAsync({ type: "audio/*", multiple: true, copyToCacheDirectory: true });
  } catch {
    return null;
  }
  if (picked.canceled) return { added: 0, skipped: 0 };
  let skipped = 0;
  const added: Track[] = [];
  for (const asset of picked.assets) {
    if (isRecording(asset.name)) {
      skipped += 1;
      continue;
    }
    const id = newId();
    const names = nameFromFile(asset.name);
    if (!keepsFiles) {
      added.push({ id, ...names, uri: asset.uri });
      continue;
    }
    const extension = /\.[a-z0-9]{2,5}$/i.exec(asset.name)?.[0] ?? ".mp3";
    try {
      const copy = new File(Paths.document, `${id}${extension}`);
      new File(asset.uri).copy(copy);
      added.push({ id, ...names, file: copy.name });
    } catch {
      // A file that cannot be copied is skipped; the count tells the listener.
    }
  }
  if (added.length) set({ tracks: [...state.tracks, ...added] });
  return { added: added.length, skipped };
}

player.addListener("playbackStatusUpdate", (status) => {
  if (!status.didJustFinish) return;
  if (handledEnd) return;
  handledEnd = true;
  step(true);
});

async function start() {
  setAudioModeAsync({ playsInSilentMode: true, shouldPlayInBackground: true, interruptionMode: "doNotMix" }).catch(() => {});
  let saved: Partial<PebbleState> = {};
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (raw) saved = JSON.parse(raw) as Partial<PebbleState>;
  } catch {
    // Start with an empty library.
  }
  const tracks = Array.isArray(saved.tracks) ? saved.tracks : [];
  const playlists = Array.isArray(saved.playlists) ? saved.playlists : [];
  set({
    ready: true,
    tracks,
    playlists,
    playlistId: playlists.some((p) => p.id === saved.playlistId) ? (saved.playlistId ?? null) : null,
    repeat: saved.repeat === "all" || saved.repeat === "one" ? saved.repeat : "off",
    shuffle: saved.shuffle === true,
    tuning: typeof saved.tuning === "number" ? saved.tuning : 440,
  });
  // The last song waits where the listener left it, ready on the first press of Play.
  const last = tracks.find((t) => t.id === saved.currentId);
  if (last) load(last, false);
}

void start();
