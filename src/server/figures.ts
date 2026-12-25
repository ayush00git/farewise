import { money } from '@/phrases/numbers';

/**
 * Finds every figure in what a driver said, in digits or in words. Used to check that a
 * number the model reports was really spoken. Saaras writes Hindi numbers as digits but
 * often spells English ones out ("Sixty rupees").
 */

const plain = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/\u093c/g, '')
    .replace(/\u0901/g, '\u0902')
    .normalize('NFC');

const UNITS = new Map<string, number>();
for (let n = 0; n < 100; n++) {
  UNITS.set(plain(money(n, 'hi-IN')).replace(/ रुपय[ाे]$/, ''), n);
  if (n < 20 || n % 10 === 0) UNITS.set(money(n, 'en-IN').replace(/ rupees?$/, ''), n);
}
const ROMAN_HINDI: Record<string, number> = {
  ek: 1, do: 2, teen: 3, tin: 3, char: 4, chaar: 4, paanch: 5, panch: 5, chhe: 6, chhah: 6, saat: 7, aath: 8, nau: 9,
  das: 10, gyarah: 11, gyara: 11, barah: 12, bara: 12, terah: 13, tera: 13, chaudah: 14, chauda: 14, pandrah: 15, pandra: 15,
  solah: 16, sola: 16, satrah: 17, satra: 17, atharah: 18, athara: 18, atthara: 18, attharah: 18, unnis: 19, bees: 20, bis: 20,
  ikkis: 21, baees: 22, bais: 22, teis: 23, chaubis: 24, pachchis: 25, pachees: 25, pachis: 25, tees: 30, tis: 30, pentis: 35,
  chalis: 40, chaalis: 40, pachas: 50, pachaas: 50,
};
for (const [word, n] of Object.entries(ROMAN_HINDI)) UNITS.set(word, n);
for (const [word, n] of [['छे', 6], ['छः', 6], ['पांच', 5], ['पन्द्रह', 15]] as const) UNITS.set(plain(word), n);

const SCALES = new Map<string, number>(
  (
    [
      [100, 'hundred sau सौ'],
      [1000, 'k thousand hazaar hazar hajar hajaar हजार'],
      [100_000, 'lakh lac लाख'],
      [10_000_000, 'crore karod करोड'],
    ] as const
  ).flatMap(([n, words]) => words.split(' ').map((w) => [plain(w), n] as [string, number])),
);
/** "Sadhe saat hazaar" is 7,500; "sava do sau" is 225; "paune do" is 1.75. */
const SHIFTS = new Map<string, number>(
  ([['saadhe', 0.5], ['sadhe', 0.5], ['साढे', 0.5], ['sava', 0.25], ['सवा', 0.25], ['paune', -0.25], ['पौने', -0.25]] as const).map(
    ([w, n]) => [plain(w), n],
  ),
);
const HALVES = new Map<string, number>(
  ([['dedh', 1.5], ['डेढ', 1.5], ['dhai', 2.5], ['dhaai', 2.5], ['ढाई', 2.5]] as const).map(([w, n]) => [plain(w), n]),
);

/** Punctuation is kept as a token because it ends a figure: "2 lakh, 3 sau". */
const TOKEN = /\d+(?:,\d+)*(?:\.\d+)?|[a-z]+|[\u0900-\u0963\u0970-\u097f]+|[,;:.।!?/]/g;

export function figuresIn(text: string): number[] {
  const tokens = plain(text)
    .replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x0966))
    .match(TOKEN) ?? [];
  const out: number[] = [];
  let total = 0;
  let part: number | null = null;
  let shift = 0;
  let last = Infinity;
  let afterHundred = false;

  const flush = () => {
    if (part !== null || total > 0) out.push(Math.round((total + (part ?? 0)) * 100) / 100);
    total = 0;
    part = null;
    shift = 0;
    last = Infinity;
  };

  for (const token of tokens) {
    const digits = /^\d/.test(token) ? Number(token.replace(/,/g, '')) : undefined;
    const unit = digits ?? HALVES.get(token) ?? UNITS.get(token);
    const scale = SCALES.get(token);
    // "Two hundred and fifty", "do sau pachas".
    if (afterHundred && unit !== undefined && unit > 0 && unit < 100) {
      part = part! + unit;
      afterHundred = false;
      continue;
    }
    if (token !== 'and') afterHundred = false;
    if (SHIFTS.has(token)) {
      flush();
      shift = SHIFTS.get(token)!;
    } else if (unit !== undefined) {
      // "Twenty five" joins up; "16 300" and "sixteen three" are two figures.
      const joins = digits === undefined && part !== null && part >= 20 && part < 100 && part % 10 === 0 && unit > 0 && unit < 10;
      if (joins) part = part! + unit;
      else {
        if (part !== null || (digits !== undefined && total > 0 && digits >= last)) flush();
        const held = shift;
        part = unit + held;
        shift = 0;
      }
    } else if (scale !== undefined && (part !== null || total > 0)) {
      if (scale === 100) {
        part = (part ?? 1) * 100;
        afterHundred = Number.isInteger(part / 100);
      } else {
        total += (part ?? 1) * scale;
        part = null;
        last = scale;
      }
    } else if (token !== 'and') {
      flush();
    }
  }
  flush();
  return out;
}
