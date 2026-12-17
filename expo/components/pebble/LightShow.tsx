import { Canvas, Fill, Shader } from "@shopify/react-native-skia";
import { useAudioSampleListener } from "expo-audio";
import { useEffect, useState } from "react";
import { View } from "react-native";
import { useDerivedValue, useSharedValue, withTiming } from "react-native-reanimated";

import { useSceneClock } from "@/components/ui/scene";
import { compileShader } from "@/components/ui/skia";
import { player } from "@/lib/player";

export const LOOKS = ["Plasma", "Tie-Dye", "Tunnel"] as const;

const show = compileShader(
  "pebble light show",
  `uniform float t;
uniform float level;
uniform float2 res;
uniform float look;
half4 main(float2 xy) {
  float2 p = (xy - 0.5 * res) / res.y;
  float e = level;
  float r = length(p) + 0.001;
  float a = atan(p.y, p.x);
  float v = 0.0;
  if (look < 0.5) {
    v = sin(p.x * 4.0 + t * 0.7) + sin(p.y * 5.0 - t * 0.53) + sin((p.x + p.y) * 3.0 + t * 0.31) + sin(r * 8.0 - t * 1.1 - e * 4.0);
    v = 0.5 + 0.5 * sin(v * 1.4 + e * 3.0);
  } else if (look < 1.5) {
    float k = abs(sin(a * 4.0 + sin(r * 6.0 - t * 0.6) * 1.5));
    v = 0.5 + 0.5 * sin(r * 14.0 - t * 1.3 + k * 3.0 + e * 5.0);
  } else {
    v = (0.5 + 0.5 * sin(1.2 / r + t * 1.6 + e * 3.0) * cos(a * 6.0 + t * 0.4)) * smoothstep(0.0, 0.35, r);
  }
  float3 plum = float3(0.082, 0.071, 0.122);
  float3 pink = float3(0.97, 0.47, 0.77);
  float3 teal = float3(0.35, 0.83, 0.92);
  float3 light = mix(pink, teal, 0.5 + 0.5 * sin(v * 3.14 + t * 0.23));
  float3 c = mix(plum, light, v * (0.3 + 0.7 * e));
  // The show sinks into the stage at its lower edge, so the songs below start on plain ground.
  c = mix(plum, c, smoothstep(res.y, res.y * 0.62, xy.y));
  return half4(c, 1.0);
}`,
);

/** Pebble's light show: it follows the song's loudness where the phone can hear it, and breathes with the beat of a clock where it cannot. */
export function LightShow({ look, playing }: { look: number; playing: boolean }) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  const t = useSceneClock(6);
  const level = useSharedValue(0.15);
  const heard = useSharedValue(0);

  useAudioSampleListener(player, (sample) => {
    const frames = sample.channels[0]?.frames;
    if (!frames || frames.length === 0) return;
    let sum = 0;
    let count = 0;
    for (let i = 0; i < frames.length; i += 8) {
      const f = frames[i] ?? 0;
      sum += f * f;
      count += 1;
    }
    heard.value = 1;
    level.value = level.value * 0.6 + Math.min(1, Math.sqrt(sum / Math.max(1, count)) * 3.2) * 0.4;
  });

  useEffect(() => {
    if (!playing) {
      heard.value = 0;
      level.value = withTiming(0.15, { duration: 600 });
    }
  }, [playing, heard, level]);

  const uniforms = useDerivedValue(() => {
    const moving = playing && heard.value === 0 ? 0.55 + 0.3 * Math.sin(t.value * 2.3) * Math.sin(t.value * 1.7) : level.value;
    return { t: t.value, level: moving, res: [Math.max(1, size.width), Math.max(1, size.height)], look };
  });

  return (
    <View style={{ flex: 1 }} onLayout={(e) => setSize(e.nativeEvent.layout)}>
      {size.width > 0 ? (
        <Canvas style={{ flex: 1 }} accessible accessibilityLabel="Light show moving with the music">
          <Fill>
            <Shader source={show} uniforms={uniforms} />
          </Fill>
        </Canvas>
      ) : null}
    </View>
  );
}
