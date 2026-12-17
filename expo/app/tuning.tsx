import { SymbolView } from "expo-symbols";
import { Pressable, ScrollView, Text, View } from "react-native";

import { tick } from "@/lib/haptics";
import { TUNINGS, tuningNote } from "@/lib/pebble";
import { setTuning, usePebble } from "@/lib/player";
import { symbolProps } from "@/lib/symbols";
import { useThemeColors } from "@/lib/theme";

export default function TuningSheet() {
  const { tuning } = usePebble();
  const c = useThemeColors();
  return (
    <ScrollView contentInsetAdjustmentBehavior="automatic" className="bg-background" contentContainerClassName="px-margin pb-group pt-item">
      {TUNINGS.map((hz, i) => {
        const chosen = tuning === hz;
        return (
          <Pressable
            key={hz}
            accessibilityRole="radio"
            accessibilityState={{ checked: chosen }}
            onPress={() => {
              tick();
              setTuning(hz);
            }}
            className={`min-h-[60px] flex-row items-center gap-item py-stack active:opacity-60 ${i > 0 ? "border-t-hairline border-border" : ""}`}
          >
            <View className="flex-1">
              <Text className={`text-[17px] font-semibold ${chosen ? "text-primary" : "text-foreground"}`}>
                {hz === 440 ? "Standard" : `${hz} Hz`}
              </Text>
              <Text className="text-[13px] text-muted-foreground">{tuningNote(hz)}</Text>
            </View>
            {chosen ? <SymbolView {...symbolProps("checkmark", { android: "check" })} size={20} tintColor={c.primary} /> : null}
          </Pressable>
        );
      })}
    </ScrollView>
  );
}
