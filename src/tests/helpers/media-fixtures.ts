/** Tiny, valid media files built in memory for upload-validation tests. */

/** PCM WAV of silence. Low sample rates keep long-duration fixtures small. */
export function makeWav(seconds: number, sampleRate = 8000, channels = 1, bitsPerSample = 8): Uint8Array {
  const byteRate = (sampleRate * channels * bitsPerSample) / 8;
  const dataSize = Math.round(seconds * byteRate);
  const buf = new Uint8Array(44 + dataSize);
  const dv = new DataView(buf.buffer);
  const str = (at: number, s: string) => [...s].forEach((c, i) => (buf[at + i] = c.charCodeAt(0)));
  str(0, "RIFF");
  dv.setUint32(4, 36 + dataSize, true);
  str(8, "WAVE");
  str(12, "fmt ");
  dv.setUint32(16, 16, true);
  dv.setUint16(20, 1, true);
  dv.setUint16(22, channels, true);
  dv.setUint32(24, sampleRate, true);
  dv.setUint32(28, byteRate, true);
  dv.setUint16(32, (channels * bitsPerSample) / 8, true);
  dv.setUint16(34, bitsPerSample, true);
  str(36, "data");
  dv.setUint32(40, dataSize, true);
  buf.fill(128, 44);
  return buf;
}

/** "fLaC" + a STREAMINFO block declaring the given length (no audio frames needed for header parsing). */
export function makeFlacHeader(seconds: number, sampleRate = 44100): Uint8Array {
  const totalSamples = Math.round(seconds * sampleRate);
  const buf = new Uint8Array(4 + 4 + 34 + 64);
  buf.set([0x66, 0x4c, 0x61, 0x43], 0);
  buf[4] = 0x80; // last-metadata-block flag + type 0 (STREAMINFO)
  buf[7] = 34;
  const si = 8;
  // sample rate (20 bits) | channels-1 (3 bits) = 1 | bps-1 (5 bits) = 15 | total samples (36 bits)
  buf[si + 10] = (sampleRate >> 12) & 0xff;
  buf[si + 11] = (sampleRate >> 4) & 0xff;
  buf[si + 12] = ((sampleRate & 0x0f) << 4) | (1 << 1) | 0;
  buf[si + 13] = (15 << 4) | Math.floor(totalSamples / 2 ** 32);
  new DataView(buf.buffer).setUint32(si + 14, totalSamples >>> 0);
  return buf;
}

/** Constant-bitrate MPEG-1 Layer III, 128 kbps, 44.1 kHz, no Xing header. */
export function makeCbrMp3(frames: number): Uint8Array {
  const frameLen = 417; // floor(144 * 128000 / 44100)
  const buf = new Uint8Array(frames * frameLen);
  for (let i = 0; i < frames; i++) buf.set([0xff, 0xfb, 0x90, 0x00], i * frameLen);
  return buf;
}

/** Prepends an ID3v2 tag of `size` bytes (e.g. embedded artwork). */
export function withId3(audio: Uint8Array, size: number): Uint8Array {
  const tag = new Uint8Array(10 + size);
  tag.set([0x49, 0x44, 0x33, 4, 0, 0]);
  tag[6] = (size >> 21) & 0x7f;
  tag[7] = (size >> 14) & 0x7f;
  tag[8] = (size >> 7) & 0x7f;
  tag[9] = size & 0x7f;
  const out = new Uint8Array(tag.length + audio.length);
  out.set(tag);
  out.set(audio, tag.length);
  return out;
}

/** 1×1 transparent PNG. */
export const PNG_1PX = Uint8Array.from(
  Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64"),
);
