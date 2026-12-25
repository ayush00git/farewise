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
/** Roman spellings of the Hindi numbers, by value. A few spellings each; `sound` evens out the rest. */
const ROMAN_HINDI = `1 ek|2 do|3 teen|4 chaar|5 paanch|6 chhe chhah|7 saat|8 aath|9 nau|10 das dus|11 gyarah gyara|12 barah bara|13 terah tera
14 chaudah chauda|15 pandrah pandra|16 solah sola|17 satrah satra|18 atharah athara|19 unnis|20 bees|21 ikkis|22 baees bais|23 teis|24 chaubis
25 pachchis pachees|26 chhabbis|27 sattais|28 atthais|29 untis unatis unattis|30 tees|31 ikattis iktis|32 battis|33 taintis tentis|34 chauntis
35 paintis pentis|36 chhattis|37 saintis sentis|38 adtis artis|39 untalis unchalis|40 chalis|41 iktalis|42 bayalis byalis|43 taintalis tentalis
44 chavalis chauvalis|45 paintalis pentalis|46 chhiyalis|47 saintalis sentalis|48 adtalis artalis|49 unchas|50 pachas|51 ikyavan ikavan
52 bavan|53 tirpan tirepan|54 chauvan|55 pachpan|56 chhappan|57 sattavan|58 atthavan|59 unsath|61 iksath|62 basath|63 tirsath tiresath|64 chausath
65 painsath pensath|66 chhiyasath|67 sadsath sarsath|68 adsath arsath|69 unhattar unahattar|70 sattar|71 ikhattar ikahattar|72 bahattar|73 tihattar
74 chauhattar|75 pachhattar pichhattar pachahattar|76 chhihattar chhiyattar|77 satattar satahattar sathattar|78 athattar athahattar|79 unasi unyasi|80 assi
81 ikyasi|82 bayasi byasi|83 tirasi|84 chaurasi|85 pachasi pichasi|86 chhiyasi|87 sattasi|88 atthasi|89 navasi|90 nabbe|91 ikyanve ikyanave
92 banve bayanve|93 tiranve tiranave|94 chauranve chauranave|95 pachanve pichanve panchanve pachanave|96 chhiyanve chhiyanave|97 sattanve sattanave
98 atthanve anthanve atthanave|99 ninyanve ninyanave ninanve`;
/** Spelling by ear: "pachaas", "pachas" and "pachass" are one word. */
const sound = (w: string) =>
  w.replace(/w/g, 'v').replace(/ee/g, 'i').replace(/(.)\1+/g, '$1').replace(/chh/g, 'ch').replace(/th(?=h)/g, '').replace(/tth/g, 'th');
const BY_EAR = new Map<string, number>();
for (const entry of ROMAN_HINDI.split(/[|\n]/)) {
  const [n, ...words] = entry.trim().split(' ');
  for (const w of words) BY_EAR.set(sound(w), Number(n));
}
/** "Saath" is also "with", so it is 60 only straight after "sau" or "hazaar". */
const SIXTY = 'sath';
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
const RUPEES = /^(?:rupees?|rupa?y[ae]|rs|रुपय[ाे]|रुपए)$/;
const PAISE = /^(?:paise|paisa|पैस[ाे])$/;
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
  let openTens = false;
  /** How many figures were out when "rupaye" was said, to join "22 rupaye 50 paise". */
  let rupeesAt = -1;

  const flush = () => {
    if (part !== null || total > 0) out.push(Math.round((total + (part ?? 0)) * 100) / 100);
    total = 0;
    part = null;
    shift = 0;
    last = Infinity;
  };

  for (const [i, token] of tokens.entries()) {
    const digits = /^\d/.test(token) ? Number(token.replace(/,/g, '')) : undefined;
    const next = tokens[i + 1];
    const sixty: boolean = sound(token) === SIXTY && (afterHundred || (total > 0 && part === null)) && !/^(?:mein|me|hi|में|ही)$/.test(next ?? '');
    const unit: number | undefined = digits ?? HALVES.get(token) ?? UNITS.get(token) ?? (sixty ? 60 : BY_EAR.get(sound(token)));
    const scale = SCALES.get(token);
    // "Two hundred and fifty", "do sau pachas".
    if (afterHundred && unit !== undefined && unit > 0 && unit < 100) {
      part = part! + unit;
      afterHundred = false;
      openTens = digits === undefined && unit >= 20 && unit % 10 === 0;
      continue;
    }
    if (token !== 'and') afterHundred = false;
    // "Four hundred and eighty | five".
    if (openTens && digits === undefined && unit !== undefined && unit > 0 && unit < 10) {
      part = part! + unit;
      openTens = false;
      continue;
    }
    openTens = false;
    if (SHIFTS.has(token)) {
      flush();
      shift = SHIFTS.get(token)!;
    } else if (unit !== undefined) {
      // "Twenty five" joins up; "16 300" and "sixteen three" are two figures.
      // "Twelve thousand eight fifty" is 12,850.
      if (digits === undefined && last === 1000 && part !== null && part >= 1 && part < 10 && Number.isInteger(part) && unit >= 10 && unit < 100) {
        part = part * 100 + unit;
        openTens = unit >= 20 && unit % 10 === 0;
        continue;
      }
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
      if (RUPEES.test(token)) rupeesAt = out.length;
      else if (/[,;:.।!?/]/.test(token)) rupeesAt = -1;
      else if (PAISE.test(token) && rupeesAt === out.length - 1 && rupeesAt > 0 && out.at(-1)! < 100) out.push(out.splice(-2, 2).reduce((r, p) => r + p / 100));
    }
  }
  flush();
  return out;
}
