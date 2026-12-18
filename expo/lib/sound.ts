import { Platform, TurboModuleRegistry } from "react-native";
import type * as AudioModule from "react-native-audio-api";

// Loaded only when the phone app was built with it; older installs get null and the equalizer shows as unavailable.
export const Audio: typeof AudioModule | null = Platform.OS === "web" || TurboModuleRegistry?.get("AudioAPIModule") ? require("react-native-audio-api") : null;
