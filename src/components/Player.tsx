import { useEffect, useMemo, useRef, useState } from "react";
import { Capacitor, registerPlugin } from "@capacitor/core";
import {
  deleteTrack as dbDelete,
  getAllTracks,
  putTrack,
  requestPersistentStorage,
  getPlayerSettings,
  putPlayerSettings,
} from "@/lib/track-store";
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Shuffle,
  Repeat,
  Repeat1,
  Plus,
  Music2,
  ListMusic,
  SlidersHorizontal,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { PlayerLibrary } from "@/components/PlayerLibrary";
import { PlayerEqualizer } from "@/components/PlayerEqualizer";
import { DEFAULT_SETTINGS, EQ_BANDS, deviceMusic, savedMusic, isSharedOrRecordedAudio, eqHeadroom, playAfterSong, playlistQueue, tuningPlayback, type PlayerSettings } from "@/lib/player-settings";
import { createPitchNode, loadPitchShifter } from "@/lib/pitch-shift";

type RepeatMode = "off" | "all" | "one";
type VizMode =
  | "tiedye"
  | "tunnel"
  | "bloom"
  | "plasma"
  | "bars"
  | "wave"
  | "particles";
const VIZ_MODES: VizMode[] = [
  "plasma",
  "tiedye",
  "tunnel",
  "bloom",
  "bars",
  "wave",
  "particles",
];
const VIZ_LABELS: Record<VizMode, string> = {
  tiedye: "Tie-Dye",
  tunnel: "Tunnel",
  bloom: "Bloom",
  plasma: "Plasma",
  bars: "Bars",
  wave: "Wave",
  particles: "Particles",
};

type Track = {
  id: string;
  url: string;
  title: string;
  artist: string;
};

function fmt(t: number) {
  if (!isFinite(t) || t < 0) t = 0;
  const m = Math.floor(t / 60);
  const s = Math.floor(t % 60);
  return `${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
}

function parseName(file: File): { title: string; artist: string } {
  const raw = file.name.replace(/\.[^.]+$/, "");
  const parts = raw.split(" - ");
  if (parts.length >= 2) {
    return { artist: parts[0].trim(), title: parts.slice(1).join(" - ").trim() };
  }
  return { title: raw, artist: "Unknown artist" };
}

export function Player() {
  const [tracks, setTracks] = useState<Track[]>([]);
  const [current, setCurrent] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [duration, setDuration] = useState(0);
  const [shuffle, setShuffle] = useState(false);
  const [repeat, setRepeat] = useState<RepeatMode>("off");
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [levels, setLevels] = useState<number[]>(() => Array(24).fill(0));
  const [settings, setSettings] = useState<PlayerSettings>(DEFAULT_SETTINGS);
  const [settingsReady, setSettingsReady] = useState(false);
  const [settingsError, setSettingsError] = useState("");
  const [selectedPlaylist, setSelectedPlaylist] = useState("all");
  const [eqOpen, setEqOpen] = useState(false);
  const filtersRef = useRef<BiquadFilterNode[]>([]);
  const headroomRef = useRef<GainNode | null>(null);
  const [vizMode, setVizMode] = useState<VizMode>("plasma");

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const finishedRef = useRef(false);
  const failedInARowRef = useRef(0);
  const stuckRef = useRef({ time: -1, checks: 0 });
  const songFinishedRef = useRef<(failed?: boolean) => void>(() => {});
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const sourceRef = useRef<MediaElementAudioSourceNode | null>(null);
  const rafRef = useRef<number | null>(null);
  const [deviceFound, setDeviceFound] = useState<{ id: string; title: string; artist: string; album?: string; path: string }[]>([]);
  const pitchRef = useRef<{ node: AudioWorkletNode; ratio: number } | null>(null);
  const pitchStateRef = useRef<"pending" | "ready" | "failed">("pending");
  const tuningRef = useRef(settings.tuning);
  tuningRef.current = settings.tuning;

  const track = tracks[current];
  const playlist = settings.playlists.find((p) => p.id === selectedPlaylist);
  const queue = playlistQueue(tracks, playlist);
  const updateSettings = (next: PlayerSettings) => { setSettings(next); };

  useEffect(() => {
    let cancelled = false;
    getPlayerSettings().then((saved) => { if (!cancelled && saved) setSettings(saved); })
      .catch(() => { if (!cancelled) setSettingsError("Saved playlists and equalizer settings could not be loaded."); })
      .finally(() => { if (!cancelled) setSettingsReady(true); });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!settingsReady) return;
    putPlayerSettings(settings).then(() => setSettingsError(""))
      .catch(() => setSettingsError("Changes could not be saved on this device."));
  }, [settings, settingsReady]);

  useEffect(() => {
    const ctx = audioCtxRef.current;
    if (!ctx) return;
    filtersRef.current.forEach((filter, i) => filter.gain.setTargetAtTime(settings.eqEnabled ? settings.eqGains[i] : 0, ctx.currentTime, 0.03));
    headroomRef.current?.gain.setTargetAtTime(eqHeadroom(settings.eqEnabled, settings.eqGains), ctx.currentTime, 0.03);
  }, [settings.eqEnabled, settings.eqGains]);

  // Tuning: 432 Hz shifts pitch only (same length); other tunings change playback speed like a record.
  const applyTuning = (hz: number) => {
    const { speed, pitch } = tuningPlayback(hz);
    const usePitchNode = pitch !== 1 && pitchStateRef.current === "ready";
    const rate = pitch !== 1 && pitchStateRef.current === "failed" ? pitch : speed;
    const audio = audioRef.current as (HTMLAudioElement & { webkitPreservesPitch?: boolean; mozPreservesPitch?: boolean }) | null;
    if (audio) {
      audio.preservesPitch = false; audio.webkitPreservesPitch = false; audio.mozPreservesPitch = false;
      audio.defaultPlaybackRate = rate; audio.playbackRate = rate;
    }
    const ctx = audioCtxRef.current, src = sourceRef.current, headroom = headroomRef.current;
    if (!ctx || !src || !headroom) return;
    const active = pitchRef.current;
    if (active && (!usePitchNode || active.ratio !== pitch)) {
      src.disconnect(); active.node.disconnect(); pitchRef.current = null; src.connect(headroom);
    }
    if (usePitchNode && !pitchRef.current) {
      const node = createPitchNode(ctx, pitch);
      src.disconnect(); src.connect(node); node.connect(headroom);
      pitchRef.current = { node, ratio: pitch };
    }
  };

  useEffect(() => { applyTuning(settings.tuning); }, [settings.tuning, track?.id]);

  // Songs the Android app found on the phone join the library unless they are chat/recorded audio or hidden by the listener.
  useEffect(() => {
    if (!settingsReady || !deviceFound.length) return;
    const allowed = deviceMusic(deviceFound, settings.hiddenTrackIds);
    setTracks((prev) => {
      const ids = new Set(prev.map((t) => t.id));
      const added = allowed.filter((f) => !ids.has(f.id));
      return added.length ? [...prev, ...added.map((f) => ({ id: f.id, url: Capacitor.convertFileSrc(f.path), title: f.title, artist: f.artist }))] : prev;
    });
  }, [deviceFound, settingsReady, settings.hiddenTrackIds]);

  // Load persisted tracks from IndexedDB on mount
  useEffect(() => {
    let cancelled = false;
    // Ask browser to keep this origin's storage durable (no eviction).
    requestPersistentStorage().catch(() => {});
    getAllTracks()
      .then((saved) => {
        const stored = savedMusic(saved);
        if (cancelled || !stored.length) return;
        const restored: Track[] = stored.map((s) => ({
          id: s.id,
          url: URL.createObjectURL(s.blob),
          title: s.title,
          artist: s.artist,
        }));
        setTracks(restored);
        const savedIdx = Number(localStorage.getItem("pebble:current") ?? "0");
        setCurrent(Number.isFinite(savedIdx) && savedIdx < restored.length ? savedIdx : 0);
      })
      .catch((err) => console.warn("Failed to load library", err))
      .finally(() => {
        // In the Android app, automatically pick up music saved on the phone.
        if (cancelled || !Capacitor.isNativePlatform()) return;
        const MusicScan = registerPlugin<{ scan(): Promise<{ tracks: { id: string; title: string; artist: string; album?: string; path: string }[] }> }>("MusicScan");
        MusicScan.scan()
          .then(({ tracks: found }) => {
            if (!cancelled) setDeviceFound(found);
          })
          .catch((err) => console.warn("Music scan unavailable", err));
      });
    const savedShuffle = localStorage.getItem("pebble:shuffle");
    const savedRepeat = localStorage.getItem("pebble:repeat") as RepeatMode | null;
    if (savedShuffle === "1") setShuffle(true);
    if (savedRepeat === "all" || savedRepeat === "one") setRepeat(savedRepeat);
    const savedViz = localStorage.getItem("pebble:viz") as VizMode | null;
    if (savedViz && VIZ_MODES.includes(savedViz)) setVizMode(savedViz);
    return () => {
      cancelled = true;
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Revoke object URLs when tracks are removed/replaced
  useEffect(() => {
    const urls = tracks.map((t) => t.url);
    return () => {
      // only runs on full unmount thanks to empty-deps above; per-track cleanup happens in removeTrack
      void urls;
    };
  }, [tracks]);

  // Persist playback preferences
  useEffect(() => {
    localStorage.setItem("pebble:current", String(current));
  }, [current]);
  useEffect(() => {
    localStorage.setItem("pebble:shuffle", shuffle ? "1" : "0");
  }, [shuffle]);
  useEffect(() => {
    localStorage.setItem("pebble:repeat", repeat);
  }, [repeat]);
  useEffect(() => {
    localStorage.setItem("pebble:viz", vizMode);
  }, [vizMode]);



  // Setup analyser once we have an audio element and user interacts (play)
  const ensureAnalyser = () => {
    if (!audioRef.current) return;
    if (!audioCtxRef.current) {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new Ctx();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      analyser.smoothingTimeConstant = 0.82;
      const src = ctx.createMediaElementSource(audioRef.current);
      const headroom = ctx.createGain();
      headroom.gain.value = eqHeadroom(settings.eqEnabled, settings.eqGains);
      headroomRef.current = headroom;
      src.connect(headroom);
      let previous: AudioNode = headroom;
      filtersRef.current = EQ_BANDS.map((frequency, i) => {
        const filter = ctx.createBiquadFilter();
        filter.type = i === 0 ? "lowshelf" : i === EQ_BANDS.length - 1 ? "highshelf" : "peaking";
        filter.frequency.value = frequency;
        filter.Q.value = 1.41;
        filter.gain.value = settings.eqEnabled ? settings.eqGains[i] : 0;
        previous.connect(filter);
        previous = filter;
        return filter;
      });
      previous.connect(analyser);
      analyser.connect(ctx.destination);
      audioCtxRef.current = ctx;
      analyserRef.current = analyser;
      sourceRef.current = src;
      loadPitchShifter(ctx).then(() => { pitchStateRef.current = "ready"; }, () => { pitchStateRef.current = "failed"; })
        .then(() => applyTuning(tuningRef.current));
    }
    audioCtxRef.current?.resume();
  };

  const tick = () => {
    const analyser = analyserRef.current;
    if (analyser) {
      const data = new Uint8Array(analyser.frequencyBinCount);
      analyser.getByteFrequencyData(data);
      const buckets = 24;
      const out: number[] = [];
      const step = Math.floor(data.length / buckets);
      for (let i = 0; i < buckets; i++) {
        let sum = 0;
        for (let j = 0; j < step; j++) sum += data[i * step + j];
        out.push(sum / step / 255);
      }
      setLevels(out);
    }
    rafRef.current = requestAnimationFrame(tick);
  };

  useEffect(() => {
    if (playing) {
      rafRef.current = requestAnimationFrame(tick);
    } else if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing]);

  const [importNote, setImportNote] = useState("");
  const handleFiles = async (fl: FileList | null) => {
    if (!fl) return;
    const audio = Array.from(fl).filter((f) => f.type.startsWith("audio"));
    // Voice notes and recordings (AUD-…, PTT-…, recorder files) are not songs, so they stay out on every version.
    const files = audio.filter((f) => !isSharedOrRecordedAudio(f.webkitRelativePath || f.name));
    const skipped = audio.length - files.length;
    if (skipped) {
      setImportNote(`${skipped} ${skipped === 1 ? "file was" : "files were"} left out because ${skipped === 1 ? "it looks" : "they look"} like a recording, not a song.`);
      window.setTimeout(() => setImportNote(""), 6000);
    }
    if (!files.length) return;
    // Ensure durable storage before writing — fixes eviction in some previews.
    await requestPersistentStorage().catch(() => {});
    const newTracks: Track[] = [];
    for (const f of files) {
      const { title, artist } = parseName(f);
      const id = `${f.name}-${f.size}-${f.lastModified}-${Math.random().toString(36).slice(2, 7)}`;
      try {
        // Await write so a fast reload right after upload can't lose the file.
        await putTrack({
          id,
          name: f.name,
          type: f.type,
          title,
          artist,
          addedAt: Date.now(),
          blob: f,
        });
        newTracks.push({ id, url: URL.createObjectURL(f), title, artist });
      } catch (err) {
        console.warn("Failed to persist track", f.name, err);
      }
    }
    if (!newTracks.length) return;
    setTracks((prev) => {
      if (prev.length === 0) setCurrent(0);
      return [...prev, ...newTracks];
    });
  };

  const togglePlay = async () => {
    if (!track || !audioRef.current) return;
    ensureAnalyser();
    if (audioRef.current.paused) {
      await audioRef.current.play();
      setPlaying(true);
    } else {
      audioRef.current.pause();
      setPlaying(false);
    }
  };

  const nextTrack = () => {
    if (!queue.length) return;
    const index = queue.findIndex((t) => t.id === track?.id);
    let next = (index + 1) % queue.length;
    if (shuffle && queue.length > 1) {
      const choices = queue.map((_, i) => i).filter((i) => i !== index);
      next = choices[Math.floor(Math.random() * choices.length)];
    }
    setCurrent(tracks.findIndex((t) => t.id === queue[next].id));
  };
  const prevTrack = () => {
    if (!queue.length) return;
    if (audioRef.current && audioRef.current.currentTime > 3) {
      audioRef.current.currentTime = 0;
      return;
    }
    const index = queue.findIndex((t) => t.id === track?.id);
    const previous = queue[(index - 1 + queue.length) % queue.length];
    setCurrent(tracks.findIndex((t) => t.id === previous.id));
  };

  // What happens when a song finishes (or cannot be played): repeat it, move on, or stop at the end of the list.
  const songFinished = (failed = false) => {
    const audio = audioRef.current;
    if (!audio || !track || finishedRef.current) return;
    finishedRef.current = true;
    const restart = () => {
      finishedRef.current = false;
      audio.currentTime = 0;
      audio.play().catch((e) => { if (e?.name === "NotAllowedError") setPlaying(false); });
    };
    const next = playAfterSong({ repeat, shuffle, queueLength: queue.length, index: queue.findIndex((t) => t.id === track.id), failed, failedInARow: failedInARowRef.current });
    if (next === "restart") restart();
    else if (next === "next") nextTrack();
    else setPlaying(false);
  };
  songFinishedRef.current = songFinished;

  // Some phones never announce that a song ended; notice when playback sits still at the very end and move on.
  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => {
      const audio = audioRef.current;
      if (!audio || finishedRef.current) return;
      if (audio.ended) return songFinishedRef.current();
      const stuck = stuckRef.current;
      if (audio.paused || audio.currentTime !== stuck.time) { stuckRef.current = { time: audio.currentTime, checks: 0 }; return; }
      stuck.checks += 1;
      if (stuck.checks >= 2 && Number.isFinite(audio.duration) && audio.duration - audio.currentTime < 2) songFinishedRef.current();
    }, 1000);
    return () => clearInterval(timer);
  }, [playing]);

  // when track changes, autoplay if we were playing
  useEffect(() => {
    if (!audioRef.current || !track) return;
    finishedRef.current = false;
    stuckRef.current = { time: -1, checks: 0 };
    audioRef.current.src = track.url;
    audioRef.current.load();
    if (playing) {
      ensureAnalyser();
      audioRef.current.play().catch((e) => { if (e?.name === "NotAllowedError") setPlaying(false); });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [track?.id]);

  // Update Media Session metadata and action handlers for lock-screen controls.
  useEffect(() => {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;

    const ms = navigator.mediaSession;
    if (track) {
      ms.metadata = new MediaMetadata({
        title: track.title,
        artist: track.artist,
        album: "Pebble",
        artwork: [
          { src: `${import.meta.env.BASE_URL}pebble-icon-192.png`, sizes: "192x192", type: "image/png" },
          { src: `${import.meta.env.BASE_URL}pebble-icon-512.png`, sizes: "512x512", type: "image/png" },
        ],
      });
    } else {
      ms.metadata = null;
    }

    ms.setActionHandler("play", () => togglePlay());
    ms.setActionHandler("pause", () => togglePlay());
    ms.setActionHandler("nexttrack", () => nextTrack());
    ms.setActionHandler("previoustrack", () => prevTrack());
    ms.setActionHandler("seekbackward", (details) => {
      if (!audioRef.current) return;
      audioRef.current.currentTime = Math.max(
        0,
        audioRef.current.currentTime - (details.seekOffset ?? 10),
      );
    });
    ms.setActionHandler("seekforward", (details) => {
      if (!audioRef.current) return;
      audioRef.current.currentTime = Math.min(
        audioRef.current.duration || Infinity,
        audioRef.current.currentTime + (details.seekOffset ?? 10),
      );
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [track?.id, playing, queue, settings.eqEnabled, settings.eqGains, shuffle]);

  useEffect(() => {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    navigator.mediaSession.playbackState = playing ? "playing" : "paused";
  }, [playing]);

  const seek = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!audioRef.current) return;
    const v = parseFloat(e.target.value);
    audioRef.current.currentTime = (v / 100) * duration;
    setProgress(v);
  };

  const removeTrack = (id: string) => {
    // A song the app found on the phone stays hidden after removal instead of returning on the next scan.
    const foundOnDevice = id.startsWith("ms-");
    setSettings((prev) => ({ ...prev, hiddenTrackIds: foundOnDevice ? [...new Set([...prev.hiddenTrackIds, id])] : prev.hiddenTrackIds, playlists: prev.playlists.map((p) => ({ ...p, trackIds: p.trackIds.filter((trackId) => trackId !== id) })) }));
    dbDelete(id).catch((err) => console.warn("Failed to delete track", err));
    setTracks((prev) => {
      const idx = prev.findIndex((t) => t.id === id);
      if (idx === -1) return prev;
      URL.revokeObjectURL(prev[idx].url);
      const next = prev.filter((t) => t.id !== id);
      if (idx === current) {
        setPlaying(false);
        setCurrent(0);
      } else if (idx < current) {
        setCurrent((c) => c - 1);
      }
      return next;
    });
  };

  // reactive intensity for blob glow
  const intensity = useMemo(() => {
    if (!levels.length) return 0;
    const avg = levels.reduce((a, b) => a + b, 0) / levels.length;
    return avg;
  }, [levels]);

  return (
    <div className="player-frame relative mx-auto flex w-full max-w-md flex-col overflow-hidden bg-background text-foreground">
      <audio
        ref={audioRef}
        onTimeUpdate={(e) => {
          const el = e.currentTarget;
          setDuration(el.duration || 0);
          setProgress(el.duration ? (el.currentTime / el.duration) * 100 : 0);
        }}
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)}
        onPlaying={() => { finishedRef.current = false; failedInARowRef.current = 0; }}
        onEnded={() => songFinished()}
        onError={() => { if (playing) { failedInARowRef.current += 1; songFinished(true); } }}
      />

      {/* Ambient background orbs */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div
          className="animate-blob absolute left-1/2 top-1/3 h-72 w-72 -translate-x-1/2 -translate-y-1/2 bg-primary/30 blur-3xl transition-opacity duration-300"
          style={{ opacity: 0.35 + intensity * 0.5 }}
        />
        <div
          className="animate-blob-slow absolute left-1/2 top-1/3 h-80 w-80 -translate-x-1/2 -translate-y-1/2 bg-accent/25 blur-3xl transition-opacity duration-300"
          style={{ opacity: 0.25 + intensity * 0.4 }}
        />
      </div>

      {/* Top nav */}
      <nav className="relative z-20 flex items-center justify-between px-6 pt-6 pb-2">
        <Button variant="ghost"
          onClick={() => fileInputRef.current?.click()}
          aria-label="Add music"
          className="glass flex size-10 items-center justify-center rounded-full transition hover:bg-foreground/10"
        >
          <Plus className="size-4" />
        </Button>
        <span className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">Now Playing</span>
        <Button variant="ghost" size="icon" onClick={() => setEqOpen(true)} disabled={!settingsReady} aria-label="Open equalizer" title="Equalizer & tuning" className={settings.eqEnabled ? "text-accent" : "text-muted-foreground"}><SlidersHorizontal /></Button>
        <Button variant="ghost"
          onClick={() => setLibraryOpen(true)}
          aria-label="Open library"
          className="glass flex size-10 items-center justify-center rounded-full transition hover:bg-foreground/10"
        >
          <ListMusic className="size-4" />
        </Button>
      </nav>

      <input
        ref={fileInputRef}
        type="file"
        accept="audio/*,.mp3"
        multiple
        className="hidden"
        onChange={(e) => {
          handleFiles(e.target.files);
          e.target.value = "";
        }}
      />

      {importNote && (
        <p role="status" className="absolute inset-x-4 top-16 z-30 rounded-2xl bg-surface px-4 py-3 text-center text-sm text-foreground shadow-lg ring-1 ring-border">
          {importNote}
        </p>
      )}

      {/* Hero */}
      <div className="relative z-10 flex flex-1 flex-col items-center justify-center px-8 py-6">
        <div className="animate-float relative">
          <div className="animate-pulse-ring absolute -inset-4 rounded-[60px] bg-primary/20 blur-xl" />
          <div className="relative grid size-56 place-items-center overflow-hidden rounded-[48px] bg-surface shadow-2xl ring-1 ring-border">
            {/* Live visualizer canvas replaces the placeholder art */}
            <Visualizer analyserRef={analyserRef} playing={playing} mode={vizMode} />
            {!track && (
              <div className="absolute inset-0 grid place-items-center text-center">
                <div className="flex flex-col items-center gap-2 text-muted-foreground">
                  <Music2 className="size-7 opacity-60" />
                  <span className="font-mono text-[10px] uppercase tracking-widest">
                    No track loaded
                  </span>
                </div>
              </div>
            )}
            <Button variant="ghost"
              onClick={() =>
                setVizMode(
                  (m) => VIZ_MODES[(VIZ_MODES.indexOf(m) + 1) % VIZ_MODES.length],
                )
              }
              aria-label={`Visualizer style: ${VIZ_LABELS[vizMode]}`}
              className="glass absolute bottom-2 right-2 rounded-full px-2.5 py-1 font-mono text-[9px] uppercase tracking-widest text-foreground/80 transition hover:text-foreground"
            >
              {VIZ_LABELS[vizMode]}
            </Button>
          </div>
        </div>


        <div className="animate-slide-up mt-10 max-w-full text-center [animation-delay:120ms]">
          <h1 className="truncate text-balance text-2xl font-bold tracking-tight">
            {track?.title ?? "Add your music"}
          </h1>
          <p className="mt-1 font-mono text-xs uppercase tracking-widest text-primary">
            {track?.artist ?? "Tap + to load MP3s"}
          </p>
        </div>
      </div>

      {/* Controls */}
      <div className="animate-slide-up relative z-20 space-y-6 px-8 pb-6 [animation-delay:240ms]">
        <div className="space-y-2">
          <div className="relative">
            <input
              type="range"
              min={0}
              max={100}
              step={0.1}
              value={progress}
              onChange={seek}
              disabled={!track}
              aria-label="Seek"
              className="track-slider h-1.5 w-full cursor-pointer appearance-none rounded-full bg-foreground/10 disabled:cursor-not-allowed"
              style={{
                background: `linear-gradient(to right, var(--primary) 0%, var(--accent) ${progress}%, rgba(255,255,255,0.08) ${progress}%)`,
              }}
            />
          </div>
          <div className="flex justify-between font-mono text-[10px] tabular-nums tracking-tighter text-muted-foreground">
            <span>{fmt(duration * (progress / 100))}</span>
            <span>{fmt(duration)}</span>
          </div>
        </div>

        <div className="flex items-center justify-between">
          <Button variant="ghost"
            onClick={() => setShuffle((s) => !s)}
            aria-label="Shuffle"
            className={`grid size-9 place-items-center rounded-full transition ${
              shuffle ? "text-primary" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Shuffle className="size-4" />
          </Button>
          <div className="flex items-center gap-6">
            <Button variant="ghost"
              onClick={prevTrack}
              disabled={!tracks.length}
              aria-label="Previous"
              className="grid size-10 place-items-center text-foreground/90 transition hover:text-foreground disabled:opacity-30"
            >
              <SkipBack className="size-5 fill-current" />
            </Button>
            <Button variant="ghost"
              onClick={togglePlay}
              disabled={!track}
              aria-label={playing ? "Pause" : "Play"}
              className="grid size-16 place-items-center rounded-full bg-foreground text-background shadow-lg shadow-primary/30 transition active:scale-95 hover:scale-105 disabled:opacity-40"
            >
              {playing ? (
                <Pause className="size-6 fill-current" />
              ) : (
                <Play className="size-6 translate-x-0.5 fill-current" />
              )}
            </Button>
            <Button variant="ghost"
              onClick={nextTrack}
              disabled={!tracks.length}
              aria-label="Next"
              className="grid size-10 place-items-center text-foreground/90 transition hover:text-foreground disabled:opacity-30"
            >
              <SkipForward className="size-5 fill-current" />
            </Button>
          </div>
          <Button variant="ghost"
            onClick={() =>
              setRepeat((r) => (r === "off" ? "all" : r === "all" ? "one" : "off"))
            }
            aria-label={`Repeat: ${repeat}`}
            title={`Repeat: ${repeat}`}
            className={`grid size-9 place-items-center rounded-full transition ${
              repeat !== "off" ? "text-accent" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {repeat === "one" ? <Repeat1 className="size-4" /> : <Repeat className="size-4" />}
          </Button>
        </div>
      </div>

      {/* Library sheet peek */}
      <Button variant="ghost"
        onClick={() => setLibraryOpen(true)}
        className="glass relative z-30 flex h-auto w-full shrink-0 items-center justify-between rounded-t-[32px] px-6 py-4 text-left"
      >
        <div className="flex min-w-0 items-center gap-3">
          <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-foreground/5">
            <Music2 className="size-4 text-muted-foreground" />
          </div>
          <div className="min-w-0">
            <p className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
              Library
            </p>
            <p className="truncate text-xs font-bold">
              {tracks.length
                ? `${tracks.length} track${tracks.length === 1 ? "" : "s"}`
                : "Empty — add MP3s"}
            </p>
          </div>
        </div>
        <div className="flex items-end gap-1">
          {[0, 1, 2].map((i) => (
            <span
              key={i}
              className="w-1 rounded-full bg-primary transition-all duration-150"
              style={{
                height: `${8 + (levels[i * 4] ?? 0) * 20}px`,
                background: i % 2 ? "var(--accent)" : "var(--primary)",
              }}
            />
          ))}
        </div>
      </Button>

      <PlayerLibrary open={libraryOpen} onClose={() => setLibraryOpen(false)}
        tracks={tracks} currentId={track?.id} playlists={settings.playlists}
        selectedId={selectedPlaylist} onSelect={setSelectedPlaylist}
        onChange={(playlists) => updateSettings({ ...settings, playlists })}
        error={settingsError}
        onPick={(id) => {
          const index = tracks.findIndex((t) => t.id === id);
          if (index < 0) return;
          ensureAnalyser();
          setCurrent(index); setPlaying(true); setLibraryOpen(false);
          if (index === current) audioRef.current?.play().catch(() => setPlaying(false));
        }}
        onAdd={() => fileInputRef.current?.click()} onRemove={removeTrack}
        hiddenCount={settings.hiddenTrackIds.length} onRestoreHidden={() => updateSettings({ ...settings, hiddenTrackIds: [] })} />
      <PlayerEqualizer open={eqOpen} onClose={() => setEqOpen(false)} enabled={settings.eqEnabled} gains={settings.eqGains}
        onChange={(eqEnabled, eqGains) => updateSettings({ ...settings, eqEnabled, eqGains })}
        tuning={settings.tuning} onTuningChange={(tuning) => updateSettings({ ...settings, tuning })} />

      {/* Vignette */}
      <div className="pointer-events-none absolute inset-0 z-40 rounded-[40px] ring-1 ring-inset ring-border" />
    </div>
  );
}

function Visualizer({
  analyserRef,
  playing,
  mode,
}: {
  analyserRef: React.RefObject<AnalyserNode | null>;
  playing: boolean;
  mode: VizMode;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const phaseRef = useRef(0);
  const smoothRef = useRef<Float32Array | null>(null);
  const particlesRef = useRef<
    { x: number; y: number; vx: number; vy: number; life: number; hue: number }[]
  >([]);
  const modeRef = useRef<VizMode>(mode);
  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d", { alpha: true });
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      canvas.width = rect.width * dpr;
      canvas.height = rect.height * dpr;
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    let freq: Uint8Array<ArrayBuffer> | null = null;
    let time: Uint8Array<ArrayBuffer> | null = null;

    const draw = () => {
      rafRef.current = requestAnimationFrame(draw);
      const analyser = analyserRef.current;
      const w = canvas.width;
      const h = canvas.height;
      const activeMode = modeRef.current;

      // trailing fade — heavier for particle trails, lighter for smear looks
      const fadeAlpha =
        activeMode === "particles"
          ? 0.14
          : activeMode === "bars"
            ? 0.35
            : activeMode === "tiedye"
              ? 0.05
              : activeMode === "tunnel"
                ? 0.08
                : activeMode === "bloom"
                  ? 0.09
                  : 0.18;
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = `rgba(10, 8, 20, ${fadeAlpha})`;
      ctx.fillRect(0, 0, w, h);

      if (!analyser) return;
      if (!freq || !time || freq.length !== analyser.frequencyBinCount) {
        freq = new Uint8Array(analyser.frequencyBinCount);
        time = new Uint8Array(analyser.fftSize);
        smoothRef.current = new Float32Array(analyser.frequencyBinCount);
      }
      analyser.getByteFrequencyData(freq);
      if (!time || !smoothRef.current) return;
      analyser.getByteTimeDomainData(time);

      // energy metrics
      let bass = 0;
      const bassEnd = Math.floor(freq.length * 0.12);
      for (let i = 0; i < bassEnd; i++) bass += freq[i];
      bass = bass / bassEnd / 255;

      let mid = 0;
      const midEnd = Math.floor(freq.length * 0.5);
      for (let i = bassEnd; i < midEnd; i++) mid += freq[i];
      mid = mid / (midEnd - bassEnd) / 255;

      phaseRef.current += 0.006 + bass * 0.04;
      const phase = phaseRef.current;

      const cx = w / 2;
      const cy = h / 2;
      const baseR = Math.min(w, h) * 0.18;
      const smooth = smoothRef.current;
      const t = time;

      if (activeMode === "tiedye") {
        // Kaleidoscopic waveform threads — no blob circles, just flowing
        // radial lines that smear into tie-dye patterns via the light fade.
        ctx.globalCompositeOperation = "screen";
        const arms = 8;
        const energy = 0.35 + bass * 0.9 + mid * 0.4;
        for (let k = 0; k < arms; k++) {
          ctx.beginPath();
          const rot = (k / arms) * Math.PI * 2 + phase * 0.5;
          for (let i = 0; i < t.length; i += 2) {
            const p = i / t.length;
            const s = (t[i] - 128) / 128;
            const rr = baseR * (0.5 + p * 2.0 + energy * 0.4) + s * baseR * 0.7;
            const a = rot + p * Math.PI * 1.1 + Math.sin(phase + p * 3) * 0.2;
            const x = cx + Math.cos(a) * rr;
            const y = cy + Math.sin(a) * rr;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.strokeStyle = `hsla(${(phase * 80 + k * 45) % 360}, 100%, ${70 + mid * 25}%, ${0.5 + bass * 0.25})`;
          ctx.lineWidth = (1.4 + bass * 1.5) * dpr;
          ctx.stroke();
        }
      } else if (activeMode === "tunnel") {
        // Concentric warping rings — WMP "Ambience" vibe
        ctx.globalCompositeOperation = "lighter";
        const rings = 26;
        const maxR = Math.hypot(w, h) * 0.55;
        for (let i = rings - 1; i >= 0; i--) {
          const p = i / rings;
          const bin = Math.floor(p * freq.length * 0.6);
          const v = freq[bin] / 255;
          const warp = 0.35 + bass * 0.8;
          const r = (p + ((phase * 0.15) % (1 / rings))) * maxR * (1 + v * warp * 0.4);
          const hue = (p * 300 + phase * 60) % 360;
          ctx.beginPath();
          const seg = 64;
          for (let j = 0; j <= seg; j++) {
            const a = (j / seg) * Math.PI * 2;
            const wob = Math.sin(a * 5 + phase * 2 + i) * baseR * 0.15 * (0.4 + v);
            const rr = r + wob;
            const x = cx + Math.cos(a) * rr;
            const y = cy + Math.sin(a) * rr;
            if (j === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.closePath();
          ctx.strokeStyle = `hsla(${hue}, 100%, ${55 + v * 30}%, ${0.15 + (1 - p) * 0.5})`;
          ctx.lineWidth = (1 + v * 4) * dpr;
          ctx.stroke();
        }
      } else if (activeMode === "bloom") {
        // Kaleidoscopic bloom petals expanding with bass
        ctx.globalCompositeOperation = "lighter";
        const petals = 12;
        const bloomR = baseR * (0.8 + bass * 2 + mid * 0.6);
        for (let i = 0; i < petals; i++) {
          const a = (i / petals) * Math.PI * 2 + phase * 0.6;
          const bin = Math.floor((i / petals) * freq.length * 0.5);
          const v = freq[bin] / 255;
          const len = bloomR * (0.6 + v * 1.2);
          const x = cx + Math.cos(a) * len;
          const y = cy + Math.sin(a) * len;
          const hue = (i * 30 + phase * 80) % 360;
          const grad = ctx.createRadialGradient(x, y, 0, x, y, len * 0.9);
          grad.addColorStop(0, `hsla(${hue}, 100%, 75%, ${0.5 + v * 0.4})`);
          grad.addColorStop(0.6, `hsla(${(hue + 40) % 360}, 100%, 55%, 0.15)`);
          grad.addColorStop(1, "rgba(0,0,0,0)");
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.ellipse(x, y, len * 0.7, len * 0.35, a, 0, Math.PI * 2);
          ctx.fill();
        }
        // bright core
        const coreGrad = ctx.createRadialGradient(cx, cy, 0, cx, cy, baseR * (0.6 + bass));
        coreGrad.addColorStop(0, `hsla(${(phase * 100) % 360}, 100%, 85%, ${0.6 + bass * 0.4})`);
        coreGrad.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = coreGrad;
        ctx.beginPath();
        ctx.arc(cx, cy, baseR * (0.6 + bass), 0, Math.PI * 2);
        ctx.fill();
      } else if (activeMode === "plasma") {
        // WMP radial spokes + waveform ring (glow orbs removed)
        ctx.globalCompositeOperation = "lighter";
        const spokes = 64;
        ctx.lineCap = "round";
        for (let i = 0; i < spokes; i++) {
          const bin = Math.floor((i / spokes) * freq.length * 0.7);
          const target = freq[bin] / 255;
          smooth[bin] = smooth[bin] * 0.7 + target * 0.3;
          const v = smooth[bin];
          const angle = (i / spokes) * Math.PI * 2 + phase * 0.3;
          const inner = baseR * 0.55;
          const outer = inner + v * baseR * 1.6 + 4;
          const hue = (i / spokes) * 320 + phase * 40;
          ctx.strokeStyle = `hsla(${hue}, 95%, ${55 + v * 25}%, ${0.35 + v * 0.6})`;
          ctx.lineWidth = 2 * dpr + v * 3 * dpr;
          ctx.beginPath();
          ctx.moveTo(cx + Math.cos(angle) * inner, cy + Math.sin(angle) * inner);
          ctx.lineTo(cx + Math.cos(angle) * outer, cy + Math.sin(angle) * outer);
          ctx.stroke();
        }
      } else if (activeMode === "bars") {
        // Classic WMP mirrored spectrum bars from the bottom
        ctx.globalCompositeOperation = "lighter";
        const bars = 40;
        const gap = 2 * dpr;
        const totalGap = gap * (bars - 1);
        const barW = (w - totalGap) / bars;
        for (let i = 0; i < bars; i++) {
          const bin = Math.floor((i / bars) * freq.length * 0.6);
          const target = freq[bin] / 255;
          smooth[bin] = smooth[bin] * 0.65 + target * 0.35;
          const v = smooth[bin];
          const bh = Math.max(2 * dpr, v * h * 0.9);
          const x = i * (barW + gap);
          const y = h - bh;
          const hue = 300 - (i / bars) * 200 + phase * 30;
          const grad = ctx.createLinearGradient(0, y, 0, h);
          grad.addColorStop(0, `hsla(${hue}, 100%, 72%, 0.95)`);
          grad.addColorStop(1, `hsla(${hue + 40}, 100%, 55%, 0.15)`);
          ctx.fillStyle = grad;
          ctx.fillRect(x, y, barW, bh);
          // peak cap
          ctx.fillStyle = `hsla(${hue}, 100%, 85%, 0.9)`;
          ctx.fillRect(x, y - 2 * dpr, barW, 2 * dpr);
        }
      } else if (activeMode === "wave") {
        // Layered oscilloscope waves with color pulse background
        ctx.globalCompositeOperation = "source-over";
        const pulse = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(w, h) * 0.6);
        pulse.addColorStop(0, `hsla(${(phase * 80) % 360}, 90%, 60%, ${0.15 + bass * 0.35})`);
        pulse.addColorStop(1, "rgba(10,8,20,0)");
        ctx.fillStyle = pulse;
        ctx.fillRect(0, 0, w, h);

        ctx.globalCompositeOperation = "lighter";
        const layers = 3;
        for (let l = 0; l < layers; l++) {
          ctx.beginPath();
          const yOff = (l - 1) * 6 * dpr;
          const amp = (h * 0.28) * (0.6 + bass * 0.8);
          for (let i = 0; i < t.length; i++) {
            const p = i / (t.length - 1);
            const s = (t[i] - 128) / 128;
            const x = p * w;
            const y = cy + yOff + s * amp * Math.sin(p * Math.PI);
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          const hue = (phase * 60 + l * 90) % 360;
          ctx.strokeStyle = `hsla(${hue}, 100%, ${70 - l * 10}%, ${0.9 - l * 0.25})`;
          ctx.lineWidth = (2 + (layers - l)) * dpr;
          ctx.stroke();
        }
      } else if (activeMode === "particles") {
        // Beat-triggered particle burst from center
        const particles = particlesRef.current;
        const beat = bass > 0.55;
        const emit = beat ? Math.floor(6 + bass * 20) : Math.floor(1 + mid * 3);
        for (let i = 0; i < emit; i++) {
          const a = Math.random() * Math.PI * 2;
          const speed = (0.6 + Math.random() * 2.2) * dpr * (0.6 + bass * 2);
          particles.push({
            x: cx,
            y: cy,
            vx: Math.cos(a) * speed,
            vy: Math.sin(a) * speed,
            life: 1,
            hue: (phase * 60 + Math.random() * 60) % 360,
          });
        }
        if (particles.length > 400) particles.splice(0, particles.length - 400);

        ctx.globalCompositeOperation = "lighter";
        for (let i = particles.length - 1; i >= 0; i--) {
          const p = particles[i];
          p.x += p.vx;
          p.y += p.vy;
          p.vx *= 0.985;
          p.vy *= 0.985;
          p.life -= 0.012;
          if (p.life <= 0) {
            particles.splice(i, 1);
            continue;
          }
          const r = 2 * dpr + (1 - p.life) * 3 * dpr;
          const grad = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r * 3);
          grad.addColorStop(0, `hsla(${p.hue}, 100%, 75%, ${p.life})`);
          grad.addColorStop(1, `hsla(${p.hue}, 100%, 55%, 0)`);
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(p.x, p.y, r * 3, 0, Math.PI * 2);
          ctx.fill();
        }
        // pulsing core
        const coreR = baseR * (0.4 + bass * 0.8);
        const coreGrad = ctx.createRadialGradient(cx, cy, 0, cx, cy, coreR);
        coreGrad.addColorStop(0, `hsla(${(phase * 80) % 360}, 100%, 80%, ${0.5 + bass * 0.5})`);
        coreGrad.addColorStop(1, "rgba(255,255,255,0)");
        ctx.fillStyle = coreGrad;
        ctx.beginPath();
        ctx.arc(cx, cy, coreR, 0, Math.PI * 2);
        ctx.fill();
      }

      // Shared waveform ring on plasma
      if (activeMode === "plasma") {
        ctx.globalCompositeOperation = "screen";
        ctx.beginPath();
        const ringR = baseR * 0.5 + bass * baseR * 0.3;
        for (let i = 0; i < t.length; i++) {
          const p = i / t.length;
          const amp = (t[i] - 128) / 128;
          const a = p * Math.PI * 2;
          const rr = ringR + amp * baseR * 0.35;
          const x = cx + Math.cos(a) * rr;
          const y = cy + Math.sin(a) * rr;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.strokeStyle = `hsla(${(phase * 60) % 360}, 100%, 80%, 0.85)`;
        ctx.lineWidth = 1.5 * dpr;
        ctx.stroke();
      }
    };

    rafRef.current = requestAnimationFrame(draw);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      ro.disconnect();
    };
  }, [analyserRef, playing]);

  return <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />;
}



