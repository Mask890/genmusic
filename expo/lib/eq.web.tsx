// The equalizer's player in the browser: an audio element run through ten filters.
import { useSyncExternalStore, type ReactElement } from "react";

import { EQ_BANDS, EQ_FLAT, eqHeadroom } from "./pebble";

export const eqAvailable = typeof window !== "undefined" && typeof window.AudioContext === "function";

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
let wantPlay = false;
let graph: { el: HTMLAudioElement; ctx: AudioContext; input: GainNode; filters: BiquadFilterNode[] } | null = null;

function applyGains() {
  if (!graph) return;
  graph.input.gain.value = eqHeadroom(gains);
  graph.filters.forEach((f, i) => {
    f.gain.value = gains[i] ?? 0;
  });
}

function getGraph() {
  if (graph) return graph;
  if (!eqAvailable) return null;
  const el = new window.Audio();
  el.preservesPitch = false;
  const ctx = new AudioContext();
  const input = ctx.createGain();
  const filters = EQ_BANDS.map((hz) => {
    const f = ctx.createBiquadFilter();
    f.type = "peaking";
    f.frequency.value = hz;
    f.Q.value = 1.41;
    return f;
  });
  let last: AudioNode = input;
  for (const f of filters) {
    last.connect(f);
    last = f;
  }
  last.connect(ctx.destination);
  ctx.createMediaElementSource(el).connect(input);
  el.addEventListener("timeupdate", () => set({ currentTime: el.currentTime }));
  el.addEventListener("durationchange", () => set({ duration: Number.isFinite(el.duration) ? el.duration : 0 }));
  el.addEventListener("play", () => set({ playing: true }));
  el.addEventListener("pause", () => set({ playing: false }));
  el.addEventListener("ended", () => {
    set({ playing: false });
    callbacks.ended();
  });
  el.addEventListener("error", () => {
    if (pb.uri === null) return;
    const autoplay = wantPlay;
    set({ uri: null, playing: false });
    callbacks.failed(autoplay);
  });
  graph = { el, ctx, input, filters };
  applyGains();
  return graph;
}

export function eqSetGains(next: readonly number[]) {
  gains = next;
  applyGains();
}

export function eqLoad(o: { uri: string; rate: number; autoplay: boolean; startAt: number; title: string; artist: string }) {
  const g = getGraph();
  if (!g) {
    callbacks.failed(o.autoplay);
    return;
  }
  wantPlay = o.autoplay;
  set({ uri: o.uri, nonce: pb.nonce + 1, rate: o.rate, playing: false, currentTime: o.startAt, duration: 0 });
  g.el.src = o.uri;
  g.el.defaultPlaybackRate = o.rate;
  g.el.playbackRate = o.rate;
  if (o.startAt > 0) g.el.currentTime = o.startAt;
  if (o.autoplay) eqPlay();
}

export function eqPlay() {
  if (!graph) return;
  wantPlay = true;
  void graph.ctx.resume();
  graph.el.play().catch(() => {});
}

export function eqPause() {
  wantPlay = false;
  graph?.el.pause();
}

export function eqSeek(seconds: number) {
  if (!graph) return;
  graph.el.currentTime = seconds;
  set({ currentTime: seconds });
}

export function eqSetRate(rate: number) {
  set({ rate });
  if (!graph) return;
  graph.el.defaultPlaybackRate = rate;
  graph.el.playbackRate = rate;
}

export function eqStop() {
  if (pb.uri === null) return;
  set({ uri: null, playing: false, currentTime: 0, duration: 0 });
  graph?.el.pause();
  graph?.el.removeAttribute("src");
}

/** Phones mount their player here; the browser's audio element needs no place on screen. */
export function EqHost(): ReactElement | null {
  return null;
}
