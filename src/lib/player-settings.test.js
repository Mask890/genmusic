import { describe, expect, test } from 'bun:test';
import { playlistQueue, setPlaylistTrack, movePlaylistTrack, eqHeadroom, EQ_PRESETS, EQ_BANDS, normalizeEqGains } from './player-settings';
const playlist = { id: 'road', name: 'Road Trip', trackIds: ['b', 'a'] };
describe('Named playlists', () => {
  test('playback uses only playlist songs in saved order', () => {
    expect(playlistQueue([{ id: 'a' }, { id: 'b' }, { id: 'c' }], playlist).map(t => t.id)).toEqual(['b', 'a']);
  });
  test('adding a song twice keeps one entry', () => expect(setPlaylistTrack(playlist, 'a', true).trackIds).toEqual(['b', 'a']));
  test('removing from a playlist does not remove from the library', () => {
    const library = [{ id: 'a' }, { id: 'b' }];
    expect(playlistQueue(library, setPlaylistTrack(playlist, 'b', false)).map(t => t.id)).toEqual(['a']);
    expect(library.map(t => t.id)).toEqual(['a', 'b']);
  });
  test('song order can be moved', () => expect(movePlaylistTrack(playlist, 'a', -1).trackIds).toEqual(['a', 'b']));
  test('missing device songs are skipped', () => expect(playlistQueue([{ id: 'a' }], playlist).map(t => t.id)).toEqual(['a']));
});
describe('Equalizer audio', () => {
  test('flat and bypass preserve unity gain', () => { expect(eqHeadroom(true, EQ_PRESETS.Flat)).toBe(1); expect(eqHeadroom(false, EQ_PRESETS['Bass Boost'])).toBe(1); });
  test('bass boost reserves headroom for its 6 dB boost', () => expect(eqHeadroom(true, EQ_PRESETS['Bass Boost'])).toBeCloseTo(0.501187, 5));
  test('equalizer has 10 bands from 31 Hz to 16 kHz', () => {
    expect(EQ_BANDS).toEqual([31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000]);
    Object.values(EQ_PRESETS).forEach(p => expect(p).toHaveLength(10));
  });
  test('saved 5-band settings carry over to 10 bands', () => {
    const next = normalizeEqGains([6, 4, 0, 0, 0]);
    expect(next).toHaveLength(10);
    expect(next[0]).toBe(6); expect(next[3]).toBe(4); expect(next[9]).toBe(0);
  });
});
