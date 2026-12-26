import type { Lang, Sayable } from '../contract';

/** These are sent verbatim. Never hide extra terms behind a shorter label. */
export function suggest(prompt: Sayable, lang: Lang): string[] {
  const hi = lang === 'hi-IN';
  if (prompt.kind === 'need_price') {
    if (prompt.quote === 'A') return hi
      ? ['₹8,500 में सब शामिल', '₹16 प्रति किलोमीटर']
      : ['₹8,500 all included', '₹16/km'];
    return hi
      ? ['₹18 प्रति किलोमीटर, सब शामिल, मिनिमम नहीं', '₹9,000 में सब शामिल']
      : ['₹18/km, all included, no minimum', '₹9,000 all included'];
  }
  if (prompt.kind === 'check_value') return hi ? ['हाँ', 'नहीं'] : ['Yes', 'No'];
  if (prompt.kind !== 'ask') return [];

  switch (prompt.question) {
    case 'returnBilled':
      return hi ? ['सिर्फ जाने का किराया', 'आने-जाने दोनों का किराया']
        : ['One way only', 'Charge for both ways'];
    case 'minKm':
      return hi ? ['कोई मिनिमम नहीं', 'हर दिन 250 किलोमीटर मिनिमम']
        : ['No minimum', '250 km minimum per day'];
    case 'pricing':
      return hi ? ['₹7,000 में 300 किलोमीटर, फिर ₹20 प्रति किलोमीटर']
        : ['₹7,000 for 300 km, then ₹20/km'];
    case 'confirm_total':
    case 'confirmedTotal':
      if (prompt.proposedTotal === undefined) return hi
        ? ['सब मिलाकर कुल ₹8,500'] : ['₹8,500 total, all included'];
      return hi ? ['हाँ, यही फाइनल है', 'नहीं, और खर्चे हैं']
        : ['Yes, that’s final', 'No, there are extras'];
    case 'what_extra':
      return hi ? ['पूरी ट्रिप का टोल ₹500 अलग, बाकी सब शामिल']
        : ['₹500 toll extra for the trip, rest included'];
    default:
      if (prompt.amount === undefined) return hi
        ? ['किराये में शामिल है', 'पूरी ट्रिप के ₹500 अलग']
        : ['Included in the fare', '₹500 extra for the whole trip'];
      if (prompt.question === 'nightCharge') return hi
        ? ['हर रात के लिए', 'पूरी ट्रिप के लिए'] : ['Per night', 'For the whole trip'];
      return hi ? ['हर दिन के लिए', 'पूरी ट्रिप के लिए'] : ['Per day', 'For the whole trip'];
  }
}
