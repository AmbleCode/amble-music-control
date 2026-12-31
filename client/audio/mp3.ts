/** Packs rendered audio as an MP3. The encoder is lamejs (LGPL), kept unmodified in `client/vendor/lamejs`. */
import { Mp3Encoder } from "../vendor/lamejs/src/js/index.js";

export const MP3_KBPS = 192;
const FRAME = 1152;

const toPcm = (data: Float32Array) => Int16Array.from(data, (v) => Math.round(Math.max(-1, Math.min(1, v)) * 32767));

/** Stereo constant bit rate. Gives the page a turn now and then, as long songs take a while. */
export async function encodeMp3(channels: readonly [Float32Array, Float32Array], sampleRate: number): Promise<Uint8Array> {
  const encoder = new Mp3Encoder(2, sampleRate, MP3_KBPS);
  const [left, right] = channels.map(toPcm);
  const parts: Int8Array[] = [];
  for (let at = 0, frame = 0; at < left.length; at += FRAME, frame++) {
    parts.push(encoder.encodeBuffer(left.subarray(at, at + FRAME), right.subarray(at, at + FRAME)));
    if (frame % 200 === 199) await new Promise((resolve) => setTimeout(resolve, 0));
  }
  parts.push(encoder.flush());
  const out = new Uint8Array(parts.reduce((size, part) => size + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(new Uint8Array(part.buffer, part.byteOffset, part.length), offset);
    offset += part.length;
  }
  return out;
}
