import type { Charge, Field, Lang, QuoteId, QuoteTerms, Trip } from '@/contract';

const en = {
  intro: 'Say it, type it, or add their voice note.',
  quoteFor: 'Who said this',
  typeHere: 'What did they say?',
  samples: 'Suggestions',
  recording: 'Recording',
  cancel: 'Cancel recording',
  thinking: 'Thinking',
  menu: 'More',
  close: 'Close',
  done: 'Done',
  trip: 'Your trip',
  distance: 'Distance',
  removed: 'Removed',
  waiting: 'No quote yet',
  hear: 'Play aloud',
  driver: 'Driver',
  oneWay: 'one way',
  roundTrip: 'round trip',
  km: 'km',
  days: ['day', 'days'],
  nights: ['night', 'nights'],
  orMore: 'or more',
  speak: 'Speak',
  stop: 'Stop',
  send: 'Send',
  upload: 'Upload a voice note',
  mute: 'Turn sound off',
  unmute: 'Turn sound on',
  startOver: 'Start over',
  notSaid: 'Not said',
  wouldNotSay: 'Would not say',
  heard: 'Hear it',
  remove: 'Remove',
  clearQuote: 'Clear quote',
  ask: (id: QuoteId) => `Ask Driver ${id}`,
  offer: (id: QuoteId) => `Send this to Driver ${id}`,
  copy: 'Copy',
  copied: 'Copied',
  errors: {
    mic: 'The microphone is blocked. Allow it in your browser, or type the quote.',
    too_long: 'That is too long. Keep it under 30 seconds.',
    not_audio: 'That file is not a voice recording.',
    busy: 'Too many requests. Try again in a minute.',
    daily_limit: 'You have reached today’s limit for this demo. Try again tomorrow.',
    out_of_credits: 'The demo has run out of Sarvam credits.',
    unavailable: 'Sarvam did not respond.',
  },
  tryAgain: 'Try again',
  fields: {
    pricing: 'Price',
    returnBilled: 'Empty return',
    minKm: 'Minimum',
    driverAllowance: 'Driver allowance',
    tolls: 'Tolls',
    parking: 'Parking',
    stateTax: 'State tax',
    nightCharge: 'Night charge',
    gst: 'GST',
    confirmedTotal: 'Agreed total',
  } satisfies Record<Field, string>,
  charged: 'Charged',
  notCharged: 'Not charged',
  none: 'None',
  included: 'Included',
  extra: 'Extra, amount not said',
  per: { trip: 'for the trip', day: 'a day', night: 'a night', km: 'a km', unclear: '(per day or trip?)' },
  flat: 'flat',
  perKm: '/km',
  covers: 'covers',
  then: 'then',
};

type Strings = typeof en;

const hi: Strings = {
  ...en,
  intro: 'बोलिए, लिखिए, या उनका voice note डालिए।',
  quoteFor: 'यह किसने कहा',
  typeHere: 'उन्होंने क्या कहा?',
  samples: 'सुझाव',
  recording: 'Recording चालू है',
  cancel: 'Recording हटाइए',
  thinking: 'सोच रहे हैं',
  menu: 'और',
  close: 'बंद कीजिए',
  done: 'हो गया',
  trip: 'आपका trip',
  distance: 'दूरी',
  removed: 'हटाया',
  waiting: 'दाम बाक़ी है',
  hear: 'सुनिए',
  driver: 'Driver',
  oneWay: 'एक तरफ़',
  roundTrip: 'आना-जाना',
  days: ['दिन', 'दिन'],
  nights: ['रात', 'रात'],
  orMore: 'या ज़्यादा',
  speak: 'बोलिए',
  stop: 'रोकिए',
  send: 'भेजिए',
  upload: 'Voice note डालिए',
  mute: 'आवाज़ बंद',
  unmute: 'आवाज़ चालू',
  startOver: 'फिर से शुरू',
  notSaid: 'नहीं बताया',
  wouldNotSay: 'बताने से मना किया',
  heard: 'सुनिए',
  remove: 'हटाइए',
  clearQuote: 'पूरा quote हटाइए',
  ask: (id) => `Driver ${id} से पूछिए`,
  offer: (id) => `Driver ${id} को यह भेजिए`,
  copy: 'Copy',
  copied: 'Copy हो गया',
  errors: {
    mic: 'Microphone बंद है। Browser में चालू कीजिए, या लिखकर बताइए।',
    too_long: 'यह बहुत लंबा है। 30 second से कम रखिए।',
    not_audio: 'यह voice recording नहीं है।',
    busy: 'बहुत सारे सवाल आ गए। एक minute बाद कोशिश कीजिए।',
    daily_limit: 'आज की limit पूरी हो गई। कल फिर कोशिश कीजिए।',
    out_of_credits: 'Demo के Sarvam credits ख़त्म हो गए हैं।',
    unavailable: 'Sarvam से जवाब नहीं आया।',
  },
  tryAgain: 'फिर कोशिश कीजिए',
  fields: {
    pricing: 'दाम',
    returnBilled: 'ख़ाली वापसी',
    minKm: 'Minimum',
    driverAllowance: 'Driver भत्ता',
    tolls: 'Toll',
    parking: 'Parking',
    stateTax: 'State tax',
    nightCharge: 'Night charge',
    gst: 'GST',
    confirmedTotal: 'तय total',
  },
  charged: 'लगेगा',
  notCharged: 'नहीं लगेगा',
  none: 'नहीं है',
  included: 'शामिल',
  extra: 'अलग से, रक़म नहीं बताई',
  per: { trip: 'पूरे trip का', day: 'रोज़', night: 'हर रात', km: 'हर km', unclear: '(रोज़ या पूरे trip का?)' },
  flat: 'कुल',
  covers: 'में',
  then: 'फिर',
};

export const STRINGS: Record<Lang, Strings> = { 'en-IN': en, 'hi-IN': hi };
export type ErrorCode = keyof Strings['errors'];

export const FIELDS = Object.keys(en.fields) as Field[];

export const rupees = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

export function describe(field: Field, terms: QuoteTerms, lang: Lang): string | null {
  const s = STRINGS[lang];
  const term = terms[field];
  if (term.status === 'unknown') return null;
  if (term.status === 'refused') return s.wouldNotSay;
  switch (field) {
    case 'pricing': {
      const p = (terms.pricing as Extract<QuoteTerms['pricing'], { status: 'known' }>).value;
      if (p.kind === 'per_km') return `${rupees(p.rate)}${s.perKm}`;
      const beyond = p.extraPerKm !== undefined ? `, ${s.then} ${rupees(p.extraPerKm)}${s.perKm}` : '';
      return `${rupees(p.amount)} ${s.flat}${p.includedKm !== undefined ? `, ${p.includedKm} km${beyond}` : ''}`;
    }
    case 'returnBilled':
      return term.value ? s.charged : s.notCharged;
    case 'minKm': {
      const m = (terms.minKm as Extract<QuoteTerms['minKm'], { status: 'known' }>).value;
      return m.km === 0 ? s.none : `${m.km} km ${s.per[m.per]}`;
    }
    case 'confirmedTotal':
      return rupees(term.value as number);
    default: {
      const c = term.value as Charge;
      if (c.kind === 'included') return s.included;
      if (c.kind === 'extra_unstated') return s.extra;
      return `${rupees(c.amount)} ${s.per[c.per]}`;
    }
  }
}

export function describeTrip(t: Trip, lang: Lang): string {
  const s = STRINGS[lang];
  const nights = t.nights > 0 ? ` · ${t.nights} ${s.nights[t.nights === 1 ? 0 : 1]}` : '';
  return `${t.distanceKm} km · ${t.type === 'one_way' ? s.oneWay : s.roundTrip} · ${t.days} ${s.days[t.days === 1 ? 0 : 1]}${nights}`;
}
