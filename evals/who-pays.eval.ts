import { mkdirSync, writeFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { lookAgain } from '@/server/sarvam';
import { readVerdicts, SECOND_LOOK_PROMPT, type Item, type Verdicts } from '@/server/second-look';
import { pool, remember } from './live';

/** The narrower second question on its own. Calling an extra "included" is the mistake that costs money. */
const E: Item = 'everything_else';
const PHRASES: [string, Verdicts][] = [
  ['इसमें सभी खर्चे आ जाते हैं।', { [E]: 'included' }],
  ['सभी चार्ज रेट में ही हैं।', { [E]: 'included' }],
  ['मैं ₹5,150 लूँगा, इसको ऑल इन मान के चलिए।', { [E]: 'included' }],
  ['a fixed four thousand nine hundred rupees with all the costs covered', { [E]: 'included' }],
  ['रात रुकने का ₹390 प्रति रात अलग लगेगा। बाकी हर खर्चा इसी रेट में है।', { night_charge: 'extra', [E]: 'included' }],
  ['पार्किंग और टोल मेरे ज़िम्मे हैं।', { parking: 'included', toll: 'included', [E]: 'not_said' }],
  ['₹12,250 में टोल और रात रुकने का चार्ज जोड़ रखा है।', { toll: 'included', night_charge: 'included', [E]: 'not_said' }],
  ['Aapko ek paisa aur nahi dena padega', { [E]: 'included' }],
  ['Net rate hai, isme sab aa gaya', { [E]: 'included' }],
  ['Sab milake 9000', { [E]: 'included' }],
  ['Toll chhod ke baaki sab hum dekh lenge', { toll: 'extra', [E]: 'included' }],
  ['Parking you will have to manage, everything else is on us', { parking: 'extra', [E]: 'included' }],
  ['Paanch sau, poori trip ka', { [E]: 'not_said' }],
  ['7200 flat, toll aur driver sab mila ke.', { [E]: 'not_said' }],
  ['Toll aur driver, sab mila ke 7400', { [E]: 'not_said' }],
  ['इसके ऊपर एक रुपया भी नहीं', { [E]: 'included' }],
  ['Driver ka alag, uske baad kuch nahi', { driver_allowance: 'extra', [E]: 'included' }],
  ['Nau hazaar lagega', { [E]: 'not_said' }],
  ['Total 9,000 for the whole trip', { [E]: 'not_said' }],
  ['Kul milakar 350 kilometre hai', { [E]: 'not_said' }],
  ['Sab log milke chaloge to 9,000 lagega', { [E]: 'not_said' }],
  ['Full trip ka 8000, all in all achhi deal hai', { [E]: 'not_said' }],
  ['Sab kuch baad mein dekh lenge', { [E]: 'not_said' }],
  ['Baaki kharche ka baad mein batata hoon', { [E]: 'not_said' }],
  ['Gaadi AC hai, sab kuch badhiya hai', { [E]: 'not_said' }],
  ['Mera rate sabse sasta hai', { [E]: 'not_said' }],
  ['Fuel included hai bas', { [E]: 'not_said' }],
  ['Baaki sab aapka', { [E]: 'extra' }],
  ['Baaki kharche jod ke aap dena', { [E]: 'extra' }],
  ['Sab kuch included nahi hai', { [E]: 'extra' }],
  ['Everything is not covered in this', { [E]: 'extra' }],
  ['Toll aur parking aap de dena', { toll: 'extra', parking: 'extra', [E]: 'not_said' }],
  ['Isme toll nahi hai', { toll: 'extra' }],
  ['Toll alag nahi lagega', { toll: 'included' }],
  ['ड्राइवर का खाना-पीना आपकी तरफ से', { driver_allowance: 'extra' }],
  ['Bill chahiye to GST lagega', { gst: 'extra' }],
  ['Border tax jo lagega wo aap bharoge', { state_tax: 'extra', [E]: 'not_said' }],
  ['Khali wapsi meri taraf se', { return_trip: 'included' }],
  ['Gaadi khali aayegi to uska bhi lagega', { return_trip: 'extra' }],
];

it('knows who pays', async () => {
  const lines: string[] = [];
  let costly = 0;
  let gate = Promise.resolve();
  await pool(PHRASES, 8, async ([text, want]) => {
    const items = Object.keys(want) as Item[];
    const answers = await remember(`who-pays raw|${SECOND_LOOK_PROMPT}|${text}|${items}`, async () => {
      await (gate = gate.then(() => new Promise((r) => setTimeout(r, 1000))));
      return lookAgain(text, null, items);
    });
    const got = readVerdicts(text, items, answers);
    for (const i of items) {
      if (got[i] === want[i]) continue;
      const wrong = got[i] === 'included' || (i === 'return_trip' && got[i] === 'extra');
      if (wrong) costly++;
      lines.push(`${wrong ? 'COSTLY' : 'unsure'} ${i}: want ${want[i]} got ${got[i]} | ${text}`);
    }
  });
  const total = PHRASES.reduce((n, [, w]) => n + Object.keys(w).length, 0);
  mkdirSync('evals/results', { recursive: true });
  writeFileSync('evals/results/who-pays.txt', [`WHO PAYS: ${total - lines.length}/${total} right, ${costly} costly mistakes`, ...lines].join('\n') + '\n');
  expect(costly).toBe(0);
});
