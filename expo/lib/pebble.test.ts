import { expect, test } from "bun:test";

import { isRecording, nameFromFile, playAfterSong, queueFor, tuningRatio } from "./pebble";

const base = { length: 3, shuffle: false, auto: true } as const;

test("the next song starts by itself when one finishes", () => {
  expect(playAfterSong({ ...base, index: 0, repeat: "off" })).toBe(1);
});
test("repeat one plays the same song again", () => {
  expect(playAfterSong({ ...base, index: 1, repeat: "one" })).toBe(1);
});
test("repeat all loops back to the first song", () => {
  expect(playAfterSong({ ...base, index: 2, repeat: "all" })).toBe(0);
});
test("with repeat off the list stops after the last song", () => {
  expect(playAfterSong({ ...base, index: 2, repeat: "off" })).toBeNull();
});
test("a single song on repeat keeps replaying", () => {
  expect(playAfterSong({ ...base, length: 1, index: 0, repeat: "all" })).toBe(0);
});
test("shuffle never picks the song that just played", () => {
  for (const random of [0, 0.3, 0.6, 0.999]) {
    expect(playAfterSong({ ...base, index: 1, repeat: "off", shuffle: true, random })).not.toBe(1);
  }
});
test("528 Hz plays 20% faster and 741 Hz about 16% slower", () => {
  expect(tuningRatio(528)).toBeCloseTo(1.2, 5);
  expect(tuningRatio(741)).toBeCloseTo(0.842, 3);
  expect(tuningRatio(440)).toBe(1);
});
test("a playlist plays only its own songs, in its order", () => {
  const tracks = [{ id: "a", title: "A", artist: "" }, { id: "b", title: "B", artist: "" }];
  expect(queueFor(tracks, { id: "p", name: "P", trackIds: ["b", "gone"] }).map((t) => t.id)).toEqual(["b"]);
});
test("file names split into artist and title", () => {
  expect(nameFromFile("Sade - Smooth Operator.mp3")).toEqual({ artist: "Sade", title: "Smooth Operator" });
});
test("AUD files and recordings are not songs", () => {
  for (const name of ["AUD-20240101-WA0001.mp3", "PTT-20231204-WA0012.opus", "REC_0012.m4a", "Interview Recording.mp3", "memo.amr"]) expect(isRecording(name)).toBe(true);
  for (const name of ["Audioslave - Like a Stone.mp3", "Sade - Smooth Operator.mp3", "Record Player.mp3"]) expect(isRecording(name)).toBe(false);
});

import { expect as expectEq, test as testEq } from "bun:test";
import { EQ_BANDS, EQ_FLAT, EQ_PRESETS, eqGains, eqHeadroom } from "./pebble";

testEq("every equalizer preset has one gain per band, within 12 dB", () => {
  for (const p of EQ_PRESETS) {
    expectEq(p.gains.length).toBe(EQ_BANDS.length);
    expectEq(p.gains.every((g) => g >= -12 && g <= 12)).toBe(true);
  }
});

testEq("the equalizer is flat when off or when the preset is unknown", () => {
  expectEq(eqGains(false, "Bass boost")).toEqual(EQ_FLAT);
  expectEq(eqGains(true, "Nope")).toEqual(EQ_FLAT);
  expectEq(eqGains(true, "Bass boost")[0]).toBe(6);
});

testEq("a boosted song is turned down by the size of its biggest boost, and never turned up", () => {
  expectEq(eqHeadroom(EQ_FLAT)).toBe(1);
  expectEq(eqHeadroom([-6, -3, 0, 0, 0, 0, 0, 0, 0, 0])).toBe(1);
  expectEq(eqHeadroom([6, 0, 0, 0, 0, 0, 0, 0, 0, 0])).toBeCloseTo(0.501, 3);
});
