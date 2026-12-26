import type {
  Charge,
  ChargeField,
  Field,
  Pricing,
  TermPatch,
  UnderstandRequest,
  UnderstandResponse,
  ValueCheck,
  Word,
} from '@/contract';
import { figuresIn } from './figures';
import type { LabelledTerm, Per } from './labels';
import { CUSTOMER_PAYS, MAY_COVER_ALL, type Item, type Verdict, type Verdicts } from './second-look';

/**
 * Turns the model's labels into term patches, trusting none of them.
 * A label survives only if the driver's own words support it. Anything doubtful is
 * dropped or sent back as a question, because a missing term costs one question
 * and a wrong one costs the customer money.
 */

/** "Bata" is the driver's allowance, except in "nahi bata sakta" and "bata diya", where it means "tell". */
const DRIVER_ALLOWANCE = /driver|ड्राइवर|\bbhatt?a\b|\bbatta\b|(?<!\bnahi+n? )\bbata\b(?!\s+(?:nahi+n?\s+)?(?:sak|di|du|doo|de|do\b|raha|rahe|chuk|paa?[uy]))|भत्त|allowance|\bd\.?a\b/i;
const CHARGES: { prefix: Exclude<Item, 'everything_else' | 'return_trip'>; field: ChargeField; named: RegExp }[] = [
  { prefix: 'driver_allowance', field: 'driverAllowance', named: DRIVER_ALLOWANCE },
  { prefix: 'toll', field: 'tolls', named: /toll|टोल/i },
  { prefix: 'parking', field: 'parking', named: /parking|पार्किंग/i },
  { prefix: 'state_tax', field: 'stateTax', named: /state|border|permit|स्टेट|बॉर्डर|परमिट|(?<!gst )\btax\b|टैक्स/i },
  { prefix: 'night_charge', field: 'nightCharge', named: /night|raat|नाइट|रात/i },
  { prefix: 'gst', field: 'gst', named: /gst|जीएसटी/i },
];

const NO = '(?:nahi+n?|nai|नहीं|नही|no|not)';
const WORD_NO = new RegExp(`(?<![\\p{L}\\p{M}])${NO}(?![\\p{L}\\p{M}])`, 'iu');
const EVERYTHING =
  /sab ?ku(?:ch|chh)|सब ?कुछ|everything|all[- ]?in(?:clu\w*)?\b(?! all)|(?:kuch|कुछ|rupa?i?ya|रुपया|paisa|पैसा)\s*(?:bhi|भी)?\s*(?:extra|alag|अलग|एक्स्ट्रा|upar|ऊपर)\s*(?:se|से)?\s*(?:nahi|नहीं)|(?:no|nothing|zero) extra|(?:all|every) (?:other )?(?:costs?|charges?|expenses?)\b|n['’]t (?:\w+ ){0,3}pay (?:a thing|anything|any ?more)|(?:\bjo|जो)\s*(?:kuch|कुछ)?\s*(?:bhi|भी)\s*(?:hai|है|kharch|ख\u093c?र्च)|(?:har|हर)\s*(?:cheez|ch?iz|ची\u091c\u093c?|चीज़)/i;
const NOT_EXTRA = new RegExp(
  `(?:extra|alag|अलग|एक्स्ट्रा|upar|ऊपर)\\s*(?:se|से)?\\s*(?:(?:ka|ki|का|की|kuch|कुछ|koi|कोई|charge|चार्ज|pais[ae]|पैस[ाे]|kharcha|खर्चा|fee|tension|टेंशन|jhanjhat|झंझट|chakkar|चक्कर)\\s*){0,3}${NO}|(?:no|nothing) extra|\\byou\\b[^,.;।!?]{0,12}?n['’]t (?:\\w+ ){0,3}(?:pay|charge|cost)\\w* (?:\\w+ ){0,2}(?:extra|more)\\b`,
  'i',
);
const NOT_INCLUDED = new RegExp(
  `(?:includ\\w*|shamil|शामिल|इन्क्लूड\\w*|mila\\w*|मिला\\w*)\\s*(?:mein|में)?\\s*${NO}|not includ`,
  'i',
);
/** "Sab kuch nahi", "does not cover everything". */
const NOT_EVERYTHING = new RegExp(`(?:sab ?kuch|सब ?कुछ|everything|\\ball)\\s*(?:to|तो)?\\s*${NO}|${NO}\\s+(?:\\w+\\s+)?(?:cover|includ|everything|all\\b)|n['’]t\\s+(?:cover|includ)`, 'i');
/** Words that make a "no" good news: "ek bhi cheez alag nahi", "aur kuch nahi lunga". */
const NOTHING_MORE = /extra|alag|अलग|एक्स्ट्रा|hidden|upar|ऊपर|(?:aur|और)\s+(?:kuch|कुछ)|alawa|अलावा|ek bhi|एक भी|kisi|किसी|koi|कोई|pais[ae]|पैस[ाे]|nothing|\belse\b/i;
/** "Ek bhi cheez alag se charge nahi hogi": the whole sentence says there are no extras. */
const NO_MORE = new RegExp(`(?:ek bhi|एक भी|koi(?: bhi)?|कोई(?: भी)?|kisi|किसी|(?:aur|और) (?:kuch|कुछ))[^.।!?]{0,40}${NO}`, 'i');
const SAB = /\bsab\b|सब/i;
/** "Toll jod ke", "jod liya hai", "tax samet": already inside the price. */
const ADDED_IN = /(?:jod|jor|mila|मिला|जो(?:\u0921\u093c?|\u095c))\s*(?:ke|kar|li?y[ae]|diy[ae]|rakh[ae]|chuk[aei]|कर|के|लिय[ाे]|दिय[ाे]|रख[ाे]|चुक[ाेी]|du|doon|दूँ|दूं)(?![\p{L}\p{M}])|\bjud[aei] (?:hu[aei]|hai)|जु(?:\u0921\u093c?|\u095c)[ाेी] (?:हु|है)|samet|समेत|sahit|सहित|\bincluding\b/iu;
const SAMET = /samet|समेत|sahit|सहित/i;
/** "Toll chhod kar sab shamil": everything but the named ones. */
const EXCEPT = /except|chh?o(?:d|r)\s*(?:kar|ke)|छो(?:\u0921\u093c?|\u095c)\s*(?:कर|के)|(?:ke|के) (?:alawa|अलावा)|\bsiva|सिवा/i;
/** "I cover the rest", "baaki sab mera". */
const REST_IS_MINE = /\bI(?:['’]ll| will)? (?:cover|pay|handle|include) (?:all )?(?:the )?(?:rest|extras)\b|the rest (?:is|are) (?:included|covered|on me|mine)|(?:baa?ki|बाकी)\s*(?:sab|सब)\s*(?:kuch|कुछ)?\s*(?:mer[ae]|मेर[ाे]|main|मैं|included|shamil|शामिल)/i;
/** Without words like these, "everything included" is the model's idea and not the driver's. */
const SAYS_INCLUDED = /includ|shamil|शामिल|इन्क्लूड|\bincl\b|only extra|package|पैकेज|\bcover(?:ed|s)?\b(?! \d)|कवर|\bsaa?r[aei]\b|सार[ाेी]|\baa ?ga(?:ya|ye|yi)\b|आ ?ग(?:या|ए|ये|ई|यी)/i;
const saysAll = (words: string) =>
  [EVERYTHING, SAB, NOT_EXTRA, NO_MORE, NOTHING_AFTER, REST_IS_MINE, ADDED_IN, SAYS_INCLUDED].some((r) => r.test(words)) || OTHER_NO_ONCE.test(words);
/** The driver's next word turns the phrase round: "toll included | nahi hai". It must end the phrase, so "₹18/km, no minimum" is safe. */
const NO_AFTER = /^\s*(?:(?:mein|में|se|से|hai|है|bhi|भी)\s+)?(?:nahi+n?|नहीं|नही|not)\s*(?:hai|hain|है|हैं)?\s*(?:[,.;।!?₹\d]|$)/iu;
const NO_BEFORE = /(?:\bnot|n['’]t|\bnever)\s+(?:\p{L}+\s+){0,3}$/iu;
/** Denials about something else, removed before looking for a "no" that matters. */
const OTHER_NO = new RegExp(`(?:koi|कोई|no|any)?\\s*(?:minimum|मिनिमम)\\s*(?:km|kilomet\\w*|किलोमीटर)?\\s*${NO}|no minimum|\\bno (?:hidden|extra|additional|other|more|further)\\b(?:\\s+(?:extras?|charges?|costs?|fees?))?|\\bonly (?:\\w+ )?extras?\\b`, 'gi');
const OTHER_NO_ONCE = /\bno (?:hidden|extra|additional|other|more|further)\b/i;
/** "No night charge", "kuch nahi": there is nothing to pay. */
const NO_CHARGE = /\bno (?:\w+ ){0,2}(?:charge|allowance|tax|toll|parking|gst|fee)s?\b(?!\s+(?:is |are )?(?:not |also )?(?:includ|cover|in (?:the|this|that)))/i;
const NOTHING = /^(?:(?:kuch|कुछ)\s*(?:bhi|भी)?\s*(?:nahi+n?|नहीं)|nothing|zero|free|muft|मुफ़?्त)(?:\s*(?:hai|है|lagega|लगेगा))?$/i;
/** "Wo aap doge": the customer pays it, so it is extra. */
const YOU_PAY = /(?:aap|आप)(?:ko|को)?\s*(?:hi|ही)?\s*(?:do ?ge|de ?ge|denge|dena|bharo|bharna|दोगे|देंगे|देना|भरना)|\byou(?:['’]ll| will| have to| must)? pay/i;
const MONEY = /₹|\brs\b|rup[ae]|रुप[एय]/i;
/** "Not every day", "roz ka nahi": a unit the driver has ruled out. */
const NOT_UNIT = new RegExp(
  `\\b(?:not|no)\\s+(?:₹?\\s*[\\d,]+\\s*(?:rupees?\\s*)?)?(?:for |a |an |per |every |each |by )*(?:the )?(?:day|daily|night|km|kilomet\\w*|trip)s?|(?:per day|daily|डेली|har din|roz|हर दिन|प्रतिदिन|रोज़?|din|दिन|per night|raat|रात|per km)\\s*(?:ka|ke|ki|का|के|की)?\\s*(?:hisaab se|हिसाब से)?\\s*(?:${NO}|tho(?:d|r)i|थो(?:\u0921\u093c?|\u095c)ी)(?![\\p{L}\\p{M}])`,
  'giu',
);
/** "Baad mein batayenge", "book first": not an answer, whatever the model makes of it. */
const PUTS_OFF = /commit nahi|\bdecide\b|can['’]?t say|baad (?:mein|me)\b|बाद में|\blater\b|book (?:first|to ka)|pehle book|पहले बुक|dekh(?:te|enge|a jaye)|देखते|देखेंगे|देखा जाए|not sure|\bdepends\b|(?:bata|बता)(?:unga|yenge|enge|ऊँगा|ऊंगा|एँगे|एंगे|येंगे)/i;
/** "Pehle das hazaar bole the": an old price, said only for comparison. */
const PAST = /(?:pehle|पहले).{0,40}(?:bol|बोल|bata|बता|kah|कह|\btha|\bthe\b|था|थे)|\bearlier\b|\bpreviously\b|\bused to\b/i;
const FREE = /free|फ्री|muft|मुफ़?्त|includ|shamil|शामिल|जितना|jitna|only|sirf|सिर्फ|bas\b|बस/iu;
const FARE = /\bkul\b|कुल|kira+ya|किराया|भाड़ा|bhada|fare|total|टोटल|price|package|पैकेज|quote|daam|दाम|charge for|cost/i;
/** The driver is putting an earlier figure right, not offering a choice. */
const CORRECTS = new RegExp(`(?:^|[\\s,.।])${NO}(?=$|[\\s,.।])|sorry|actually|correction|matlab|मतलब|i mean|galat|गलत|galti|गलती|mistake|instead|rather`, 'iu');
const PERCENT = /%|per ?cent|प्रतिशत|फ़?ीसदी/i;
/** "7000 up to 400 km", "7000 mein 400 kilometre tak". */
const COVERS = /(?:up ?to|within|till)\s+([\d,]+)\s*(?:km|kilo)|([\d,]+)\s*(?:km|kilomet\w*|किलोमीटर|किमी)\s*(?:tak|तक)/i;
const EXTRA = /extra|alag|अलग|एक्स्ट्रा|as per actual|upar se|ऊपर से/i;
/** Words that settle by themselves whether a charge is inside the price. */
const ADDS = new RegExp(`${EXTRA.source}|\\bplus\\b|\\bfee\\b|surcharge`, 'i');
const DECIDES = [EXTRA, YOU_PAY, NOT_INCLUDED, NOT_EXTRA, NO_CHARGE, ADDED_IN, /includ|shamil|शामिल|इन्क्लूड|free|फ्री|muft|मुफ़?्त/i];
const ONE_SIDE = /one[- ]?side|one[- ]?way|(?:sirf|only|सिर्फ़?|केवल|bas|बस)\s*(?:jaa?ne|जाने|ek|एक|drop|the drop)|ek taraf|एक तरफ/i;
const BOTH_SIDES = /up[- ]?(?:and[- ])?down|both|dono|दोनों|(?:return|वापसी|wapsi|wapas\w*|वापस)\s*(?:ka|का|aane ka|आने का)?\s*(?:bhi|भी)|aa?na[- ]?jaa?na|आना[- ]?जाना/i;
const YES = /\b(?:haa?n|ha+|yes|yeah|ok|okay|done|pakka|sahi|theek|thik|bilkul|correct|right|final)\b|(?<![\p{L}\p{M}])(?:हाँ|हां|पक्का|ठीक|सही|बिल्कुल|बिलकुल|जी)(?![\p{L}\p{M}])/iu;
const NEGATIVE = new RegExp(`(?:^|[\\s,.।])${NO}(?:$|[\\s,.।])|lekin|लेकिन|\\bbut\\b|\\bpar\\b|(?:^|\\s)पर(?:\\s|$)`, 'i');

const UNIT: Record<Exclude<Per, 'not_said'>, RegExp> = {
  km: /\bkm\b|\/km|kilo ?met|किलोमीटर|किमी/i,
  day: /\bdin\b|\bday|daily|डेली|\broz|दिन|रोज/i,
  night: /night|raat|रात|नाइट/i,
  trip: /trip|\bkul\b|कुल|poor[aei]|pure|total|ek (?:hi )?baar|once|one[- ]?time|booking|journey|safar|पूरे|पूरा|पूरी|ट्रिप|टोटल|एक (?:ही )?बार|बुकिंग|सफ़?र/i,
};

/** "Lump sum for all three days", "chaaron din ka jod ke": the word "day" is there, but the figure is for the trip. */
const ALL_DAYS =
  /\ball (?:of )?(?:the )?(?:\w+ )?(?:days|nights)|(?:whole|entire) (?:\w+ )?(?:days|nights)|(?:dono|teeno|tino|chaa?ro|paa?ncho|sabhi|दोनों|तीनों|चारों|पाँचों|पांचों|सभी)n?\s+(?:din|raat|दिन|रात)|(?:\w+\s+)?(?:din|raat|दिन|रात)\s*(?:ka|ke|ki|का|के|की)?\s*(?:i(?:k|kk)att?h[aei]|इकट्ठ[ाेी])|lump ?sum|i(?:k|kk)att?h[aei]|इकट्ठ[ाेी]|ek ?mu(?:sh|s)h?t|एक ?मुश्त|(?:dono|both|दोनों)\s*(?:taraf|side|way|तरफ़?|ओर)s?|aa?na[- ]?jaa?na|आना[- ]?जाना|up[- ](?:and[- ])?down/giu;
/** "Roz" and "per km" settle the unit by themselves. A bare "day" may only be counting days. */
const PER = '(?:\\bper|\\bevery|\\beach|\\ba|\\bhar|\\bprati|\\bpar|\\/|हर|पर|प्रति)\\s*';
const EACH = {
  day: new RegExp(`daily|डेली|\\broz|रोज|${PER}(?:day|din|डे|दिन)|(?:\\bek|एक)\\s*(?:din|दिन)`, 'i'),
  night: new RegExp(`${PER}(?:night|raat|नाइट|रात)`, 'i'),
  km: new RegExp(`${PER}(?:km|kilo|किलो|किमी)`, 'i'),
};
/** "The entire 350 km trip" is a distance and "night halt" a name. Neither is a unit. */
const NOT_A_UNIT = /(?<!₹\s*|\brs\.?\s*|[\d.,])\d[\d,.]*\s*(?:km|kilomet\w*|किलोमीटर|किमी)|(?:night|raat|नाइट|रात)\s*(?:ka|ke|का|के|mein|में)?\s*(?:halt|charge|stay|driving|rukn\w*|हॉल्ट|चार्ज|रुकन[ाे])/giu;
/** "Either ₹18 a km or ₹9,000 flat": two offers, not one price. */
const EITHER = /\bor\b|\bya\b|(?<![\p{L}\p{M}])या(?![\p{L}\p{M}])|warna|वरना|nahi to\b|नहीं तो|otherwise|alternatively|\boptions?\b/iu;
/** "Uske baad kuch nahi", "iske upar ek rupaya bhi nahi". */
const NOTHING_AFTER =
  /(?:(?:uske|iske|उसके|इसके)\s*(?:baad|upar|alawa|बाद|ऊपर|अलावा)|baa?ki|बाकी)\s*(?:se|to|से|तो)?\s*(?:aur|और)?\s*(?:ek|एक)?\s*(?:kuch|कुछ|rupa?i?ya|रुपया|paisa|पैसा)\s*(?:bhi|भी)?\s*(?:nahi+n?|नहीं)(?:\s*(?:hai|hain|hoga|lagega|lagta|dena|lena|padega|lunga|lenge|है|हैं|होगा|लगेगा|लगता|देना|लेना|पड़ेगा|लूँगा|लेंगे))*\s*(?:[,.;।!?]|$)/i;
/** "The rest", "nothing else": everything but what has been named, now or earlier. */
const THE_REST = /\brest\b|after that|remaining|\bother\b|\belse\b|baa?ki|बाकी|bach[ae]|बच[ाे]|(?:aur|और)\s+(?:kuch|कुछ)|alawa|अलावा|(?:uske|उसके|iske|इसके) (?:baad|बाद|upar|ऊपर)/iu;
/** "No extra charges" leaves an earlier toll alone, unless it comes with a final price. */
const NO_EXTRA = /\bno (?:further|more|extra|additional)\b|nothing (?:extra|more)/i;
/**
 * Asked about the toll, "included in the package" and "extra nahi hai" settle the toll. Only words such as "all",
 * "nothing extra" or "the rest" reach the other charges. "Whole" and "package" say where it is included, not what.
 */
const JUST_ONE = /\b(?:only|just) (?:that|this|it)\b|\bthat one\b|\b(?:sirf|bas|keval) (?:wo|woh|wahi|vahi|yahi|ye|yeh)\b|(?:सिर्फ़?|बस|केवल) (?:वो|वह|वही|यही|ये|यह)(?![\p{L}\p{M}])|\b(?:is|us)k[aei] (?:saa?r|poo?r)[aei]\b|(?:इस|उस)क[ाेी] (?:सार|पूर)[ाेी]/iu;
const STRETCHES = [EVERYTHING, SAB, NOTHING_AFTER, REST_IS_MINE, THE_REST, NO_EXTRA, /\bsaa?r[aei]\b|सार[ाेी]|(?<!\bat )\ball\b|\bevery|(?:extra|alag|अलग|एक्स्ट्रा|upar|ऊपर)\s*(?:se|से)?\s*(?:kuch|कुछ|koi|कोई)/i];
const stretches = (words: string) => !JUST_ONE.test(words) && (STRETCHES.some((r) => r.test(words)) || (NO_MORE.test(words) && /extra|alag|अलग|एक्स्ट्रा|upar|ऊपर|hidden/i.test(words)));
/** Small words that can sit beside "extra" without naming anything. */
const FILLER = new Set(
  ('extra alag alag-se separate separately upar ऊपर अलग एक्स्ट्रा se से bas बस only just and aur और bhi भी hai hain है हैं he hoga honge होगा होंगे lagega lagenge lagta lagti lagte लगेगा लगेंगे लगता लगती ' +
    'dena padega padenge denge देना पड़ेगा पड़ेंगे देंगे lenge lunga लेंगे लूँगा wo woh vo yeh ye jo वो यह ये जो to toh na ji तो ना न जी sir madam bhaiya saab सर मैडम भैया साहब aap aapko aapka आप आपको आपका ' +
    'you your we i have pay will be is are it its that this the a an on top of for to charge charges charged चार्ज rupaye rupees rs रुपये रुपए per day night km trip roz daily har din raat रोज़ रोज हर दिन रात ka ke ki का के की ' +
    'actual actuals as mein me में ek एक total kul कुल poori poore पूरी पूरे ट्रिप kharcha खर्चा paisa पैसा dekh lena').split(' ').map((w) => w.normalize('NFC')),
);
function clauses(text: string): string[] {
  const parts = text.split(/([,.](?!\d)|[;।!?\n]|\s(?:and|aur|और|plus|but|lekin|लेकिन)\s)/i);
  const out = [parts[0]!];
  for (let i = 1; i < parts.length; i += 2) {
    const [mark, next] = [parts[i]!, parts[i + 1]!];
    const last = out.at(-1)!.trim().split(/\s+/).at(-1) ?? '';
    // "Two hundred and fifty" stays in one piece.
    if (/\sand\s/i.test(mark) && (figuresIn(last).length || /hundred|thousand/i.test(last)) && figuresIn(next.trim().split(/\s+/)[0] ?? '').length) out.push(out.pop()! + mark + next);
    else out.push(next);
  }
  return out;
}
const sentences = (text: string) => text.split(/[.](?!\d)|[।!?\n]/);
/** The driver is putting himself right, so what he says now replaces what he said before. */
const TAKES_BACK = /sorry|actually|correction|galti|गलती|mistake/i;
/** The empty drive back. */
const RETURNS = /return|wapsi|wapas|वापसी|वापस|khali|खाली|empty/i;
/** Words that make a figure money still owed. "₹500 advance" and "₹100 notes" are not. */
const OWED = /charge|चार्ज|extra|alag|अलग|एक्स्ट्रा|\bplus\b|\bfees?\b|khar?ch|ख\u093c?र्च|\btax|lag(?:ega|enge|ta)|लग(?:ेगा|ेंगे|ता)|dena|देना|payable|separate|on top/i;
/** Figures that are not a charge: already counted, or money that only changes hands. */
const COUNTED_IN = /includ|shamil|शामिल|part of/i;
const HARMLESS = /advance|एडवांस|discount|डिस्काउंट|deposit|token|refund|\bnotes?\b/i;
const ON_TOP = /extra|alag|अलग|एक्स्ट्रा|separate|on top|payable/i;
/** "Final total 8,200" is the whole fare. "8,000 is just the car fare" is not. */
const TOTAL = /\bfinal\b|फाइनल|\btotal\b|टोटल|\bkul\b|कुल/i;
const BASE = /\bbase\b|\bfare\b|for the (?:car|cab|ride)|(?:gaa?di|gaadi|गाड़ी) (?:ka|का)|kira+ya|किराया/i;
const WHOLE_FARE = /(?:total|final|full|\bkul|poora|टोटल|फाइनल|कुल|पूरा)\s+(?:fare|kira+ya|किराया)/gi;
/** "Final without the hill fee", "final, before toll": something is still to be added. */
const LEAVES_OUT = /\bwithout\b|\bbefore\b|\bexcept|\bexclu|\bbina\b|बिना|\bplus\b|\bminus\b|chh?od|छो(?:\u0921\u093c?|\u095c)|alawa|अलावा|\bapart\b|\bbesides?\b|\bbeyond\b|not (?:incl|count)|extra|alag|अलग|एक्स्ट्रा|\bon top\b|separate|hata ?k|हटा ?क/i;
/** These leave earlier extras standing: "the rest is included", "nothing beyond what I mentioned". */
const REST_ONLY = /\brest\b|baa?ki|बाकी|remaining|bach[ae]|बच[ाे]|everything else|beyond|mentioned|already/i;
/** "₹9,000 instead of ₹18/km", "₹18/km ki jagah ₹9,000": where a price still counts, or -1. */
function lastStanding(text: string, words: string): number {
  let last = -1;
  for (let i = text.indexOf(words); i >= 0; i = text.indexOf(words, i + 1)) {
    const replaced = /(?:instead of|rather than|in place of)\s+$/i.test(text.slice(0, i)) || /^\s*(?:(?:flat|wala|वाला)\s+)?(?:ki jagah|ke badle|ke bajay|की जगह|के बदले|के बजाय)/i.test(text.slice(i + words.length));
    if (!replaced) last = i;
  }
  return last;
}
/** A charge by name, even one we have no field for. */
const EXPENSE = /charge|चार्ज|\bfees?\b|\btax|khar?ch|ख\u093c?र्च/i;
/** "No discount on the hill fee" does not waive the fee. */
const NO_DISCOUNT = /\bno (?:discount|refund|concession)s?\b/gi;
/** "After 10 pm", "12 hour trip", "dus baje", "NH 48": figures that are not money. */
const NOT_MONEY = /(\S+?)\s*(?:[ap]\.?m\b|baje|बजे|o['’]clock|hours?\b|hrs?\b|ghant[ae]|घंट[ाे]|min(?:ute)?s?\b|मिनट|din\b|days?\b|दिन|nights?\b|raat\b|रात|seater|सीटर|log\b|people|tarikh|तारीख)|\b(?:nh|sh|route|sector|highway|gate|room|terminal|platform|call|number)[- ]?\d+/giu;

/** Only these words can mean "you pay for what you drive". */
const ABOUT_MINIMUM = /minimum|\bmin\b|मिनिमम|न्यूनतम|kam se kam|कम से कम|jitn[aei]|जितन[ाेी]|utn[aei]|उतन[ाेी]|actual|limit|लिमिट|only (?:for )?(?:the )?(?:km|kilomet)/i;

/** Outside these limits a figure is more likely misheard than meant. */
const PLAUSIBLE = {
  rate: [5, 80],
  flat: [300, 150_000],
  minKm: [0, 1000],
  charge: [0, 10_000],
} as const;

const squash = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFC')
    // "8,900" is one word, or a quote of "900" would seem to match it.
    .replace(/(\d),(?=\d)/g, '$1')
    .replace(/(\d)\.(?=\d)/g, '$1·')
    .replace(/[\s।.,!?;:'"“”‘’₹/()-]+/g, ' ')
    .trim();

/**
 * The driver's own words behind a label, or null. The model sometimes changes the script or
 * spelling of one word in a long quote, so a near match gives back what was really said.
 */
function ground(words: string, text: string): string | null {
  const wanted = squash(words);
  if (!wanted) return null;
  const all = squash(text);
  const cutsFigure = (i: number) => /^\d.*/.test(wanted) && /[\d·]/.test(all[i - 1] ?? '') || /\d$/.test(wanted) && /[\d·]/.test(all[i + wanted.length] ?? '');
  for (let i = all.indexOf(wanted); i >= 0; i = all.indexOf(wanted, i + 1)) if (!cutsFigure(i)) return words;
  const target = wanted.split(' ');
  const said = text.split(/\s+/).filter((w) => squash(w));
  if (target.length < 4) return null;
  for (let i = 0; i + target.length <= said.length; i++) {
    const window = said.slice(i, i + target.length);
    const differs = window.filter((w, j) => squash(w) !== target[j]);
    // A changed "not" or a changed figure is a different statement, not a spelling.
    if (differs.length <= target.length * 0.2 && !differs.some((w) => WORD_NO.test(w) || /n['’]t\b/i.test(w) || figuresIn(w).length)) return window.join(' ');
  }
  return null;
}

/** What surrounds the quoted words, to catch a "nahi" the model left out of its quote. */
function around(text: string, words: string): { negated: boolean; cancelled: boolean } {
  const at = text.toLowerCase().indexOf(words.trim().toLowerCase());
  if (at < 0) return { negated: false, cancelled: false };
  const after = text.slice(at + words.trim().length);
  return { negated: NO_AFTER.test(after) || NO_BEFORE.test(text.slice(0, at)), cancelled: NO_AFTER.test(after) };
}

/** Figures that could be money or distance. The "ek" in "ek baar" is not one. */
const amountsIn = (text: string) => figuresIn(text).filter((n) => n >= 10);
/** Figures that can only be money: used where the model gave no figure and we look for one ourselves. */
const moneyIn = (text: string) => figuresIn(text.replace(NOT_A_UNIT, ' ').replace(NOT_MONEY, (m, n?: string) => (n === undefined || (figuresIn(n)[0] ?? 0) <= 60 ? ' ' : m))).filter((n) => n >= 50 || (n >= 10 && MONEY.test(text)));

const within = (n: number, [min, max]: readonly [number, number]) => n >= min && n <= max;

function locate(evidence: string, words: Word[] | undefined): { start?: number; end?: number } {
  if (!words?.length) return {};
  const target = squash(evidence).split(' ').filter(Boolean);
  const said = words.map((w) => squash(w.text));
  for (let i = 0; i < said.length; i++) {
    let joined = '';
    for (let j = i; j < said.length; j++) {
      joined = squash(`${joined} ${said[j]}`);
      if (joined === target.join(' ')) return { start: words[i]!.start, end: words[j]!.end };
      if (joined.length > evidence.length + 8) break;
    }
  }
  return {};
}

/** `doubts` lists what these rules could not settle. Call again with the second look's verdicts to settle it. */
export function toPatches(terms: LabelledTerm[], req: UnderstandRequest, verdicts: Verdicts = {}): UnderstandResponse & { doubts: Item[] } {
  const { question } = req;
  const text = req.text.normalize('NFC');
  const said = squash(text);
  const found = new Map<Field, TermPatch>();
  const checks: ValueCheck[] = [];
  const doubts = new Set<Item>();
  const secondLook = (item: Item): Verdict | undefined => {
    doubts.add(item);
    return verdicts[item];
  };

  const asked = question?.kind === 'ask' ? question : undefined;
  const askedCharge = CHARGES.find((c) => c.field === asked?.question);
  const supported = terms.flatMap((t): LabelledTerm[] => {
    const words = ground(t.words.normalize('NFC'), text);
    // "I won't say" needs no exact quote: at worst one question is skipped.
    if (words === null) return t.label === 'refuses_to_answer' && asked ? [{ ...t, words: text.trim() }] : [];
    // "GST is 870 for the booking" is the GST, even when labelled as the price.
    if (t.label === 'flat_price' && t.number !== null && t.number <= 3000 && !/kira+ya|किराया|fare|package|पैकेज|gaa?di|गाड़ी|\bcar\b|\bcab\b/i.test(words)) {
      const named = CHARGES.filter((c) => c.named.test(words));
      const about = named.length === 1 && !saysAll(words) && !/\bwith\b|saath|साथ/i.test(words) ? named[0] : named.length || TAKES_BACK.test(text) || terms.some((x) => x !== t && !(askedCharge && x.label === `${askedCharge.prefix}_extra_amount` && x.number === t.number)) ? undefined : askedCharge;
      if (about) return [{ ...t, words, label: `${about.prefix}_extra_amount` }];
    }
    return [{ ...t, words }];
  });

  const evidence = (t: LabelledTerm) => ({ evidenceText: t.words.trim(), ...locate(t.words, req.words) });

  const put = (patch: TermPatch) => {
    found.set(patch.field, patch);
  };

  const names = (x = '') => CHARGES.some((c) => c.named.test(x));
  /** A new price was given but could not be read, so the old one may not stand either. */
  let lostPrice = false;
  /** Puts the patch, or holds it back until the driver confirms the figure. */
  const putFigure = (patch: TermPatch, amount: number, plausible: boolean, t: LabelledTerm) => {
    // The 2 in "do din ka" is not a rival for an amount.
    const own = amountsIn(t.words);
    const heard =
      figuresIn(t.words).includes(amount) ||
      // "Eight thousand, nine hundred": the comma split one figure in two.
      own.some((f, i) => f % 1000 === 0 && own[i + 1]! < 1000 && f + own[i + 1]! === amount) ||
      // Figures elsewhere in the message only count when the quoted words hold none.
      (own.length === 0 && figuresIn(text).includes(amount)) ||
      (question !== undefined && 'amount' in question && question.amount === amount);
    // "18 nahi, 16": a figure taken back in the next word is not the price.
    if (around(text, t.words).cancelled) return;
    if (heard && plausible) return put(patch);
    // Digits were spoken, but not these ones: the model made the figure up.
    // "Saadhe aath mein" for 8,500 is common shorthand, so that is read back instead.
    // So is a figure that differs only in its last part, which may be a number word we do not know.
    const nearly = own.some((f) => (patch.field === 'pricing' && f < 100 && f * 1000 === amount) || (f >= 100 && f % 100 === 0 && amount > f && amount < f + 100));
    // "Twenty thousand five hundred plus driver bata, 535" is not 20,535.
    const large = own.filter((f) => f >= 1000);
    if (patch.field === 'pricing' && 'value' in patch && patch.value.kind === 'flat' && !heard && plausible && large.length === 1 && own.length > 1 && names(t.words)) {
      return put({ ...patch, value: { ...patch.value, amount: large[0]! } });
    }
    if (!heard && own.length > 0 && !nearly) {
      // The charge itself was mentioned, so it must not disappear with the figure.
      if (patch.field === 'pricing') lostPrice = true;
      else if (CHARGES.some((c) => c.field === patch.field)) put({ field: patch.field, value: { kind: 'extra_unstated' }, evidenceText: patch.evidenceText } as TermPatch);
      return;
    }
    checks.push({ kind: 'check_value', quote: req.quote, field: patch.field, amount, patch });
  };

  /** The unit in some words: null if there is none, "unclear" if they can be read two ways. */
  const unitIn = <U extends keyof typeof UNIT>(words: string, told: Per | undefined, units: U[]): U | 'unclear' | null => {
    const where = words.replace(NOT_UNIT, ' ').replace(NOT_A_UNIT, ' ');
    const rest = where.replace(ALL_DAYS, ' ');
    const each = units.find((u) => u !== 'trip' && EACH[u as keyof typeof EACH].test(rest));
    if (each) return each;
    const found = units.filter((u) => UNIT[u].test(rest) || (u === 'trip' && rest !== where));
    if (found.length > 1) return found.find((u) => u === told) ?? 'unclear';
    const [unit] = found;
    // The model may add nothing here, but a different reading by it is a reason to ask.
    return unit === undefined ? null : unit === 'trip' || !told || told === 'not_said' || told === unit ? unit : 'unclear';
  };

  /** The message without the parts about other charges. */
  const about = (c?: (typeof CHARGES)[number]) => clauses(text).filter((x) => c?.named.test(x) || !names(x)).join(', ');

  /** The unit beside a figure. Elsewhere in the message it counts only where no other term claims it. */
  const spokenUnit = <U extends keyof typeof UNIT>(t: LabelledTerm, units: U[], alone: boolean) => {
    const own = unitIn(t.words, t.per, units);
    if (own !== null || !alone) return own;
    const others = supported.filter((x) => x !== t && x.number !== null && !x.words.includes(t.words));
    const c = CHARGES.find((x) => t.label.startsWith(x.prefix));
    return unitIn(others.reduce((rest, x) => rest.replace(x.words, ' '), about(c)), t.per, units);
  };

  const putMinimum = (km: number, t: LabelledTerm) => {
    // "300, poori trip ka": in a reply to this very question the unit may sit apart from the figure.
    const unit = spokenUnit(t, ['day', 'trip'], supported.length <= 1 || asked?.question === 'minKm');
    const per = unit === 'unclear' ? null : unit;
    const patch: TermPatch = { field: 'minKm', value: { km, per: per ?? 'day' }, ...evidence(t) };
    // Per day is the trade norm, but over several days a wrong guess could flip the winner: ask.
    if (!per && (req.days ?? 1) > 1) checks.push({ kind: 'check_value', quote: req.quote, field: 'minKm', amount: km, patch });
    else putFigure(patch, km, within(km, [0, PLAUSIBLE.minKm[1] * (per === 'trip' ? (req.days ?? 1) : 1)]), t);
  };

  const unitOf = (t: LabelledTerm, fallback: 'unclear' | 'night'): Extract<Charge, { kind: 'amount' }>['per'] =>
    // With one figure in the whole message, a unit anywhere belongs to it.
    spokenUnit(t, ['day', 'night', 'km', 'trip'], supported.length <= 1 || new Set(amountsIn(text)).size === 1) ?? fallback;

  // A yes to "Rs 1 crore per km, really?" releases the figure that was held back.
  const released = question?.kind === 'check_value' && YES.test(text) && !NEGATIVE.test(text) && !amountsIn(text).length ? question.patch : undefined;
  // A bare "haan" says nothing else. A longer reply may add a term of its own.
  if (released && said.split(' ').length <= 3 && ![EXTRA, RETURNS, ONE_SIDE, ABOUT_MINIMUM].some((r) => r.test(text)) && !names(text)) return { patches: [released], checks: [], offTopic: false, doubts: [] };

  const flat: { amount?: LabelledTerm; km?: number; perKm?: number; unsure?: boolean } = {};
  let refused = false;
  let agreed: LabelledTerm | undefined;
  /** "Wapsi ka na, wo main abhi nahi bataunga" comes back both as "not charged" and as a refusal. The refusal counts. */
  const dodged = (field: Field, t: LabelledTerm) =>
    asked?.question === field && supported.some((r) => r.label === 'refuses_to_answer' && (r.words === t.words || !CHARGES.some((c) => c.field !== field && c.named.test(r.words))));
  /** The driver named an extra that fits none of our charges. */
  let unplaced = false;
  /** Charges that were mentioned but left open, so "the rest is included" does not cover them. */
  const undecided = new Set<Field>(CHARGES.filter((c) => clauses(text).some((x) => c.named.test(x) && PUTS_OFF.test(x))).map((c) => c.field));

  // "Pehle 20 kaha tha, ab 19": the figure after the old one is the new price.
  const isOld = (t: LabelledTerm) => {
    const own = figuresIn(t.words);
    return PAST.test(t.words) && !(own.length > 1 && own.at(-1) === t.number);
  };

  // Two prices in one breath, "11,800 or 15,600", is a choice, not a quote. Neither may be used.
  const prices = supported.filter((t) => (t.label === 'flat_price' || t.label === 'rate_per_km') && t.number !== null && !isOld(t) && !around(text, t.words).cancelled);
  const rates = prices.filter((t) => t.label === 'rate_per_km');
  const mixed = rates.length > 0 && rates.length < prices.length;
  // Only a "no" or "sorry" said between the prices corrects one of them.
  const from = Math.min(...prices.map((t) => text.indexOf(t.words)));
  const upTo = Math.max(...prices.map((t) => text.indexOf(t.words) + t.words.length));
  const between = text.slice(Math.max(0, from), upTo).replace(OTHER_NO, ' ');
  const choice = new Set(prices.map((t) => `${t.label}${t.number}`)).size > 1 && !CORRECTS.test(between) && (!mixed || EITHER.test(between));
  // "₹9,000 flat, sorry, make that ₹18/km": the later one stands, whatever order the labels came in.
  if (mixed && !choice && CORRECTS.test(between)) {
    const last = prices.reduce((x, y) => (lastStanding(text, y.words) > lastStanding(text, x.words) ? y : x));
    prices.splice(0, prices.length, last);
  }
  // "Seven thousand, er, nine hundred, yes, seven thousand nine hundred" is one price.
  const sum = prices.reduce((n, t) => n + t.number!, 0);
  const spelledOut = choice && !rates.length && figuresIn(text).includes(sum) ? { ...prices[0]!, words: text.trim(), number: sum } : undefined;

  // "Small car 4,400, sedan 5,200. You booked the sedan, so yours is 5,200."
  const chosen = choice ? supported.find((t) => (t.label === 'agrees_to_total' || t.label === 'everything_included') && figuresIn(t.words).includes(t.number ?? NaN) && text.indexOf(t.words) >= upTo && prices.some((p) => p.label === 'flat_price' && p.number === t.number)) : undefined;

  for (const t of supported) {
    const n = t.number;
    switch (t.label) {
      case 'rate_per_km':
        if (n !== null && prices.includes(t) && !choice) putFigure({ field: 'pricing', value: { kind: 'per_km', rate: n }, ...evidence(t) }, n, within(n, PLAUSIBLE.rate), t);
        break;
      case 'flat_price':
        if (prices.includes(t) && !choice) flat.amount = t;
        break;
      case 'flat_covers_km':
        if (n !== null && figuresIn(text).includes(n)) flat.km = n;
        break;
      case 'flat_extra_per_km':
        if (n !== null && figuresIn(text).includes(n)) flat.perKm = n;
        break;
      case 'min_km':
        if (n !== null) putMinimum(n, t);
        break;
      case 'no_min_km':
        if (ABOUT_MINIMUM.test(t.words) || asked?.question === 'minKm') put({ field: 'minKm', value: { km: 0, per: 'trip' }, ...evidence(t) });
        break;
      case 'return_is_charged':
        // "Toll aana-jaana dono ka 815" is about the toll.
        if (askedCharge && supported.some((x) => x.label.startsWith(askedCharge.prefix) && x.words.includes(t.words))) break;
        if (PUTS_OFF.test(t.words) || dodged('returnBilled', t)) refused = true;
        // "For a one-way drop I bill the empty return too."
        else if (!ONE_SIDE.test(t.words) || BOTH_SIDES.test(t.words) || (RETURNS.test(t.words) && !WORD_NO.test(t.words))) put({ field: 'returnBilled', value: true, ...evidence(t) });
        break;
      case 'return_not_charged':
        if (PUTS_OFF.test(t.words) || dodged('returnBilled', t)) refused = true;
        else if (ONE_SIDE.test(t.words) || (!BOTH_SIDES.test(t.words) && (WORD_NO.test(text) || FREE.test(t.words)))) {
          put({ field: 'returnBilled', value: false, ...evidence(t) });
        } else {
          const verdict = secondLook('return_trip');
          if (verdict === 'included' || verdict === 'extra') put({ field: 'returnBilled', value: verdict === 'extra', ...evidence(t) });
        }
        break;
      case 'agrees_to_total':
        agreed = t;
        break;
      case 'refuses_to_answer':
        refused = true;
        break;
      case 'everything_included':
        break;
      default: {
        const labelled = CHARGES.find((x) => t.label.startsWith(x.prefix));
        if (!labelled || (REST_IS_MINE.test(t.words) && !labelled.named.test(t.words))) break;
        // The driver's words decide which charge it is: "border permit 920" is state tax even if labelled toll.
        const c = labelled.named.test(t.words)
          ? labelled
          : (CHARGES.find((x) => x.named.test(t.words)) ?? (labelled.named.test(text) || asked?.question === labelled.field ? labelled : undefined));
        if (!c) {
          // "300 kilometre har din" is no charge at all. "Hill charge 500 alag" is one we have no place for.
          if (EXTRA.test(t.words) && !NOT_EXTRA.test(t.words)) unplaced = true;
          break;
        }
        const kind = t.label.slice(labelled.prefix.length + 1);
        // "Teen din ka ikattha": he gave the unit. The amount is the one in our question, not the model's.
        const amount = kind === 'included' ? null : asked?.question === c.field && asked.amount !== undefined && !amountsIn(text).length ? asked.amount : kind === 'extra_amount' ? n : null;
        if (amount !== null && !PERCENT.test(t.words)) {
          const per = unitOf(t, c.field === 'nightCharge' ? 'night' : 'unclear');
          putFigure({ field: c.field, value: { kind: 'amount', amount, per }, ...evidence(t) }, amount, within(amount, PLAUSIBLE.charge), t);
          break;
        }
        if ((PUTS_OFF.test(t.words) && asked?.question === c.field) || (kind === 'included' && dodged(c.field, t))) {
          refused = true;
          break;
        }
        const { negated } = around(text, t.words);
        const plain = negated || asked?.question === c.field || DECIDES.some((r) => r.test(t.words));
        const value = includedOrExtra(negated ? `${t.words} nahi` : t.words, kind === 'included');
        // "Toll and parking extra": the model often labels only the first item named.
        const alsoNamed = CHARGES.filter((x) => x.field !== c.field && x.named.test(t.words));
        for (const x of [c, ...alsoNamed]) {
          const own = supported.some((s) => s !== t && s.label.startsWith(x.prefix));
          if (x !== c && own) continue;
          // "Toll ka 815" is not included, whatever the second look says.
          const priced = kind !== 'included' && x === c && moneyIn(t.words).some((f) => !prices.some((p) => p.number === f));
          const verdict = plain ? undefined : priced ? 'extra' : secondLook(x.prefix);
          if (!plain && verdict !== 'included') undecided.add(x.field);
          if (plain) put({ field: x.field, value, ...evidence(t) });
          // In doubt, an extra stays an extra. Only "included" needs proof.
          else if (verdict === 'extra' || (kind !== 'included' && verdict !== 'included')) put({ field: x.field, value: { kind: 'extra_unstated' }, ...evidence(t) });
          else if (verdict === 'included') put({ field: x.field, value: { kind: 'included' }, ...evidence(t) });
        }
      }
    }
  }

  const charge = askedCharge;
  if (charge) {
    const patch = found.get(charge.field);
    const value = patch && 'value' in patch ? (patch.value as Charge) : undefined;
    // "₹270 toll ka, poori trip ka kul ₹270" is the toll twice, not a new price.
    if (value?.kind === 'amount' && value.amount === flat.amount?.number) flat.amount = undefined;
    // "Toll ka, haan, 815": the figure beside a charge we just asked about is its amount.
    const beside = moneyIn(about(charge));
    if (value?.kind === 'extra_unstated' && beside.length === 1 && !flat.amount && !PERCENT.test(text) && !supported.some((t) => t.label === 'min_km')) {
      const t = { words: text.trim(), label: `${charge.prefix}_extra_amount` as const, number: beside[0]!, per: 'not_said' as const };
      found.delete(charge.field);
      putFigure({ field: charge.field, value: { kind: 'amount', amount: beside[0]!, per: unitOf(t, charge.field === 'nightCharge' ? 'night' : 'unclear') }, ...evidence(t) }, beside[0]!, within(beside[0]!, PLAUSIBLE.charge), t);
    }
    // "₹420 per day or for the trip?" "Har din ke." The amount is the one we asked about.
    const per = unitIn(about(charge), supported.find((t) => t.label.startsWith(charge.prefix))?.per, ['day', 'night', 'km', 'trip']);
    if (asked?.amount !== undefined && per && per !== 'unclear' && !amountsIn(about(charge)).length && value?.kind !== 'included') {
      put({ field: charge.field, value: { kind: 'amount', amount: asked.amount, per }, evidenceText: text.trim() });
    }
  }

  // "6,740 nahi, 6,270... aapka final 5,740 hai": the later total is the price, or else we ask.
  const total = agreed?.number ?? 0;
  const extrasSum = [...found.values()].reduce((n, x) => n + ('value' in x && typeof x.value === 'object' && 'kind' in x.value && x.value.kind === 'amount' && 'per' in x.value && x.value.per === 'trip' ? x.value.amount : 0), 0);
  // "₹7,800 for the car, toll ₹1,000, total ₹8,800" adds up.
  if (agreed && flat.amount && total !== flat.amount.number && total !== flat.amount.number! + extrasSum && figuresIn(agreed.words).includes(total) && within(total, PLAUSIBLE.flat) && !(asked?.question === 'confirm_total' && total === asked.proposedTotal)) {
    const extras = [...found.values()].some((x) => 'value' in x && typeof x.value === 'object' && 'kind' in x.value && x.value.kind === 'amount');
    if (!extras && /final|फाइनल|total|टोटल|\bkul\b|कुल/i.test(agreed.words) && text.indexOf(agreed.words) > text.indexOf(flat.amount.words)) flat.amount = agreed;
    else flat.unsure = true;
  }

  const chargesMore = () => [...found.values()].some((x) => 'value' in x && typeof x.value === 'object' && 'kind' in x.value && (x.value.kind === 'amount' || x.value.kind === 'extra_unstated'));
  /** Something is left out of the figure, in words that do not themselves say "nothing else". */
  const leavesOut = (x: string) => LEAVES_OUT.test([NOT_EXTRA, NOTHING_AFTER, NO_MORE, OTHER_NO].reduce((s, r) => s.replace(new RegExp(r.source, 'gi'), ' '), x));
  const statesTotal = (n: number) =>
    sentences(text).some((s) => !leavesOut(s) && clauses(s).some((x) => figuresIn(x).includes(n) && TOTAL.test(x) && !BASE.test(x.replace(WHOLE_FARE, ' total ')) && !WORD_NO.test(x) && !names(x)));
  // "So ₹8,800 is final?" "No, ₹8,900 total": that is the whole fare. "No, ₹8,900" may only be the car.
  let newTotal: LabelledTerm | undefined;
  if (asked?.question === 'what_extra' && !choice) {
    // "What else will be charged?" "Total ₹8,000 final."
    const whole = flat.amount ?? agreed;
    if (whole?.number && figuresIn(whole.words).includes(whole.number) && within(whole.number, PLAUSIBLE.flat) && statesTotal(whole.number) && !chargesMore()) {
      newTotal = whole;
      flat.amount = undefined;
    }
  }
  if (asked?.question === 'confirm_total' && !choice) {
    const other = agreed && total !== asked.proposedTotal && figuresIn(agreed.words).includes(total) ? agreed : (flat.amount ?? agreed);
    if (other?.number && figuresIn(other.words).includes(other.number) && within(other.number, PLAUSIBLE.flat)) {
      if (statesTotal(other.number) && !chargesMore()) {
        newTotal = other;
        flat.amount = undefined;
      } else if (other.number !== asked.proposedTotal) flat.amount = other;
      else if (flat.amount === other && !BASE.test(text) && !supported.some((t) => t.label === 'everything_included')) {
        // Our own total said back to us is an answer, not a new price for the car.
        agreed ??= other;
        flat.amount = undefined;
      }
    }
  }

  // "₹8,800, sab kuch included" often comes back as one label holding both facts.
  if (chosen ?? spelledOut) flat.amount = chosen ?? spelledOut;
  else if (choice) lostPrice = true;
  const priced = newTotal || flat.amount || choice || found.has('pricing') || checks.some((c) => c.field === 'pricing');
  if (!priced) {
    const whole = supported.find((t) => t.label === 'everything_included' && t.number !== null && t.number >= PLAUSIBLE.flat[0] && !UNIT.km.test(t.words));
    const bill = agreed && (!asked || asked.question === 'pricing') && (!YES.test(agreed.words) || FARE.test(agreed.words) || saysAll(agreed.words)) && agreed.number !== null && agreed.number >= PLAUSIBLE.flat[0] ? agreed : undefined;
    const price = whole ?? bill;
    if (price) {
      // The model can slip while copying a spoken figure. One figure in the words themselves settles it.
      const own = amountsIn(price.words);
      flat.amount = own.length === 1 && own[0]! >= 1000 && !(price.number! > own[0]! && price.number! < own[0]! + 100) ? { ...price, number: own[0]! } : price;
    }
    else if (!asked || asked.question === 'pricing') {
      // "Chaar din ka kiraya 17,250": one large figure, called a fare, that nothing else has claimed.
      // "Total hill charge ₹1,000 extra" is not a fare.
      const large = [...new Set(clauses(text).filter((x) => !ADDS.test(x.replace(new RegExp(NOT_EXTRA.source, 'gi'), ' '))).flatMap(figuresIn).filter((n) => n >= 1000))];
      const claimed = [...found.values()].some((x) => 'value' in x && typeof x.value === 'object' && Object.values(x.value).includes(large[0]!));
      const t = supported.find((x) => x.number === large[0]) ?? { words: text.trim(), label: 'flat_price' as const, number: large[0]!, per: 'trip' as const };
      if (large.length === 1 && !claimed && !UNIT.km.test(t.words) && (FARE.test(text) || EVERYTHING.test(text))) flat.amount = { ...t, number: large[0]! };
      else if (large.length === 1 && !claimed && !UNIT.km.test(t.words) && !supported.some((x) => x.number === large[0]) && !PAST.test(text) && !clauses(text).some((x) => figuresIn(x).includes(large[0]!) && names(x) && !ADDED_IN.test(x))) {
        // Nothing says what the figure is, so read it back.
        flat.unsure = true;
        flat.amount = { ...t, number: large[0]! };
      }
    }
  }

  // A lone figure in reply to "what is the minimum?" is the minimum, whatever the model called it.
  const figures = figuresIn(text);
  const settled = found.has('minKm') || found.has('pricing') || flat.amount || checks.length > 0;
  if (asked?.question === 'minKm' && !settled && figures.length === 1 && figures[0]! >= 50 && !MONEY.test(text) && !names(text)) {
    putMinimum(figures[0]!, { words: text.trim(), label: 'min_km', number: figures[0]!, per: 'not_said' });
  }

  // The same for a charge we asked about: "around 600 total", "kuch nahi", "wo aap doge".
  if (charge && !found.size && !flat.amount && !checks.length) {
    const t: LabelledTerm = { words: text.trim(), label: 'refuses_to_answer', number: null, per: 'not_said' };
    // "Ek baar" and "do you" are not ₹1 and ₹2.
    const amounts = moneyIn(about(charge));
    const figure = amounts.length === 1 && !PERCENT.test(text) ? amounts[0]! : null;
    if (YOU_PAY.test(text) && figure === null) put({ field: charge.field, value: { kind: 'extra_unstated' }, ...evidence(t) });
    else if (NOTHING.test(said)) put({ field: charge.field, value: { kind: 'included' }, ...evidence(t) });
    else if (figure !== null && figure > 0 && !refused) {
      const per = unitIn(about(charge), undefined, ['day', 'night', 'km', 'trip']) ?? (charge.field === 'nightCharge' ? 'night' : 'unclear');
      putFigure({ field: charge.field, value: { kind: 'amount', amount: figure, per }, ...evidence(t) }, figure, within(figure, PLAUSIBLE.charge), t);
    }
  }

  if (flat.amount) {
    const amount = flat.amount.number!;
    const covers = COVERS.exec(text);
    if (flat.km === undefined && covers) flat.km = Number((covers[1] ?? covers[2])!.replace(/,/g, ''));
    const value: Pricing = {
      kind: 'flat',
      amount,
      ...(flat.km !== undefined && { includedKm: flat.km }),
      ...(flat.perKm !== undefined && { extraPerKm: flat.perKm }),
    };
    putFigure({ field: 'pricing', value, ...evidence(flat.amount) }, amount, !flat.unsure && within(amount, PLAUSIBLE.flat), flat.amount);
  }
  if (lostPrice && !found.has('pricing') && !checks.some((c) => c.field === 'pricing')) put({ field: 'pricing', clear: true, evidenceText: '' });

  const blanket = supported.filter((t) => {
    if (t.label === 'everything_included') return true;
    if (REST_IS_MINE.test(t.words)) return true;
    // "Sab jod kar 9,260" is a price and an "everything included" at once.
    return (t.words === flat.amount?.words || t.label === 'rate_per_km') && (SAB.test(t.words) || SAYS_INCLUDED.test(t.words)) && ADDED_IN.test(t.words) && !CHARGES.some((c) => c.named.test(t.words));
  });
  const beyondPackage = supported.filter((t) => t.label === 'flat_extra_per_km' && !names(t.words));
  const noStrings = beyondPackage
    .reduce((rest, t) => rest.replace(t.words, ' '), text)
    .replace(new RegExp(NOT_EXTRA.source, 'gi'), ' ')
    .replace(new RegExp(REST_IS_MINE.source, 'gi'), ' ')
    .replace(OTHER_NO, ' ')
    .replace(NO_DISCOUNT, ' ');

  // Every rupee owed must end up in a term. "₹1,000 hill charge" has no place, so the quote stays open.
  const placed = new Set<number>([...supported.map((t) => t.number ?? 0), flat.km ?? 0]);
  for (const t of supported) if (t.number !== null && !figuresIn(t.words).includes(t.number)) for (const n of amountsIn(t.words)) placed.add(n);
  if (question && 'amount' in question && question.amount) placed.add(question.amount);
  if (asked?.proposedTotal) placed.add(asked.proposedTotal);
  for (const x of [...found.values(), ...checks.map((c) => c.patch)]) if (x && 'value' in x && typeof x.value === 'object') for (const v of Object.values(x.value)) if (typeof v === 'number') placed.add(v);
  // "Saare kharche jod ke 11,180": the price is never an extra, whatever stands beside it.
  const isPrice = (n: number) => n === flat.amount?.number || n === newTotal?.number || supported.some((t) => t.number === n && ['flat_price', 'rate_per_km', 'agrees_to_total', 'everything_included'].includes(t.label));
  const priceAt = flat.amount ? text.lastIndexOf(flat.amount.words) : -1;
  // "₹9,750... galat jod liya, ₹9,150 final": put right before the price was given.
  const putRight = (x: string) => {
    const at = text.indexOf(x.trim());
    return priceAt > at && CORRECTS.test(text.slice(Math.max(0, at), priceAt).replace(OTHER_NO, ' '));
  };
  const saysMore = (x: string) => squash(x).split(' ').some((w) => w && !FILLER.has(w) && !/\d/.test(w) && !figuresIn(w).length);
  const unknownExpense = (x: string, before = '') => {
    if (WORD_NO.test(x) || PAST.test(x)) return false;
    // "Hill fee for the last 50 km" is a charge. "₹20 per extra km" is the rate.
    if (EACH.km.test(x) || /\bextra\s+(?:km|kilo)/i.test(x) || (!EXPENSE.test(x) && /\brates?\b|रेट|limit|लिमिट|\bkm\b|kilomet|किलोमीटर/i.test(x))) return false;
    // "Hill fee ₹1,000 advance" is still a fee.
    if (!ON_TOP.test(x) && (COUNTED_IN.test(x) || (HARMLESS.test(x) && !EXPENSE.test(x)))) return false;
    const money = moneyIn(x).filter((n) => !isPrice(n));
    if (money.length && (OWED.test(x) || MONEY.test(x))) {
      const unnamed = EXPENSE.test(x) && !names(x) && !FARE.test(x) && !askedCharge && saysMore(x.replace(new RegExp(EXPENSE.source, 'gi'), ' '));
      const own = amountsIn(x);
      const spare = own.some((n, k) => n >= 50 && !placed.has(n) && !isPrice(n) && !placed.has(n + (own[k + 1] ?? 0)) && !placed.has(n + (own[k - 1] ?? 0)));
      return (unnamed || spare) && !putRight(x);
    }
    // "Hill fee gate pe dena", "hill fee aapka": owed, though no amount is given.
    if (/charge\b|चार्ज|\bfee\b/i.test(x) && !names(x) && !figuresIn(x).length && (/dena|देना|lagega|लगेगा/i.test(x) || CUSTOMER_PAYS.test(x)) && !SAB.test(x) && !/\bsaa?r[aei]\b|सार[ाेी]|\ball\b|every/i.test(x)) return true;
    // "Except GST, woh alag se add hoga": "woh" is the GST. "An extra bag" is no charge.
    const pointsBack = /^\s*(?:bas |बस )?(?:wo|woh|vo|wahi|jo|it|that|which|वो|वह|वही|जो)\s/i.test(x) && names(before);
    const thing = /\bextra\s+(?!hill)\p{L}+/iu.test(x) && !EXPENSE.test(x);
    return (EXTRA.test(x) || /separate|on top/i.test(x)) && !names(x) && !pointsBack && !thing && saysMore(x);
  };
  // Splitting at "plus" would lose the word that makes the figure an extra.
  const parts = clauses(noStrings.replace(new RegExp(NO_MORE.source, 'gi'), ' ').replace(/\bplus\b/gi, ', extra'));
  const unknownExtra = !choice && !TAKES_BACK.test(between) && parts.some((x, k) => unknownExpense(x, parts[k - 1]));
  if (unknownExtra && (blanket.length > 0 || !asked || parts.some((x) => moneyIn(x).length))) unplaced = true;
  // "Sab included, bas thoda alag": an extra with no name at all.
  const isExtra = (x: TermPatch) => 'value' in x && typeof x.value === 'object' && 'kind' in x.value && (x.value.kind === 'amount' || x.value.kind === 'extra_unstated');
  if (blanket.length && flat.perKm === undefined && parts.some((x) => EXTRA.test(x) && !/\bextra\s+\p{L}+/iu.test(x)) && !NO_MORE.test(text) && ![...found.values()].some(isExtra) && !blanket.some((t) => EXCEPT.test(t.words))) unplaced = true;

  const rest = new Set<Field>();
  const theirs = (c: (typeof CHARGES)[number]) =>
    text.split(/[,.](?!\d)|[;।!?\n]/).some((x) => c.named.test(x) && !WORD_NO.test(x) && ![/includ|shamil|शामिल|इन्क्लूड/i, FREE, ADDED_IN].some((r) => r.test(x)) && [EXTRA, CUSTOMER_PAYS, /\bplus\b|\+/i].some((r) => r.test(x)));
  const include = (c: (typeof CHARGES)[number], t: LabelledTerm) => {
    if (found.has(c.field) || undecided.has(c.field)) return;
    // "Toll aapka, aur sab jod ke 17,900": the toll is not part of "sab".
    if (theirs(c)) return put({ field: c.field, value: { kind: 'extra_unstated' }, ...evidence(t) });
    put({ field: c.field, value: { kind: 'included' }, ...evidence(t) });
    if (c.named.test(t.words) || asked?.question === c.field) return;
    // Only a new price or an open correction may undo an extra named earlier.
    if (THE_REST.test(t.words) || NO_EXTRA.test(t.words) || !(found.has('pricing') || TAKES_BACK.test(text))) rest.add(c.field);
  };

  let settledAll = false;
  let someOnly = false;
  // In "toll aur driver, sab mila ke", "sab" is the two just named. No model answer may stretch it to the rest.
  const isIncluded = (x: TermPatch | undefined) => x !== undefined && 'value' in x && typeof x.value === 'object' && 'kind' in x.value && x.value.kind === 'included';
  const byName = [...found.values()].filter(isIncluded).map((x) => x.evidenceText);
  const namedBeside = (words: string) => sentences(text).some((x) => x.includes(words.trim()) && byName.some((e) => x.includes(e)));
  const sumsUp = (words: string) => namedBeside(words) && SAB.test(words) && ADDED_IN.test(words) && ![EVERYTHING, THE_REST, NO_EXTRA, REST_IS_MINE].some((r) => r.test(words));
  for (const t of blanket) {
    if (unplaced) break;
    if (sumsUp(t.words)) {
      someOnly = true;
      continue;
    }
    const named = CHARGES.filter((c) => c.named.test(t.words));
    // "Toll aur driver sab mila ke" covers those two. "Sab kuch included" and "tax samet sab" cover everything.
    const all = !named.length || EVERYTHING.test(t.words) || REST_IS_MINE.test(t.words) || ((SAB.test(t.words) || /\bsaa?r[aei]\b|सार[ाेी]|\ball\b/i.test(t.words)) && (EXCEPT.test(t.words) || SAMET.test(t.words)));
    const one = askedCharge && !named.length && !stretches(t.words) ? [askedCharge] : undefined;
    if (NOT_INCLUDED.test(t.words) || NOT_EVERYTHING.test(t.words)) continue;
    const goodNews = NOTHING_MORE.test(t.words) || NOT_EXTRA.test(t.words);
    const denied = WORD_NO.test(t.words.replace(OTHER_NO, ' ')) || around(text, t.words).negated;
    if (!saysAll(t.words) || (denied && !goodNews)) {
      for (const c of named) {
        const verdict = found.has(c.field) ? undefined : secondLook(c.prefix);
        if (verdict === 'included') include(c, t);
        else if (verdict === 'extra') put({ field: c.field, value: { kind: 'extra_unstated' }, ...evidence(t) });
        else undecided.add(c.field);
      }
      if (secondLook('everything_else') !== 'included') continue;
      for (const c of one ?? CHARGES) include(c, t);
      settledAll ||= !one;
      someOnly ||= !!one;
      continue;
    }
    if (EXCEPT.test(t.words)) for (const c of named) if (!found.has(c.field)) put({ field: c.field, value: { kind: 'extra_unstated' }, ...evidence(t) });
    for (const c of one ?? (all ? CHARGES : named)) include(c, t);
    settledAll ||= all && !one;
    someOnly ||= !all || !!one;
  }
  // The model may give the price and miss "sab mila ke" beside it.
  const priceGiven = found.has('pricing') || checks.some((c) => c.field === 'pricing') || asked?.question === 'confirm_total' || asked?.question === 'what_extra';
  const maySayAll = clauses(text).some((x) => MAY_COVER_ALL.test(x) && !names(x) && (!namedBeside(x) || THE_REST.test(x) || NO_EXTRA.test(x) || EVERYTHING.test(x)));
  if (!settledAll && !someOnly && !unplaced && !lostPrice && priceGiven && maySayAll && (NOTHING_AFTER.test(text) || secondLook('everything_else') === 'included')) {
    if (unknownExtra) unplaced = true;
    else for (const c of CHARGES) include(c, { words: text.trim(), label: 'everything_included', number: null, per: 'not_said' });
  }
  // "Parking we will decide at the gate" takes back an earlier "parking included".
  for (const c of CHARGES) if (undecided.has(c.field) && !found.has(c.field) && asked?.question !== c.field && clauses(text).some((x) => c.named.test(x) && PUTS_OFF.test(x))) put({ field: c.field, clear: true, evidenceText: '' } as TermPatch);
  if (unplaced) for (const c of CHARGES) if (!found.has(c.field) || isIncluded(found.get(c.field))) put({ field: c.field, clear: true, evidenceText: '' } as TermPatch);

  if (released && !found.has(released.field)) put(released);
  const final = !newTotal && flat.amount !== undefined && !unplaced && !checks.length && !chargesMore() && statesTotal(flat.amount.number!) && blanket.some((t) => !REST_ONLY.test(t.words));
  if (newTotal && !unplaced && !checks.length) put({ field: 'confirmedTotal', value: newTotal.number!, ...evidence(newTotal) });

  // A yes only settles the total if it comes with no strings: "yes, plus 700 toll" is a no.
  if (agreed && asked?.question === 'confirm_total' && asked.proposedTotal !== undefined) {
    const total = asked.proposedTotal;
    const strings =
      [...found.values()].some((x) => !('value' in x) || typeof x.value !== 'object' || !('kind' in x.value) || x.value.kind !== 'included') ||
      checks.length > 0 || unplaced || leavesOut(text) || PERCENT.test(text) || /\bplus\b|प्लस/i.test(text) || EXTRA.test(noStrings) ||
      // "Yes, and GST": a charge was brought up that nothing has settled.
      CHARGES.some((c) => c.named.test(noStrings) && !found.has(c.field)) || YOU_PAY.test(noStrings) || figuresIn(text).some((n) => n !== total && n >= 50);
    if (!strings && YES.test(text) && !NEGATIVE.test(noStrings)) put({ field: 'confirmedTotal', value: total, ...evidence(agreed) });
  }

  // "Nahi, itne mein nahi banega" turns the total down. It does not refuse to answer.
  const turnedDown = asked?.question === 'confirm_total' && NEGATIVE.test(text) && !PUTS_OFF.test(text);
  if (refused && !turnedDown && ![...found.values()].some((x) => 'value' in x) && !checks.length && asked) {
    const field: Field | null =
      asked.question === 'confirm_total' ? 'confirmedTotal' : asked.question === 'what_extra' ? null : asked.question;
    if (field) put({ field, refused: true, evidenceText: text.trim() } as TermPatch);
  }

  const patches = [...found.values()];
  // "That covers 300 km, ₹20 beyond" said after the price.
  const limits = !flat.amount && !found.has('pricing') && (flat.km !== undefined || flat.perKm !== undefined) ? { ...(flat.km !== undefined && { includedKm: flat.km }), ...(flat.perKm !== undefined && { extraPerKm: flat.perKm }) } : undefined;
  return { patches, checks, ...(limits && { limits }), ...(unplaced && { open: true as const }), ...(final && { final: true as const }), ...(rest.size > 0 && { rest: [...rest] }), doubts: [...doubts], offTopic: !patches.length && !checks.length && !limits && !refused && !(asked && NEGATIVE.test(text)) };
}

function includedOrExtra(words: string, modelSaysIncluded: boolean): Charge {
  if (NOT_EXTRA.test(words) || NO_CHARGE.test(words)) return { kind: 'included' };
  if (NOT_INCLUDED.test(words) || EXTRA.test(words)) return { kind: 'extra_unstated' };
  if (ADDED_IN.test(words)) return { kind: 'included' };
  return modelSaysIncluded ? { kind: 'included' } : { kind: 'extra_unstated' };
}
