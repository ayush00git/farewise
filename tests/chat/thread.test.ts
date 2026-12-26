import { describe, expect, it } from 'vitest';
import { startThread, updateThread } from '../../src/chat/thread';
import type { ThreadEvent } from '../../src/chat/thread';
import type { Decision, Field, Question, Sayable, Trip, ValueCheck } from '../../src/contract';

const first = { kind: 'need_price', quote: 'A' } as const;
const second = { kind: 'need_price', quote: 'B' } as const;
const said = { kind: 'said', quote: 'A', turnId: 't1', text: 'सारे खर्चे मिलाकर ₹8,500' } as const;
const trip: Trip = { distanceKm: 420, type: 'one_way', days: 1, nights: 0 };
const edit: ThreadEvent = { kind: 'trip', trip };
const remove: ThreadEvent = { kind: 'remove', quote: 'B', fields: ['tolls', 'parking'] };
const ask: Question = { kind: 'ask', quote: 'B', question: 'returnBilled', distanceKm: 350, why: 'empty return' };
const winner: Extract<Decision, { kind: 'winner' }> = {
  kind: 'winner', quote: 'A', savesAtLeast: 4100, savesAtMost: null,
  skipped: [{ quote: 'B', field: 'parking', reason: 'optional' }, { quote: 'B', field: 'gst', reason: 'optional' }],
};

describe('chat history', () => {
  it('starts and resets to just the structured opening prompt', () => {
    const initial = startThread(first);
    const thread = updateThread(initial, second, said);
    expect(initial).toEqual([{ kind: 'app', id: expect.any(String), prompt: first }]);
    expect(thread).toEqual([initial[0], { ...said, id: expect.any(String) },
      { kind: 'app', prompt: second, id: expect.any(String) }]);
    expect(thread[0]).toBe(initial[0]);
    expect(new Set(thread.map(m => m.id)).size).toBe(thread.length);
    expect(updateThread(initial, second, said)).toEqual(thread);
    expect(startThread(first)).toEqual(initial);
  });

  it('replies to every new turn even when the question and words repeat', () => {
    const one = updateThread(startThread(ask), ask, said);
    const two = updateThread(one, ask, { ...said, turnId: 't2' });
    expect(two.map(m => m.kind)).toEqual(['app', 'said', 'app', 'said', 'app']);
    expect(two[1]).toMatchObject({ quote: 'A', text: said.text, turnId: 't1' });
    expect(two[4]).toMatchObject({ prompt: ask });
    expect(updateThread(two, second, said)).toBe(two);
  });

  it('keeps repeated no-speech prompts, without inventing a driver message', () => {
    const prompt: Sayable = { kind: 'reprompt', reason: 'no_speech', quote: 'B' };
    const one = updateThread(startThread(ask), prompt);
    expect(updateThread(one, prompt).map(m => m.kind)).toEqual(['app', 'app', 'app']);
    expect(updateThread(one, prompt, said)).toHaveLength(4);
  });

  it('logs each edit, compares past the event lines, and keeps the old verdict', () => {
    const start = startThread(winner);
    const edited = updateThread(start, winner, edit);
    const removed = updateThread(edited, winner, remove);
    expect(removed.map(m => m.kind)).toEqual(['app', 'trip', 'remove']);
    expect(removed[1]).toMatchObject(edit);
    expect(removed[2]).toMatchObject(remove);
    expect(updateThread(removed, winner)).toBe(removed);
    const changed = updateThread(removed, ask, remove);
    expect(changed.map(m => m.kind)).toEqual(['app', 'trip', 'remove', 'remove', 'app']);
    expect(changed[0]).toMatchObject({ prompt: winner });
    expect(changed.at(-1)).toMatchObject({ prompt: ask });
  });

  it('takes snapshots of nested input without mutating the caller’s data', () => {
    const fields: Field[] = ['gst'];
    const changed = { ...trip };
    const prompt = { ...winner, skipped: [...winner.skipped] };
    let thread = startThread(prompt);
    thread = updateThread(thread, prompt, { kind: 'trip', trip: changed });
    thread = updateThread(thread, prompt, { ...remove, fields });
    fields.push('parking');
    changed.distanceKm = 1;
    prompt.skipped.pop();
    expect(thread[0]).toMatchObject({ prompt: winner });
    expect(thread[1]).toMatchObject({ trip });
    expect(thread[2]).toMatchObject({ fields: ['gst'] });
  });
});

describe('changes to a prompt', () => {
  it('includes the target driver, relevant distance, charge unit question and proposed total', () => {
    const thread = startThread(ask);
    expect(updateThread(thread, { ...ask, why: 'different reasoning' })).toBe(thread);
    expect(updateThread(thread, { ...ask, quote: 'A' })).toHaveLength(2);
    expect(updateThread(thread, { ...ask, distanceKm: 420 }, edit)).toHaveLength(3);
    const toll: Question = { ...ask, question: 'tolls' };
    expect(updateThread(thread, toll)).toHaveLength(2);
    expect(updateThread(startThread(toll), { ...toll, distanceKm: 420 }, edit)).toHaveLength(2);
    expect(updateThread(startThread(toll), { ...toll, amount: 500 })).toHaveLength(2);
    const total: Question = { ...ask, question: 'confirm_total', proposedTotal: 6300 };
    expect(updateThread(startThread(total), { ...total, proposedTotal: 6400 })).toHaveLength(2);
    expect(updateThread(startThread(first), second)).toHaveLength(2);
  });

  it('ignores the words and timestamps behind a check, but keeps changes of unit', () => {
    const check: ValueCheck = { kind: 'check_value', field: 'tolls', quote: 'B', amount: 3000 };
    const day: ValueCheck = { ...check, patch: { field: 'tolls', evidenceText: '3000',
      value: { kind: 'amount', amount: 3000, per: 'day' } } };
    const thread = startThread(day);
    expect(updateThread(thread, { ...check, patch: { field: 'tolls', start: 1, evidenceText: '₹3000',
      value: { per: 'day', amount: 3000, kind: 'amount' } } })).toBe(thread);
    expect(updateThread(thread, { ...check, patch: { field: 'tolls', evidenceText: '3000',
      value: { kind: 'amount', amount: 3000, per: 'trip' } } })).toHaveLength(2);
  });

  it('ignores skipped field order and internal reasons but detects new savings and skipped terms', () => {
    const thread = startThread(winner);
    const reordered = winner.skipped.map(s => ({ ...s, reason: 'changed' })).reverse();
    expect(updateThread(thread, { ...winner, skipped: reordered })).toBe(thread);
    expect(updateThread(thread, { ...winner, savesAtMost: 5100 })).toHaveLength(2);
    expect(updateThread(thread, { ...winner, savesAtLeast: 4050 })).toHaveLength(2);
    expect(updateThread(thread, { ...winner, skipped: [] })).toHaveLength(2);
    expect(updateThread(thread, { ...winner, quote: 'B' })).toHaveLength(2);
  });

  it('keeps changes in conditional thresholds, offers and outcomes', () => {
    const open: Sayable = { kind: 'conditional', a: { low: 1, high: null }, b: { low: 1, high: null } };
    const limit: Sayable = { ...open, threshold: { quote: 'B', below: 8500 } };
    const thread = startThread(limit);
    expect(updateThread(thread, open)).toHaveLength(2);
    expect(updateThread(thread, { ...limit, threshold: { quote: 'B', below: 8400 } })).toHaveLength(2);
    const offer: Sayable = { kind: 'counter', quote: 'A', targetTotal: 8300, rivalTotal: 8500 };
    expect(updateThread(startThread(offer), { ...offer, targetTotal: 8000 })).toHaveLength(2);
    const tie = startThread({ kind: 'tie' });
    expect(updateThread(tie, { kind: 'tie' })).toBe(tie);
    expect(updateThread(tie, winner)).toHaveLength(2);
  });
});
