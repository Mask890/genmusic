import { Stack, useRouter } from "expo-router";
import { SymbolView } from "expo-symbols";
import type { AndroidSymbol, SFSymbol } from "expo-symbols";
import { useState } from "react";
import { FlatList, Pressable, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { EmptyState, HeaderActions } from "@/components/native";
import { LightShow, LOOKS } from "@/components/pebble/LightShow";
import { useToast } from "@/components/ui/Toast";
import { impact, tick } from "@/lib/haptics";
import { clock, type Track } from "@/lib/pebble";
import {
  addSongs,
  currentQueue,
  cycleRepeat,
  deletePlaylist,
  next,
  playTrack,
  previous,
  removeTrack,
  seekTo,
  setPicking,
  showPlaylist,
  toggleInPlaylist,
  togglePlay,
  toggleShuffle,
  usePebble,
  usePlayback,
} from "@/lib/player";
import { symbolProps } from "@/lib/symbols";
import { useThemeColors } from "@/lib/theme";

function IconButton(props: { sf: SFSymbol; android: AndroidSymbol; label: string; onPress: () => void; color: string; size?: number; disabled?: boolean; selected?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={props.label}
      accessibilityState={{ disabled: props.disabled === true, selected: props.selected === true }}
      disabled={props.disabled === true}
      onPress={props.onPress}
      className={`min-h-[48px] min-w-[48px] items-center justify-center active:opacity-50 ${props.disabled ? "opacity-30" : ""}`}
    >
      <SymbolView {...symbolProps(props.sf, { android: props.android })} size={props.size ?? 24} tintColor={props.color} />
    </Pressable>
  );
}

export default function NowPlaying() {
  const s = usePebble();
  const status = usePlayback();
  const c = useThemeColors();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const toast = useToast();
  const [look, setLook] = useState(0);
  const [barWidth, setBarWidth] = useState(0);

  const playlist = s.playlists.find((p) => p.id === s.playlistId);
  const picking = s.picking && playlist !== undefined;
  const rows = picking ? s.tracks : currentQueue(s);
  const current = s.tracks.find((t) => t.id === s.currentId);
  const duration = status.duration > 0 ? status.duration : 0;
  const played = duration > 0 ? Math.min(1, status.currentTime / duration) : 0;
  const hasSongs = s.tracks.length > 0;

  const add = async () => {
    const result = await addSongs();
    if (result === null) {
      toast.show({ message: "Couldn't open your files. Try again." });
      return;
    }
    const { added, skipped } = result;
    const left = skipped > 0 ? `${skipped} ${skipped === 1 ? "recording" : "recordings"} left out` : "";
    if (added > 0) toast.show({ message: `${added === 1 ? "1 song added" : `${added} songs added`}${left ? `, ${left}` : ""}` });
    else if (left) toast.show({ message: `${left}. Only songs are added.` });
  };

  const renderRow = ({ item }: { item: Track }) => {
    const isCurrent = item.id === s.currentId;
    const inPlaylist = playlist?.trackIds.includes(item.id) === true;
    return (
      <View className="min-h-[60px] flex-row items-center pl-margin pr-stack">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={picking ? `${inPlaylist ? "Remove" : "Add"} ${item.title}` : `Play ${item.title} by ${item.artist}`}
          accessibilityState={{ selected: picking ? inPlaylist : isCurrent }}
          onPress={() => {
            tick();
            if (picking && playlist) toggleInPlaylist(playlist.id, item.id);
            else playTrack(item.id);
          }}
          className="min-h-[60px] flex-1 flex-row items-center gap-item active:opacity-60"
        >
          <View className={`h-[40px] w-[40px] items-center justify-center rounded-control ${isCurrent && !picking ? "bg-primary" : "bg-secondary"}`}>
            <SymbolView
              {...symbolProps(isCurrent && status.playing && !picking ? "waveform" : "music.note", {
                android: isCurrent && status.playing && !picking ? "graphic_eq" : "music_note",
              })}
              size={20}
              tintColor={isCurrent && !picking ? c.primaryForeground : c.mutedForeground}
            />
          </View>
          <View className="flex-1">
            <Text numberOfLines={1} className={`text-[17px] font-semibold ${isCurrent && !picking ? "text-primary" : "text-foreground"}`}>
              {item.title}
            </Text>
            <Text numberOfLines={1} className="text-[13px] text-muted-foreground">
              {item.artist}
            </Text>
          </View>
        </Pressable>
        {picking ? (
          <View className="min-h-[48px] min-w-[48px] items-center justify-center">
            <SymbolView
              {...symbolProps(inPlaylist ? "checkmark.circle.fill" : "circle", { android: inPlaylist ? "check_circle" : "radio_button_unchecked" })}
              size={24}
              tintColor={inPlaylist ? c.primary : c.mutedForeground}
            />
          </View>
        ) : playlist ? null : (
          <IconButton
            sf="xmark"
            android="close"
            label={`Remove ${item.title} from Pebble`}
            color={c.mutedForeground}
            size={16}
            onPress={() => {
              const undo = removeTrack(item.id);
              toast.show({ message: "Song removed", action: { label: "Undo", onPress: undo } });
            }}
          />
        )}
      </View>
    );
  };

  const chip = (label: string, selected: boolean, onPress: () => void, key: string) => (
    <Pressable
      key={key}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={() => {
        tick();
        onPress();
      }}
      className={`min-h-[44px] items-center justify-center rounded-control px-inset active:opacity-70 ${selected ? "bg-primary" : "bg-secondary"}`}
    >
      <Text className={`text-[15px] font-semibold ${selected ? "text-primary-foreground" : "text-foreground"}`}>{label}</Text>
    </Pressable>
  );

  const listHeader = (
    <View className="pb-stack">
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-stack px-margin">
        {chip("All music", playlist === undefined, () => showPlaylist(null), "all")}
        {s.playlists.map((p) => chip(p.name, p.id === s.playlistId, () => showPlaylist(p.id), p.id))}
        {chip("New playlist", false, () => router.push("/new-playlist"), "new")}
      </ScrollView>
      {playlist ? (
        <View className="flex-row items-center justify-between px-margin pt-stack">
          <Pressable accessibilityRole="button" onPress={() => setPicking(!picking)} className="min-h-[44px] justify-center active:opacity-60">
            <Text className="text-[15px] font-semibold text-primary">{picking ? "Done" : "Choose songs"}</Text>
          </Pressable>
          {picking ? null : (
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                const undo = deletePlaylist(playlist.id);
                toast.show({ message: `"${playlist.name}" deleted`, action: { label: "Undo", onPress: undo } });
              }}
              className="min-h-[44px] justify-center active:opacity-60"
            >
              <Text className="text-[15px] font-semibold text-destructive">Delete playlist</Text>
            </Pressable>
          )}
        </View>
      ) : null}
    </View>
  );

  const empty = !hasSongs ? (
    <EmptyState title="Your songs will show here" description="Add music saved on this phone. It stays on this phone." action={{ label: "Add songs", onPress: add }} />
  ) : (
    <EmptyState title="No songs in this playlist yet" action={{ label: "Choose songs", onPress: () => setPicking(true) }} />
  );

  return (
    <View className="flex-1 bg-background">
      <Stack.Screen
        options={{ headerShown: true, title: "", headerTransparent: true, headerStyle: { backgroundColor: "transparent" }, headerShadowVisible: false }}
      />
      <HeaderActions
        tint={c.foreground}
        actions={[
          { icon: "slider.vertical.3", android: "equalizer", label: "Equalizer", onPress: () => router.push("/equalizer") },
          { icon: "slider.horizontal.3", android: "tune", label: "Tuning", onPress: () => router.push("/tuning") },
          { icon: "plus", android: "add", label: "Add songs", onPress: add },
        ]}
      />

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Light show: ${LOOKS[look] ?? "Plasma"}. Tap to change.`}
        onPress={() => {
          tick();
          setLook((l) => (l + 1) % LOOKS.length);
        }}
        style={{ height: 232 + insets.top }}
      >
        <LightShow look={look} playing={status.playing} />
        <View className="absolute bottom-item left-margin" pointerEvents="none">
          <Text className="text-[13px] font-semibold text-foreground">{LOOKS[look] ?? "Plasma"}</Text>
        </View>
      </Pressable>

      <FlatList
        style={{ flex: 1 }}
        data={rows}
        keyExtractor={(t) => t.id}
        renderItem={renderRow}
        ListHeaderComponent={listHeader}
        ListEmptyComponent={s.ready ? empty : undefined}
        contentContainerStyle={{ flexGrow: 1, paddingBottom: 12 }}
      />

      <View className="rounded-t-card bg-card px-margin pt-inset" style={{ paddingBottom: insets.bottom + 12 }}>
        <Text numberOfLines={1} className="text-[17px] font-semibold text-foreground">
          {current ? current.title : hasSongs ? "Pick a song" : "Nothing playing"}
        </Text>
        <Text numberOfLines={1} className="text-[13px] text-muted-foreground">
          {current ? current.artist : "pebble"}
        </Text>

        <Pressable
          accessibilityRole="adjustable"
          accessibilityLabel="Position in song"
          accessibilityValue={{ text: `${clock(status.currentTime)} of ${clock(duration)}` }}
          disabled={duration === 0}
          onLayout={(e) => setBarWidth(e.nativeEvent.layout.width)}
          onPress={(e) => {
            if (barWidth <= 0 || duration === 0) return;
            seekTo(Math.max(0, Math.min(1, e.nativeEvent.locationX / barWidth)) * duration);
          }}
          className="min-h-[44px] justify-center"
        >
          <View className="h-[4px] overflow-hidden rounded-full bg-secondary">
            <View className="h-[4px] rounded-full bg-primary" style={{ width: `${played * 100}%` }} />
          </View>
        </Pressable>
        <View className="flex-row justify-between">
          <Text className="text-[13px] text-muted-foreground" style={{ fontVariant: ["tabular-nums"] }}>
            {clock(status.currentTime)}
          </Text>
          <Text className="text-[13px] text-muted-foreground" style={{ fontVariant: ["tabular-nums"] }}>
            {clock(duration)}
          </Text>
        </View>

        <View className="flex-row items-center justify-between pt-stack">
          <IconButton sf="shuffle" android="shuffle" label={s.shuffle ? "Shuffle on" : "Shuffle off"} selected={s.shuffle} color={s.shuffle ? c.primary : c.mutedForeground} size={22} onPress={() => { tick(); toggleShuffle(); }} />
          <IconButton sf="backward.end.fill" android="skip_previous" label="Previous song" color={c.foreground} size={30} disabled={!hasSongs} onPress={() => { tick(); previous(); }} />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={status.playing ? "Pause" : "Play"}
            disabled={!hasSongs}
            onPress={() => {
              impact();
              togglePlay();
            }}
            className={`h-[72px] w-[72px] items-center justify-center rounded-full bg-primary active:opacity-80 ${hasSongs ? "" : "opacity-30"}`}
          >
            <SymbolView {...symbolProps(status.playing ? "pause.fill" : "play.fill", { android: status.playing ? "pause" : "play_arrow" })} size={34} tintColor={c.primaryForeground} />
          </Pressable>
          <IconButton sf="forward.end.fill" android="skip_next" label="Next song" color={c.foreground} size={30} disabled={!hasSongs} onPress={() => { tick(); next(); }} />
          <IconButton
            sf={s.repeat === "one" ? "repeat.1" : "repeat"}
            android={s.repeat === "one" ? "repeat_one" : "repeat"}
            label={s.repeat === "one" ? "Repeat one song" : s.repeat === "all" ? "Repeat all" : "Repeat off"}
            selected={s.repeat !== "off"}
            color={s.repeat === "off" ? c.mutedForeground : c.primary}
            size={22}
            onPress={() => { tick(); cycleRepeat(); }}
          />
        </View>
      </View>
    </View>
  );
}
