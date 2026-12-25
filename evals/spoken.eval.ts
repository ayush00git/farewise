import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import type { ListenResponse, QuoteId } from '@/contract';
import { CHARGES, newTalk, verdict } from '@/components/turn';
import { applyPatch, emptyTerms } from '@/engine';
import { listen } from '@/server/sarvam';
import { converse, pool, remember } from './live';

interface Case { id: string; voice: string; say: string[]; winner: QuoteId | null }
const cases = JSON.parse(readFileSync('evals/spoken.json', 'utf8')) as Case[];
const trip = { distanceKm: 350, type: 'one_way', days: 1, nights: 0 } as const;
const rival = applyPatch(
  emptyTerms(),
  [
    { field: 'pricing', value: { kind: 'flat', amount: 8500 }, evidenceText: '' },
    ...CHARGES.map((field) => ({ field, value: { kind: 'included' as const }, evidenceText: '' })),
  ],
  { turnId: 'a', text: '' },
);

it.skipIf(!existsSync('evals/audio'))('spoken quotes, clean and over a noisy phone line, against Rs 8,500 all-in', async () => {
  const runs = cases.flatMap((c) => (['wav', 'phone.wav'] as const).map((kind) => ({ c, kind })));
  const results = await pool(runs, 6, async ({ c, kind }) => {
    let talk = newTalk(trip, { A: rival, B: emptyTerms() });
    const heard: string[] = [];
    for (let i = 0; i < c.say.length; i++) {
      const file = `evals/audio/${c.id}-${i}.${kind}`;
      const bytes = readFileSync(file);
      const said = await remember<ListenResponse>(`listen-v2|${file}|${c.say[i]}`, () => listen(new Blob([bytes], { type: 'audio/wav' }), 'q.wav'));
      heard.push(said.text);
      talk = (await converse(talk, [{ quote: 'B', text: said.text, words: said.words }])).talk;
    }
    const d = talk.pending[0]?.check ?? verdict(talk);
    const got = d.kind === 'winner' ? d.quote : null;
    return { id: c.id, kind, ok: got === c.winner, wrong: got !== null && got !== c.winner, want: c.winner, got: d.kind === 'winner' ? d.quote : d.kind, heard };
  });
  const right = results.filter((r) => r.ok).length;
  const lines: string[] = [];
  lines.push(`SPOKEN: ${right}/${results.length} right, ${results.filter((r) => r.wrong).length} wrong winners`);
  for (const r of results.filter((x) => !x.ok)) lines.push(`  ${r.wrong ? 'WRONG' : 'miss '} ${r.id} (${r.kind}) want ${r.want} got ${r.got} | ${r.heard.join(' || ')}`);
  writeFileSync('evals/results/spoken.txt', `${lines.join('\n')}\n`);
  expect(results.filter((r) => r.wrong)).toEqual([]);
});
