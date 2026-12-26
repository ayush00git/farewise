import type { Field, QuoteId, Sayable, Trip } from '../contract';

export type ThreadEvent =
  | { kind: 'said'; turnId: string; quote: QuoteId; text: string }
  | { kind: 'trip'; trip: Trip }
  | { kind: 'remove'; quote: QuoteId; fields: readonly Field[] };

export type ChatMessage =
  | { id: string; kind: 'app'; prompt: Sayable }
  | (ThreadEvent & { id: string });

export type Thread = readonly ChatMessage[];

// Compare what the prompt asks or explains, independent of language and extraction evidence.
function meaning(p: Sayable) {
  switch (p.kind) {
    case 'ask': {
      const distance = p.question === 'returnBilled' || p.proposedTotal !== undefined ? p.distanceKm : undefined;
      return [p.kind, p.quote, p.question, p.amount, p.proposedTotal, distance];
    }
    case 'check_value': {
      const value = p.patch && 'value' in p.patch ? p.patch.value : undefined;
      const terms = typeof value === 'object' ? Object.entries(value).sort() : value;
      return [p.kind, p.quote, p.field, p.amount, terms];
    }
    case 'winner': {
      const skipped = new Set(p.skipped.map(s => s.quote + ':' + s.field));
      return [p.kind, p.quote, p.savesAtLeast, p.savesAtMost, [...skipped].sort()];
    }
    case 'conditional': return [p.kind, p.threshold?.quote, p.threshold?.below];
    case 'counter': return [p.kind, p.quote, p.targetTotal, p.rivalTotal];
    case 'need_price': return [p.kind, p.quote];
    case 'reprompt': return [p.kind, p.quote, p.reason];
    case 'tie': return [p.kind];
  }
}

/** Start over with only the first question. The hook owns audio and pending submissions. */
export function startThread(prompt: Sayable): Thread {
  return updateThread([], prompt);
}

export function updateThread(thread: Thread, next: Sayable, event?: ThreadEvent): Thread {
  if (event?.kind === 'said' && thread.some(m => m.kind === 'said' && m.turnId === event.turnId)) {
    return thread;
  }

  const last = thread.findLast(m => m.kind === 'app');
  const reply = event?.kind === 'said' || next.kind === 'reprompt' || !last ||
    JSON.stringify(meaning(last.prompt)) !== JSON.stringify(meaning(next));
  if (!event && !reply) return thread;

  // The list only grows until reset. Its length gives stable keys without a clock or global counter.
  const messages = [...thread];
  if (event) messages.push({ ...structuredClone(event), id: 'm' + messages.length });
  if (reply) messages.push({ kind: 'app', prompt: structuredClone(next), id: 'm' + messages.length });
  return messages;
}
