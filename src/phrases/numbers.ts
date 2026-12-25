import type { Lang } from '../contract';

// Use the Indian scale in both languages. Hindi numbers below 100 are irregular.
const hindi = [
  'शून्य एक दो तीन चार पाँच छह सात आठ नौ',
  'दस ग्यारह बारह तेरह चौदह पंद्रह सोलह सत्रह अठारह उन्नीस',
  'बीस इक्कीस बाईस तेईस चौबीस पच्चीस छब्बीस सत्ताईस अट्ठाईस उनतीस',
  'तीस इकतीस बत्तीस तैंतीस चौंतीस पैंतीस छत्तीस सैंतीस अड़तीस उनतालीस',
  'चालीस इकतालीस बयालीस तैंतालीस चवालीस पैंतालीस छियालीस सैंतालीस अड़तालीस उनचास',
  'पचास इक्यावन बावन तिरपन चौवन पचपन छप्पन सत्तावन अट्ठावन उनसठ',
  'साठ इकसठ बासठ तिरसठ चौंसठ पैंसठ छियासठ सड़सठ अड़सठ उनहत्तर',
  'सत्तर इकहत्तर बहत्तर तिहत्तर चौहत्तर पचहत्तर छिहत्तर सतहत्तर अठहत्तर उनासी',
  'अस्सी इक्यासी बयासी तिरासी चौरासी पचासी छियासी सत्तासी अट्ठासी नवासी',
  'नब्बे इक्यानवे बानवे तिरानवे चौरानवे पचानवे छियानवे सत्तानवे अट्ठानवे निन्यानवे',
].join(' ').split(' ');
const english = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
const tens = 'zero ten twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
const scales = [
  [10_000_000, 'crore', 'करोड़'],
  [100_000, 'lakh', 'लाख'],
  [1000, 'thousand', 'हज़ार'],
  [100, 'hundred', 'सौ'],
] as const;

function integer(n: number, lang: Lang): string {
  const hi = lang === 'hi-IN';
  if (!Number.isSafeInteger(n) || n < 0) throw new RangeError('Expected a non-negative integer');
  for (const [unit, enName, hiName] of scales) {
    if (n < unit) continue;
    const rest = n % unit;
    return integer(Math.floor(n / unit), lang) + ' ' + (hi ? hiName : enName) +
      (rest ? ' ' + integer(rest, lang) : '');
  }
  if (hi) return hindi[n]!;
  if (n < 20) return english[n]!;
  return tens[Math.floor(n / 10)]! + (n % 10 ? ' ' + english[n % 10]! : '');
}

export function km(n: number, lang: Lang): string {
  const hi = lang === 'hi-IN';
  const [whole, fraction] = String(n).split('.');
  let spoken = integer(Number(whole), lang);
  if (fraction) spoken += (hi ? ' दशमलव ' : ' point ') +
    [...fraction].map(digit => integer(Number(digit), lang)).join(' ');
  return spoken + (hi ? ' किलोमीटर' : n === 1 ? ' kilometre' : ' kilometres');
}

export function money(amount: number, lang: Lang): string {
  const hi = lang === 'hi-IN';
  const total = Math.round(amount * 100);
  const whole = Math.floor(total / 100);
  const rest = total % 100;
  const rupees = integer(whole, lang) + (hi ? whole === 1 ? ' रुपया' : ' रुपये' :
    whole === 1 ? ' rupee' : ' rupees');
  if (!rest) return rupees;
  const paise = integer(rest, lang) + (hi ? rest === 1 ? ' पैसा' : ' पैसे' :
    rest === 1 ? ' paisa' : ' paise');
  return whole ? rupees + (hi ? ' और ' : ' and ') + paise : paise;
}
