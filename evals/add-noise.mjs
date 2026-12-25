// Mixes road-like low rumble and hiss into a 16-bit mono WAV at about 12 dB below the speech.
import { readFileSync, writeFileSync } from 'node:fs';

const [, , from, to] = process.argv;
const wav = readFileSync(from);
const start = wav.indexOf('data', 12, 'latin1') + 8;
const count = (wav.length - start) >> 1;
let power = 0;
for (let i = 0; i < count; i++) power += wav.readInt16LE(start + i * 2) ** 2;
const level = Math.sqrt(power / count) * 0.25;
let seed = 7;
const random = () => ((seed = (seed * 48271) % 2147483647) / 2147483647) * 2 - 1;
let rumble = 0;
for (let i = 0; i < count; i++) {
  rumble = rumble * 0.97 + random() * 0.25;
  const mixed = wav.readInt16LE(start + i * 2) + (rumble + random() * 0.5) * level * 1.6;
  wav.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(mixed))), start + i * 2);
}
writeFileSync(to, wav);
