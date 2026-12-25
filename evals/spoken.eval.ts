import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import type { ListenResponse, QuoteId } from '@/contract';
import { applyPatch, decide, emptyTerms } from '@/engine';
import { listen } from '@/server/sarvam';
import { pool, remember, understand } from './live';
import type { Asked, Question, ValueCheck } from '@/contract';

interface Case { id: string; voice: string; say: string[]; winner: QuoteId | null }
const cases = JSON.parse(readFileSync('evals/spoken.json', 'utf8')) as Case[];
const trip = { distanceKm: 350, type: 'one_way', days: 1, nights: 0 } as const;
const rival = applyPatch(
  emptyTerms(),
  [
    { field: 'pricing', value: { kind: 'flat', amount: 8500 }, evidenceText: '' },
    ...(['driverAllowance', 'tolls', 'parking', 'stateTax', 'nightCharge', 'gst'] as const).map((field) => ({ field, value: { kind: 'included' as const }, evidenceText: '' })),
  ],
  { turnId: 'a', text: '' },
);

it.skipIf(!existsSync('evals/audio'))('spoken quotes, clean and over a noisy phone line, against Rs 8,500 all-in', async () => {
  const runs = cases.flatMap((c) => (['wav', 'phone.wav'] as const).map((kind) => ({ c, kind })));
  const results = await pool(runs, 6, async ({ c, kind }) => {
    let b = emptyTerms();
    const asked: Asked = [];
    let check: ValueCheck | undefined;
    const heard: string[] = [];
    for (let i = 0; i < c.say.length; i++) {
      const file = `evals/audio/${c.id}-${i}.${kind}`;
      const bytes = readFileSync(file);
      const said = await remember<ListenResponse>(`listen-v2|${file}|${c.say[i]}`, () => listen(new Blob([bytes], { type: 'audio/wav' }), 'q.wav'));
      heard.push(said.text);
      const d = decide(trip, rival, b, asked);
      const question: Question | ValueCheck | undefined = check ?? (d.kind === 'ask' ? d : undefined);
      const r = await understand('B', said.text, question, said.words);
      b = applyPatch(b, r.patches, { turnId: `t${i}`, text: said.text });
      if (question?.kind === 'ask') asked.push(question);
      check = r.checks[0];
    }
    const d = check ?? decide(trip, rival, b, asked);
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
