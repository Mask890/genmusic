import { SymbolView } from "expo-symbols";
import { Pressable, ScrollView, Text, View } from "react-native";

import { Toggle } from "@/components/native";
import { eqAvailable } from "@/lib/eq";
import { tick } from "@/lib/haptics";
import { EQ_PRESETS, eqGains } from "@/lib/pebble";
import { setEq, setEqPreset, usePebble } from "@/lib/player";
import { symbolProps } from "@/lib/symbols";
import { useThemeColors } from "@/lib/theme";

const HALF = 32;

export default function EqualizerSheet() {
  const { eqOn, eqPreset, eqSkipped } = usePebble();
  const c = useThemeColors();
  const on = eqOn && eqAvailable;
  const gains = eqGains(on, eqPreset);
  return (
    <ScrollView contentInsetAdjustmentBehavior="automatic" className="bg-background" contentContainerClassName="px-margin pb-group pt-item">
      <Toggle
        label="Equalizer"
        detail={!eqAvailable ? "Update Pebble to use the equalizer." : eqSkipped ? "This song's file type plays without it." : undefined}
        value={on}
        disabled={!eqAvailable}
        onChange={(value) => {
          tick();
          setEq(value);
        }}
      />

      <View accessible accessibilityLabel={on ? `Sound shape: ${eqPreset}, low notes on the left, high notes on the right` : "Sound shape: off"} className="flex-row items-center gap-stack py-inset">
        {gains.map((gain, i) => {
          const size = Math.max(2, (Math.abs(gain) / 12) * HALF * 2);
          const bar = <View className={`w-[6px] self-center rounded-full ${on ? "bg-primary" : "bg-secondary"}`} style={{ height: size }} />;
          return (
            <View key={i} className="flex-1">
              <View className="justify-end" style={{ height: HALF }}>{gain >= 0 ? bar : null}</View>
              <View style={{ height: HALF }}>{gain < 0 ? bar : null}</View>
            </View>
          );
        })}
      </View>

      {EQ_PRESETS.map((preset, i) => {
        const chosen = on && eqPreset === preset.name;
        return (
          <Pressable
            key={preset.name}
            accessibilityRole="radio"
            accessibilityState={{ checked: chosen, disabled: !eqAvailable }}
            disabled={!eqAvailable}
            onPress={() => {
              tick();
              setEqPreset(preset.name);
            }}
            className={`min-h-[60px] flex-row items-center gap-item py-stack active:opacity-60 ${i > 0 ? "border-t-hairline border-border" : ""} ${eqAvailable ? "" : "opacity-40"}`}
          >
            <View className="flex-1">
              <Text className={`text-[17px] font-semibold ${chosen ? "text-primary" : "text-foreground"}`}>{preset.name}</Text>
              <Text className="text-[13px] text-muted-foreground">{preset.note}</Text>
            </View>
            {chosen ? <SymbolView {...symbolProps("checkmark", { android: "check" })} size={20} tintColor={c.primary} /> : null}
          </Pressable>
        );
      })}
    </ScrollView>
  );
}
