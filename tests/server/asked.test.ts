import { expect, it } from 'vitest';
import type { Question } from '@/contract';
import { asked } from '@/server/asked';

/**
 * What the model reads as the open question. The accuracy in the README was measured with exactly these words.
 * If one has to change, run `npm run eval` again and update the README.
 */
it.each<[Partial<Question>, string]>([
  [{ question: 'returnBilled' }, 'यहाँ से ड्रॉप तक तीन सौ पचास किलोमीटर हैं। क्या आप खाली वापसी का किराया भी लेंगे?'],
  [{ question: 'minKm' }, 'आप कम से कम कितने किलोमीटर का किराया लेते हैं? ये हर दिन का है या पूरी ट्रिप का?'],
  [{ question: 'pricing' }, 'पूरा पैकेज बता दीजिए। कितने रुपये में कितने किलोमीटर, और उसके बाद हर किलोमीटर का कितना लगेगा?'],
  [{ question: 'confirm_total' }, 'सारे खर्चे मिलाकर पूरी ट्रिप का फाइनल किराया कितना होगा?'],
  [{ question: 'confirmedTotal' }, 'सारे खर्चे मिलाकर पूरी ट्रिप का फाइनल किराया कितना होगा?'],
  [{ question: 'what_extra' }, 'क्या अलग से लगेगा? हर खर्चे की रकम भी बता दीजिए।'],
  [{ question: 'driverAllowance' }, 'क्या किराये में ड्राइवर का भत्ता शामिल है? अगर अलग है, तो पूरी ट्रिप में इसका कितना खर्च आएगा?'],
  [{ question: 'tolls' }, 'क्या किराये में टोल शामिल है? अगर अलग है, तो पूरी ट्रिप में इसका कितना खर्च आएगा?'],
  [{ question: 'parking' }, 'क्या किराये में पार्किंग शामिल है? अगर अलग है, तो पूरी ट्रिप में इसका कितना खर्च आएगा?'],
  [{ question: 'stateTax' }, 'क्या किराये में स्टेट टैक्स शामिल है? अगर अलग है, तो पूरी ट्रिप में इसका कितना खर्च आएगा?'],
  [{ question: 'nightCharge' }, 'क्या किराये में नाइट चार्ज शामिल है? अगर अलग है, तो पूरी ट्रिप में इसका कितना खर्च आएगा?'],
  [{ question: 'gst' }, 'क्या किराये में जीएसटी शामिल है? अगर अलग है, तो पूरी ट्रिप में इसका कितना खर्च आएगा?'],
  [{ question: 'confirm_total', proposedTotal: 7800 }, 'तो तीन सौ पचास किलोमीटर की पूरी ट्रिप के लिए टोल, ड्राइवर का भत्ता और बाकी सारे खर्चे मिलाकर सात हज़ार आठ सौ रुपये फाइनल हैं?'],
  [{ question: 'confirmedTotal', proposedTotal: 8200 }, 'तो तीन सौ पचास किलोमीटर की पूरी ट्रिप के लिए टोल, ड्राइवर का भत्ता और बाकी सारे खर्चे मिलाकर आठ हज़ार दो सौ रुपये फाइनल हैं?'],
  [{ question: 'driverAllowance', amount: 500 }, 'आपने ड्राइवर के भत्ते के लिए पाँच सौ रुपये बताए थे। ये हर दिन के हैं या पूरी ट्रिप के?'],
  [{ question: 'tolls', amount: 500 }, 'आपने टोल के लिए पाँच सौ रुपये बताए थे। ये हर दिन के हैं या पूरी ट्रिप के?'],
  [{ question: 'parking', amount: 500 }, 'आपने पार्किंग के लिए पाँच सौ रुपये बताए थे। ये हर दिन के हैं या पूरी ट्रिप के?'],
  [{ question: 'stateTax', amount: 500 }, 'आपने स्टेट टैक्स के लिए पाँच सौ रुपये बताए थे। ये हर दिन के हैं या पूरी ट्रिप के?'],
  [{ question: 'nightCharge', amount: 500 }, 'आपने नाइट चार्ज के लिए पाँच सौ रुपये बताए थे। ये हर दिन के हैं या पूरी ट्रिप के?'],
  [{ question: 'gst', amount: 500 }, 'आपने जीएसटी के लिए पाँच सौ रुपये बताए थे। ये हर दिन के हैं या पूरी ट्रिप के?'],
])('%o is asked as "%s"', (q, words) => {
  expect(asked({ kind: 'ask', quote: 'B', question: 'returnBilled', distanceKm: 350, why: '', ...q })).toBe(words);
});
