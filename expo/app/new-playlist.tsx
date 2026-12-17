import { useRouter } from "expo-router";
import { useState } from "react";
import { ScrollView } from "react-native";

import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { success } from "@/lib/haptics";
import { createPlaylist } from "@/lib/player";

export default function NewPlaylistSheet() {
  const router = useRouter();
  const [name, setName] = useState("");
  const clean = name.trim().replace(/\s+/g, " ");
  const save = () => {
    if (!clean) return;
    success();
    createPlaylist(clean);
    router.back();
  };
  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      automaticallyAdjustKeyboardInsets
      keyboardShouldPersistTaps="handled"
      className="bg-background"
      contentContainerClassName="gap-inset px-margin pb-group pt-inset"
    >
      <Input
        autoFocus
        value={name}
        onChangeText={setName}
        placeholder="Playlist name"
        accessibilityLabel="Playlist name"
        autoCapitalize="words"
        returnKeyType="done"
        maxLength={40}
        onSubmitEditing={save}
      />
      <Button onPress={save} disabled={!clean} className={clean ? "" : "opacity-40"}>
        Create playlist
      </Button>
    </ScrollView>
  );
}
