import type { Question, ValueCheck } from '@/contract';
import { say } from '@/phrases';
import { km, money } from '@/phrases/numbers';

const FEE = { driverAllowance: 'ड्राइवर के भत्ते', tolls: 'टोल', parking: 'पार्किंग', stateTax: 'स्टेट टैक्स', nightCharge: 'नाइट चार्ज', gst: 'जीएसटी' };

/**
 * The open question, as the model reads it. A short reply such as "haan" is labelled differently when this wording
 * changes, so it stays as it was when accuracy was measured, whatever the page says on screen.
 */
export function asked(q: Question | ValueCheck): string {
  if (q.kind === 'check_value') return say(q, 'hi-IN');
  const distance = km(q.distanceKm, 'hi-IN');
  switch (q.question) {
    case 'returnBilled':
      return `यहाँ से ड्रॉप तक ${distance} हैं। क्या आप खाली वापसी का किराया भी लेंगे?`;
    case 'minKm':
      return 'आप कम से कम कितने किलोमीटर का किराया लेते हैं? ये हर दिन का है या पूरी ट्रिप का?';
    case 'pricing':
      return 'पूरा पैकेज बता दीजिए। कितने रुपये में कितने किलोमीटर, और उसके बाद हर किलोमीटर का कितना लगेगा?';
    case 'confirm_total':
    case 'confirmedTotal':
      if (q.proposedTotal === undefined) return say(q, 'hi-IN');
      return `तो ${distance} की पूरी ट्रिप के लिए टोल, ड्राइवर का भत्ता और बाकी सारे खर्चे मिलाकर ${money(q.proposedTotal, 'hi-IN')} फाइनल हैं?`;
    case 'what_extra':
      return say(q, 'hi-IN');
    default:
      if (q.amount === undefined) return say(q, 'hi-IN');
      return `आपने ${FEE[q.question]} के लिए ${money(q.amount, 'hi-IN')} बताए थे। ये हर दिन के हैं या पूरी ट्रिप के?`;
  }
}
