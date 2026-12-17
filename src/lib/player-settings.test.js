import { describe, expect, test } from 'bun:test';
import { createPitchShifter } from './pitch-shift';
import { playlistQueue, setPlaylistTrack, movePlaylistTrack, eqHeadroom, EQ_PRESETS, EQ_BANDS, normalizeEqGains, TUNINGS, tuningPlayback, deviceMusic, savedMusic, playAfterSong, isSharedOrRecordedAudio } from './player-settings';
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
describe('When a song finishes', () => {
  const at = (o) => playAfterSong({ repeat: 'off', shuffle: false, queueLength: 3, index: 0, ...o });
  test('the next song starts by itself', () => expect(at({})).toBe('next'));
  test('repeat off stops after the last song', () => expect(at({ index: 2 })).toBe('stop'));
  test('repeat all carries on after the last song', () => expect(at({ repeat: 'all', index: 2 })).toBe('next'));
  test('repeat all with a single song plays it again', () => expect(at({ repeat: 'all', queueLength: 1 })).toBe('restart'));
  test('repeat one plays the same song again', () => expect(at({ repeat: 'one', index: 2 })).toBe('restart'));
  test('a song that cannot be played is skipped, not repeated', () => {
    expect(at({ repeat: 'one', failed: true, failedInARow: 1 })).toBe('next');
    expect(at({ repeat: 'all', failed: true, failedInARow: 3 })).toBe('stop');
  });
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
describe('Tuning', () => {
  test('choices are standard, 432, 528, 111, 741 and 963 Hz', () => expect(TUNINGS).toEqual([440, 432, 528, 111, 741, 963]));
  test('standard leaves the song untouched', () => expect(tuningPlayback(440)).toEqual({ speed: 1, pitch: 1 }));
  test('432 Hz keeps the original length and only lowers the pitch', () => {
    const { speed, pitch } = tuningPlayback(432);
    expect(speed).toBe(1); expect(pitch).toBeCloseTo(432 / 440, 6);
  });
  test('every other tuning plays at record speed', () => {
    expect(tuningPlayback(528)).toEqual({ speed: 1.2, pitch: 1 });
    expect(tuningPlayback(111).speed).toBeCloseTo(444 / 440, 6);
    expect(tuningPlayback(741).speed).toBeCloseTo(741 / 880, 6);
    expect(tuningPlayback(963).speed).toBeCloseTo(963 / 880, 6);
    [528, 111, 741, 963].forEach(hz => expect(tuningPlayback(hz).pitch).toBe(1));
  });
  test('432 Hz shifter turns a 440 Hz tone into 432 Hz without dropouts', () => {
    const rate = 48000, seconds = 6, block = 128;
    const shifter = createPitchShifter(rate, 432 / 440, 1);
    const out = new Float32Array(rate * seconds);
    for (let start = 0; start < out.length; start += block) {
      const input = new Float32Array(block);
      for (let i = 0; i < block; i++) input[i] = Math.sin(2 * Math.PI * 440 * (start + i) / rate);
      shifter.process([input], [out.subarray(start, start + block)]);
    }
    let crossings = 0, quietest = 1;
    for (let i = rate; i < out.length - 1; i++) if (out[i] < 0 && out[i + 1] >= 0) crossings++;
    for (let i = rate; i < out.length - 480; i += 480) {
      let peak = 0; for (let k = 0; k < 480; k++) peak = Math.max(peak, Math.abs(out[i + k]));
      quietest = Math.min(quietest, peak);
    }
    expect(crossings / (seconds - 1)).toBeCloseTo(432, 0);
    expect(quietest).toBeGreaterThan(0.9);
  });
});
describe('Music found on the phone', () => {
  const found = [
    { id: 'ms-1', path: '/storage/emulated/0/Music/Artist/Song.mp3' },
    { id: 'ms-2', path: '/storage/emulated/0/Android/media/com.whatsapp/WhatsApp/Media/WhatsApp Audio/AUD-1.mp3' },
    { id: 'ms-3', path: '/storage/emulated/0/Telegram/Telegram Audio/clip.mp3' },
    { id: 'ms-4', path: '/storage/emulated/0/Music/Messenger/voice.mp3' },
    { id: 'ms-5', path: '/storage/emulated/0/Signal/audio.mp3' },
    { id: 'ms-6', path: '/storage/emulated/0/Recordings/memo.mp3' },
    { id: 'ms-7', path: '/storage/emulated/0/Music/Signal.mp3' },
  ];
  test('chat-app and recorded audio is left out, music stays', () => expect(deviceMusic(found, []).map(t => t.id)).toEqual(['ms-1', 'ms-7']));
  test('a song the listener removed stays hidden', () => expect(deviceMusic(found, ['ms-1']).map(t => t.id)).toEqual(['ms-7']));
  test('an interview title is left out even outside a recordings folder', () => {
    const interview = { id: 'ms-8', path: '/storage/emulated/0/Music/Interview Recording.mp3', title: 'Interview Recording', artist: 'Unknown artist' };
    expect(deviceMusic([...found, interview], []).map(t => t.id)).toEqual(['ms-1', 'ms-7']);
  });
  test('recorder metadata identifies an ambiguous title as non-music', () => {
    const recording = { id: 'ms-9', path: '/storage/emulated/0/Music/Bank Debacle.mp3', title: 'Bank Debacle', artist: 'Unknown artist', album: 'Voice Recorder' };
    expect(deviceMusic([...found, recording], []).map(t => t.id)).toEqual(['ms-1', 'ms-7']);
  });
  test('an untagged song is not hidden just because its artist is unknown', () => {
    const song = { id: 'ms-10', path: '/storage/emulated/0/Music/Independent Song.mp3', title: 'Independent Song', artist: 'Unknown artist' };
    expect(deviceMusic([...found, song], []).map(t => t.id)).toEqual(['ms-1', 'ms-7', 'ms-10']);
  });
});

describe('recordings named by the phone or a chat app', () => {
  test('AUD, PTT and numbered recorder files are left out', () => {
    for (const name of ['AUD-20240101-WA0001.mp3', 'PTT-20231204-WA0012.opus', 'REC_0012.m4a', 'Voice 0045.mp3', 'memo.amr', 'clip.aud'])
      expect(isSharedOrRecordedAudio(name)).toBe(true);
  });
  test('real songs are kept, even ones that start with similar letters', () => {
    for (const name of ['Audioslave - Like a Stone.mp3', 'Sade - Smooth Operator.mp3', 'Record Player.mp3', '1979.mp3'])
      expect(isSharedOrRecordedAudio(name)).toBe(false);
  });
});

describe('Songs saved before the recording filter', () => {
  test('recordings already in the library are left out, songs stay', () => {
    const saved = [{ name: 'AUD-20240101-WA0001.mp3', title: 'AUD-20240101-WA0001' }, { name: 'Sade - Smooth Operator.mp3', title: 'Smooth Operator', artist: 'Sade' }, { name: 'talk.mp3', title: 'Interview Recording' }];
    expect(savedMusic(saved).map(t => t.name)).toEqual(['Sade - Smooth Operator.mp3']);
  });
});
