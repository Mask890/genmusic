<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

- Keep the TanStack website separate from the isolated native Vite renderer; native/main.tsx reuses Player directly so downloaded apps need no web server.
- Persist named playlists and equalizer settings in the existing device-local IndexedDB; shared player dialogs and audio filters keep the website and native renderers consistent without uploading music.
- Keep Android system insets applied natively and reserve safe-area padding plus a touch buffer in the shared player; bottom controls stay in normal flow instead of covering system navigation.
- Keep Electron and installer tooling outside the website import graph; desktop-only Node APIs cannot run on the deployed website.
- Downloads and updates share a public GitHub Releases feed, configured by public/release-source.json or VITE_RELEASE_REPOSITORY; never invent links when no release exists.
- Build installers on matching GitHub runners and publish only after all platform jobs succeed; Android signing credentials must stay stable across upgrades.
- Android test builds are manual, debug-signed Actions artifacts with a separate app identity; never publish them to the production Releases feed, so tests cannot replace user downloads or libraries.
- Keep legal notices in one /legal content route with section anchors for footer deep links; these anchors navigate within a single unified document rather than replace separate content routes.
- Keep public support guidance in /support with topic anchors; distinguish maintainer signing instructions from visitor help and never collect signing credentials on the public site.
- Tuning lives in the shared player: keep-length tunings run through the self-contained AudioWorklet in src/lib/pitch-shift.ts (loaded from a Blob so native file:// builds need no extra asset); all others set the audio element's playbackRate with preservesPitch off.
- The store phone apps live in expo/ as a separate Expo app with its own audio engine (expo-audio); it cannot import the web Player, so shared player rules are ported into expo/lib/pebble.ts and tested there with bun test.
- The phone app keeps two players behind expo/lib/player.ts: expo-audio by default, and react-native-audio-api (expo/lib/eq.tsx, loaded optionally through expo/lib/sound.ts) only while the equalizer is on, so an equalizer fault cannot break ordinary playback; screens read playback through usePlayback, never a player directly.
