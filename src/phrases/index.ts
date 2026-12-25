import type { ChargeField, Lang, Question, QuoteId, Say, Sayable, Skipped, ValueCheck } from '../contract';
import { km, money } from './numbers';

const names: Record<Lang, Record<ChargeField, string>> = {
  'en-IN': {
    driverAllowance: 'driver allowance', tolls: 'toll', parking: 'parking',
    stateTax: 'state tax', nightCharge: 'night charge', gst: 'GST',
  },
  'hi-IN': {
    driverAllowance: 'ड्राइवर का भत्ता', tolls: 'टोल', parking: 'पार्किंग',
    stateTax: 'स्टेट टैक्स', nightCharge: 'नाइट चार्ज', gst: 'जीएसटी',
  },
};

const rupees = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR',
  minimumFractionDigits: 0, maximumFractionDigits: 2 });
const kilometres = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 6 });

// Sentences are shared. Only the notation for units, figures and names changes.
function notation(lang: Lang, screen: boolean) {
  const hi = lang === 'hi-IN';
  return {
    lang, hi,
    rs: (n: number) => screen ? rupees.format(n) : money(n, lang),
    distance: (n: number) => screen ? kilometres.format(n) + ' km' : km(n, lang),
    driver: (quote: QuoteId) => screen || !hi ? 'Driver ' + quote :
      quote === 'A' ? 'ड्राइवर ए' : 'ड्राइवर बी',
    perKm: screen ? '/km' : hi ? ' प्रति किलोमीटर' : ' per kilometre',
  };
}

type Notation = ReturnType<typeof notation>;

function ask(q: Question, fmt: Notation): string {
  const { hi, lang, rs } = fmt;
  const distance = fmt.distance(q.distanceKm);
  switch (q.question) {
    case 'returnBilled':
      return hi
        ? 'यहाँ से ड्रॉप तक ' + distance + ' हैं। क्या आप खाली वापसी का किराया भी लेंगे?'
        : 'The drop is ' + distance + ' away. Will you also charge for the empty return?';
    case 'minKm':
      return hi
        ? 'आप कम से कम कितने किलोमीटर का किराया लेते हैं? ये हर दिन का है या पूरी ट्रिप का?'
        : 'Is there a minimum distance charge? How many kilometres, and is that per day or for the whole trip?';
    case 'pricing':
      return hi
        ? 'पूरा पैकेज बता दीजिए। कितने रुपये में कितने किलोमीटर, और उसके बाद हर किलोमीटर का कितना लगेगा?'
        : 'Could you confirm the package price, how many kilometres it covers, and the rate for each extra kilometre?';
    case 'confirm_total':
    case 'confirmedTotal':
      if (q.proposedTotal === undefined) return hi
        ? 'सारे खर्चे मिलाकर पूरी ट्रिप का फाइनल किराया कितना होगा?'
        : 'What is the final fare for the whole trip, including all charges?';
      return hi
        ? 'तो ' + distance + ' की पूरी ट्रिप के लिए टोल, ड्राइवर का भत्ता और बाकी सारे खर्चे मिलाकर ' +
          rs(q.proposedTotal) + ' फाइनल हैं?'
        : 'Can you confirm the total for ' + distance + ' is ' + rs(q.proposedTotal) +
          ', including tolls, driver allowance and all other charges?';
    case 'what_extra':
      return hi
        ? 'क्या अलग से लगेगा? हर खर्चे की रकम भी बता दीजिए।'
        : 'Which charges are extra, and how much is each one?';
    default: {
      const name = names[lang][q.question];
      if (q.amount !== undefined) {
        const figure = rs(q.amount);
        const fee = q.question === 'driverAllowance' ? 'ड्राइवर के भत्ते' : name;
        return hi
          ? 'आपने ' + fee + ' के लिए ' + figure + ' बताए थे। ये हर दिन के हैं या पूरी ट्रिप के?'
          : 'For the ' + name + ', is ' + figure + ' for the whole trip, per day, or something else?';
      }
      return hi
        ? 'क्या किराये में ' + name + ' शामिल है? अगर अलग है, तो पूरी ट्रिप में इसका कितना खर्च आएगा?'
        : 'Is ' + name + ' included? If it is extra, how much is it for the whole trip?';
    }
  }
}

function skippedReason(items: Skipped[], winner: QuoteId, lang: Lang): string {
  if (!items.length) return '';
  const hi = lang === 'hi-IN';
  // A loser-side lower bound lets us give a concrete explanation, even if the
  // driver never gave a price for any of the remaining extras.
  if (items.every(item => item.quote !== winner && Object.hasOwn(names[lang], item.field))) {
    const labels = items.map(item => names[lang][item.field as ChargeField]);
    if (labels.length <= 3) {
      const list = new Intl.ListFormat(lang, { type: 'conjunction' }).format(
        hi ? labels.map(label => label === 'ड्राइवर का भत्ता' ? 'ड्राइवर के भत्ते' : label) : labels);
      return hi ? ' दूसरे ड्राइवर से ' + list + ' का खर्च पूछने की ज़रूरत नहीं है। इससे फ़ैसला नहीं बदलेगा।'
        : ' No need to ask the other driver about ' + list + '. It won’t change which fare is lower.';
    }
  }
  return hi ? ' बाकी शर्तें तय होने पर भी यही किराया सस्ता रहेगा।'
    : ' The remaining terms cannot change which fare is cheaper.';
}

function check(input: ValueCheck, fmt: Notation): string {
  const { hi, lang } = fmt;
  const patch = input.patch;
  const value = patch && 'value' in patch ? patch.value : undefined;
  let figure = input.field === 'minKm' ? fmt.distance(input.amount) : fmt.rs(input.amount);
  if (value && typeof value === 'object') {
    if ('kind' in value && value.kind === 'per_km') figure += fmt.perKm;
    if ('per' in value) {
      const unit = value.per;
      if (unit === 'km') figure += fmt.perKm;
      if (unit === 'night') figure += hi ? ' हर रात' : ' per night';
      if (unit === 'day') figure += hi ? ' रोज़' : ' per day';
      if (unit === 'trip') figure += hi ? ' पूरी ट्रिप के लिए' : ' for the whole trip';
    }
  }
  if (input.field === 'minKm') figure = (hi ? 'मिनिमम ' : 'a minimum of ') + figure;
  if (input.field !== 'minKm' && input.field !== 'pricing' && input.field !== 'returnBilled' &&
      input.field !== 'confirmedTotal') figure = names[lang][input.field] + ', ' + figure;
  return hi ? 'एक बार पक्का कर दीजिए। आपने ' + figure + ' कहा था?'
    : 'Just to confirm, did you say ' + figure + '?';
}

// Never read arbitrary evidence, model output, or free-form "why" strings.
function render(input: Sayable, fmt: Notation): string {
  const { hi, lang, driver, rs } = fmt;
  switch (input.kind) {
    case 'ask': return ask(input, fmt);
    case 'check_value': return check(input, fmt);
    case 'reprompt':
      if (input.reason === 'no_speech') return hi
        ? 'आवाज़ नहीं आई। एक बार फिर बता देंगे?'
        : 'I couldn’t hear you. Could you say that again?';
      return hi
        ? 'किराये की बात साफ़ नहीं हुई। इस ट्रिप का किराया या कोई अलग खर्चा बता दीजिए।'
        : 'I couldn’t pick out a fare. Please tell me the rate or any extra charges for this trip.';
    case 'need_price':
      return hi ? driver(input.quote) + ' ने कितना किराया बताया? प्रति किलोमीटर का रेट या पूरी ट्रिप का दाम बता दीजिए।'
        : 'What did ' + driver(input.quote) + ' quote, per kilometre or for the whole trip?';
    case 'tie': return hi ? 'दोनों का कुल किराया बराबर है।' : 'Both fares come to the same total.';
    case 'conditional':
      if (input.threshold) {
        const who = driver(input.threshold.quote);
        const limit = rs(input.threshold.below);
        return hi ? who + ' तभी सस्ते पड़ेंगे जब उनका कुल किराया ' + limit + ' से कम हो।'
          : who + ' is cheaper only if the final total is below ' + limit + '.';
      }
      return hi ? 'अभी कुछ खर्चे साफ़ नहीं हैं। फिलहाल ये कहना मुश्किल है कि कौन सस्ता पड़ेगा।'
        : 'Some costs are still unclear. I can’t tell yet which fare is lower.';
    case 'winner': {
      const who = driver(input.quote);
      const lower = rs(input.savesAtLeast);
      const savings = input.savesAtMost === null ? (hi ? 'कम से कम ' : 'at least ') + lower
        : input.savesAtMost === input.savesAtLeast ? lower
        : lower + (hi ? ' से ' : ' to ') + rs(input.savesAtMost) + (hi ? ' तक' : '');
      const result = hi ? who + ' के साथ ' + savings + ' की बचत होगी।'
        : 'You save ' + savings + ' with ' + who + '.';
      return result + skippedReason(input.skipped, input.quote, lang);
    }
    case 'counter':
      return hi ? 'नमस्ते जी, मुझे इसी ट्रिप के लिए ' + rs(input.rivalTotal) +
        ' का रेट मिला है। क्या आप सारे खर्चे मिलाकर ' + rs(input.targetTotal) + ' में कर देंगे?'
        : 'Hi, I’ve been quoted ' + rs(input.rivalTotal) + ' for the same trip. Could you do ' +
          rs(input.targetTotal) + ' including all charges?';
  }
}

export const say: Say = (input, lang) => render(input, notation(lang, false));
export const show: Say = (input, lang) => render(input, notation(lang, true));
