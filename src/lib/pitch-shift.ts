// Real-time pitch shifter that keeps the song's length. It reads a short delay line at a
// different speed and, about once a second, splices at the best-matching point of the waveform.
// createPitchShifter must stay self-contained: its source text is also loaded into an AudioWorklet.
export function createPitchShifter(sampleRate: number, ratio: number, channels = 2) {
  const size = 32768, mask = size - 1;
  const bufs: Float32Array[] = [];
  for (let c = 0; c < channels; c++) bufs.push(new Float32Array(size));
  const minDelay = Math.round(sampleRate * 0.012), maxDelay = Math.round(sampleRate * 0.06);
  const jumpMin = Math.round(sampleRate * 0.012), jumpMax = Math.round(sampleRate * 0.04);
  const fadeLen = Math.round(sampleRate * 0.008);
  const drift = 1 - ratio;
  let write = 0, delay = sampleRate * 0.03, oldDelay = 0, fade = 0;
  const at = (buf: Float32Array, index: number) => buf[index & mask] as number;
  const read = (buf: Float32Array, d: number) => {
    const pos = write - d, i = Math.floor(pos), f = pos - i;
    const a = at(buf, i - 1), b = at(buf, i), c = at(buf, i + 1), e = at(buf, i + 2);
    return b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - e + f * (3 * (b - c) + e - a)));
  };
  const mono = (index: number) => { let sum = 0; for (let c = 0; c < channels; c++) sum += at(bufs[c] as Float32Array, index); return sum; };
  const splice = () => {
    const from = write - Math.floor(delay), direction = drift > 0 ? 1 : -1;
    let best = jumpMin, bestScore = -Infinity;
    for (let jump = jumpMin; jump <= jumpMax; jump++) {
      const to = from + direction * jump;
      let dot = 0, energy = 1e-9;
      for (let k = 0; k < fadeLen; k += 2) { const t = mono(to + k); dot += mono(from + k) * t; energy += t * t; }
      const score = dot / Math.sqrt(energy);
      if (score > bestScore) { bestScore = score; best = jump; }
    }
    oldDelay = delay; delay -= direction * best; fade = fadeLen;
  };
  return {
    process(input: Float32Array[], output: Float32Array[]) {
      const length = output[0] ? output[0].length : 0;
      for (let n = 0; n < length; n++) {
        for (let c = 0; c < channels; c++) {
          const source = input[c] || input[0];
          (bufs[c] as Float32Array)[write & mask] = source ? (source[n] as number) : 0;
        }
        write++;
        if (!fade && (delay > maxDelay || delay < minDelay)) splice();
        const mix = fade ? 1 - fade / fadeLen : 1;
        for (let c = 0; c < output.length; c++) {
          const buf = bufs[c < channels ? c : 0] as Float32Array;
          let value = read(buf, delay);
          if (fade) value = value * mix + read(buf, oldDelay) * (1 - mix);
          (output[c] as Float32Array)[n] = value;
        }
        delay += drift;
        if (fade) { oldDelay += drift; fade--; }
      }
    },
  };
}

export const PITCH_PROCESSOR = "pebble-pitch";
const loaded = new WeakSet<BaseAudioContext>();

export async function loadPitchShifter(ctx: BaseAudioContext): Promise<void> {
  if (loaded.has(ctx)) return;
  if (!ctx.audioWorklet) throw new Error("Audio worklets are not supported");
  const code = `const make=${createPitchShifter.toString()};registerProcessor(${JSON.stringify(PITCH_PROCESSOR)},class extends AudioWorkletProcessor{constructor(o){super();this.s=make(sampleRate,o.processorOptions.ratio,2)}process(i,o){if(o[0]&&o[0].length)this.s.process(i[0]||[],o[0]);return true}});`;
  const url = URL.createObjectURL(new Blob([code], { type: "application/javascript" }));
  try { await ctx.audioWorklet.addModule(url); loaded.add(ctx); } finally { URL.revokeObjectURL(url); }
}

export function createPitchNode(ctx: BaseAudioContext, ratio: number): AudioWorkletNode {
  return new AudioWorkletNode(ctx, PITCH_PROCESSOR, {
    numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], channelCount: 2, channelCountMode: "explicit", processorOptions: { ratio },
  });
}
