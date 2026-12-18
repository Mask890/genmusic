// The equalizer's own player for phones: the song runs through ten filters before it reaches the speaker.
import { createRef, useEffect, useSyncExternalStore, type ReactElement } from "react";
import type * as AudioModule from "react-native-audio-api";
import type { AudioTagHandle } from "react-native-audio-api";

import { EQ_BANDS, EQ_FLAT, eqHeadroom } from "./pebble";
import { Audio } from "./sound";

export const eqAvailable = Audio !== null;

export interface EqPlayback {
  uri: string | null;
  nonce: number;
  rate: number;
  playing: boolean;
  currentTime: number;
  duration: number;
}

let pb: EqPlayback = { uri: null, nonce: 0, rate: 1, playing: false, currentTime: 0, duration: 0 };
const listeners = new Set<() => void>();
function set(patch: Partial<EqPlayback>) {
  pb = { ...pb, ...patch };
  listeners.forEach((l) => l());
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
export const eqPlayback = () => pb;
export const useEqPlayback = () => useSyncExternalStore(subscribe, eqPlayback, eqPlayback);

interface Callbacks {
  ended: () => void;
  failed: (autoplay: boolean) => void;
  next: () => void;
  previous: () => void;
}
let callbacks: Callbacks = { ended: () => {}, failed: () => {}, next: () => {}, previous: () => {} };
export const eqCallbacks = (c: Callbacks) => {
  callbacks = c;
};

let gains: readonly number[] = EQ_FLAT;
let want = { autoplay: false, startAt: 0, title: "", artist: "" };
let graph: { ctx: AudioModule.AudioContext; input: AudioModule.GainNode; filters: AudioModule.BiquadFilterNode[] } | null = null;
let media: AudioModule.MediaElementAudioSourceNode | null = null;
const handle = createRef<AudioTagHandle>();

function applyGains() {
  if (!graph) return;
  graph.input.gain.value = eqHeadroom(gains);
  graph.filters.forEach((f, i) => {
    f.gain.value = gains[i] ?? 0;
  });
}

function getGraph() {
  if (!Audio) return null;
  if (graph) return graph;
  try {
    const ctx = new Audio.AudioContext();
    const input = ctx.createGain();
    const filters = EQ_BANDS.map((hz) => {
      const f = ctx.createBiquadFilter();
      f.type = "peaking";
      f.frequency.value = hz;
      f.Q.value = 1.41;
      return f;
    });
    let last: AudioModule.AudioNode = input;
    for (const f of filters) {
      last.connect(f);
      last = f;
    }
    last.connect(ctx.destination);
    graph = { ctx, input, filters };
    applyGains();
  } catch {
    return null;
  }
  try {
    Audio.AudioManager.setSystemOptions({ ios: { category: "playback", mode: "default", options: [] } });
    const lock = Audio.PlaybackNotificationManager;
    lock.addEventListener("playbackNotificationPlay", () => eqPlay());
    lock.addEventListener("playbackNotificationPause", () => eqPause());
    lock.addEventListener("playbackNotificationNextTrack", () => callbacks.next());
    lock.addEventListener("playbackNotificationPreviousTrack", () => callbacks.previous());
  } catch {
    // Lock-screen controls are optional.
  }
  return graph;
}

function showOnLockScreen() {
  if (!Audio) return;
  try {
    Audio.PlaybackNotificationManager.show({
      title: want.title,
      artist: want.artist,
      duration: pb.duration,
      elapsedTime: pb.currentTime,
      speed: pb.rate,
      state: pb.playing ? "playing" : "paused",
    }).catch(() => {});
  } catch {
    // Lock-screen details are optional.
  }
}

export function eqSetGains(next: readonly number[]) {
  gains = next;
  applyGains();
}

export function eqLoad(o: { uri: string; rate: number; autoplay: boolean; startAt: number; title: string; artist: string }) {
  want = { autoplay: o.autoplay, startAt: o.startAt, title: o.title, artist: o.artist };
  try {
    media?.disconnect();
  } catch {
    // The last song's connection is already gone.
  }
  media = null;
  if (!getGraph()) {
    callbacks.failed(o.autoplay);
    return;
  }
  set({ uri: o.uri, nonce: pb.nonce + 1, rate: o.rate, playing: false, currentTime: o.startAt, duration: 0 });
}

export function eqPlay() {
  const tag = handle.current;
  if (!tag) {
    want.autoplay = true;
    return;
  }
  tag.play();
  set({ playing: true });
  showOnLockScreen();
}

export function eqPause() {
  want.autoplay = false;
  handle.current?.pause();
  set({ playing: false });
  showOnLockScreen();
}

export function eqSeek(seconds: number) {
  handle.current?.seekToTime(seconds);
  set({ currentTime: seconds });
}

export function eqSetRate(rate: number) {
  set({ rate });
}

export function eqStop() {
  if (pb.uri === null) return;
  try {
    media?.disconnect();
  } catch {
    // Already gone.
  }
  media = null;
  set({ uri: null, playing: false, currentTime: 0, duration: 0 });
  try {
    Audio?.PlaybackNotificationManager.hide().catch(() => {});
  } catch {
    // Nothing was showing.
  }
}

function loaded() {
  // The song is ready: send it through the filters instead of straight to the speaker.
  setTimeout(() => {
    const tag = handle.current;
    if (!graph || !tag) return;
    try {
      media = graph.ctx.createMediaElementSource(tag);
      media.connect(graph.input);
    } catch {
      failed();
      return;
    }
    if (want.startAt > 0) tag.seekToTime(want.startAt);
    if (want.autoplay) eqPlay();
    else showOnLockScreen();
  }, 0);
}

function failed() {
  const autoplay = want.autoplay || pb.playing;
  set({ uri: null, playing: false });
  callbacks.failed(autoplay);
}

function ended() {
  set({ playing: false });
  callbacks.ended();
}

const moved = (seconds: number) => set({ currentTime: seconds });

function Probe() {
  const tag = Audio?.useAudioTagContext();
  const duration = tag?.duration ?? 0;
  useEffect(() => {
    if (duration > 0 && duration !== pb.duration) set({ duration });
  }, [duration]);
  return null;
}
const probe = <Probe />;

/** Mounted once at the top of the app; holds the song that is playing through the equalizer. */
export function EqHost(): ReactElement | null {
  const { uri, nonce, rate } = useEqPlayback();
  const g = uri ? getGraph() : null;
  if (!Audio || !g || !uri) return null;
  const Tag = Audio.Audio;
  return (
    <Tag key={nonce} ref={handle} context={g.ctx} source={uri} preload="auto" playbackRate={rate} preservesPitch={false} onLoad={loaded} onEnded={ended} onError={failed} onPositionChange={moved}>
      {probe}
    </Tag>
  );
}
