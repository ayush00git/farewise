# Farewise

**Try it: https://farewise-six.vercel.app** (needs a microphone, or type the quotes instead)

**Which cab is really cheaper?** Say two outstation cab quotes in Hindi, English or a mix of both. Farewise works out what each one really costs, asks only the question that could change the winner, and writes your counter-offer.

> Driver A: ₹8,500, everything included. Driver B: ₹18 per km for a 350 km drop.
>
> *"Sirf jaane ka"* and B saves you ₹2,200. *"Aana-jaana dono ka"* and A saves you ₹4,100.
>
> Same ₹18. One phrase decides it.

![Farewise on a phone: it asks Driver B about the empty return, names the cheaper driver with a counter-offer to copy, and shows the words behind every term](docs/screens.png)

Built for the [Sarvam Year-End Hackathon](https://www.sarvam.ai/year-end-hackathon), **Save More Money** track.

## How it works

1. **Saaras v4** writes down what the driver said, Hindi and English mixed as spoken, with a time for every word.
2. **Sarvam 105B** labels the commercial terms and quotes the exact words behind each one.
3. **Plain code checks the labels.** A term is dropped if the driver never said those words, or never said that number. "Toll included *nahi* hai" can't slip through as included. When our rules don't know a phrase, Sarvam 105B gets one narrower question, "who pays for this?", and must again quote the driver's words. A strange figure, such as ₹1 crore per km, is read back before it counts.
4. **Plain code does the maths.** Each quote becomes a range from the least it can cost to the most. Anything not mentioned counts as unknown, never as free.
5. If the ranges overlap, Farewise picks the question most likely to separate them and **Bulbul v4 Flash** asks it aloud. If they don't overlap, it stops, and shows why the remaining questions can't matter.

The language models never add up a fare and never choose the winner.

## Run it

You need Node 22 or later and a [Sarvam API key](https://indus.sarvam.ai/key-management).

```sh
git clone https://github.com/ayush00git/farewise.git
cd farewise
npm install
cp .env.example .env     # then put your key in .env
npm run dev              # http://localhost:3000
```

The key stays on the server. Recordings are sent to Sarvam to be transcribed and are not stored by Farewise.

## Test it

```sh
npm test                 # engine, wording and evidence checks, no network
npm run eval:audio       # macOS only: speaks the test quotes, clean and as noisy phone audio
npm run eval             # runs written and spoken quotes through the live Sarvam API
```

`npm test` includes a stress test: thousands of random half-known quotes, each completed in many possible ways and priced by a second, separately written calculator. No completed bill may ever overturn a winner Farewise has named. It also replays the conversations in `tests/integration/replies.test.ts`, each of which once ended in a wrong or unproven winner.

## How accurate is it?

Measured on 25 December 2026 against the live Sarvam API.

**Fair tests: conversations written after the rules, run once**

| Test set | Right | Wrong winner named |
|---|---|---|
| First 24 conversations | 10 of 24 | 3 |
| Second 24 | 15 of 24 | 1 |
| Third 24 | 15 of 24 | 0 |
| Fourth 24 | 14 of 24 | 1 |
| Fifth 24 | 14 of 24 | 0 |
| Sixth 24 | 19 of 24 | 1 |
| Seventh 24 | 18 of 24 | 0 |
| Eighth 24 | 20 of 24 | 0 |

Each set was written after the mistakes in the one before it were fixed. New phrasings still catch it out, so expect it to miss some terms in a real call. Three rules have been tightened since the eighth set was run: "included in the fare" now settles only the charge that was asked about, a refusal to answer is never read as a "no", and "nahi bata sakta" (can't say) is no longer taken for the driver's bata. Of the 53 misses since the first set, 50 did not name a wrong winner: Farewise asked something it should already have known. The other three named the wrong driver. The latest was a driver who corrected his price twice, where Farewise kept the second figure instead of the final one.

**Checks that nothing broke: these were used to find and fix mistakes, so they say little about new conversations**

| Test set | Right | Wrong winner named |
|---|---|---|
| The same 192 conversations after fixes, with fresh model answers | 168 of 192 | 0 |
| 46 conversations used during development | 46 of 46 | 0 |
| 32 short replies | 32 of 32 | 0 |
| 74 suggestion bubbles, Hindi and English, each settling its question | 74 of 74 | 0 |
| 50 "who pays for this?" questions | 48 of 50 | 0 |
| 12 spoken quotes, each clean and as noisy phone audio | 24 of 24 | 0 |

The model does not answer the same way every time: the 192 conversations scored 180 on an earlier run and 168 on 26 December. That later run first named one wrong driver, which led to the rule about refusals. In the "who pays?" questions, one of the two misses said that everything was included when only two charges were. The rules around it catch that one, so it does not reach the fare.

The spoken quotes use macOS voices, not real drivers.

## Limits

- Only one real voice has been tested, on one quote, and it was read correctly. No real driver's call has been tested yet.
- It covers one-way and round trips priced per km, as a flat price or as a package. It does not know real toll rates or distances: you enter the distance, and the driver states the charges.
- A price for the whole trip is forgotten when you change the trip, because it was quoted for the old one.
- Request limits are kept in memory, so on a host with several servers each one counts separately.

## Where things are

| Path | What it does |
|---|---|
| `src/engine` | Fare ranges, the decision, which question to ask, the counter-offer |
| `src/server` | Sarvam calls, and the checks between the model and the maths |
| `src/phrases` | Every line Farewise says, in Hindi and English |
| `src/chat` | The conversation shown on screen, as plain data |
| `src/components` | The chat page, and the rules for what happens after each reply (`turn.ts`) |
| `evals` | Conversations and spoken quotes used to measure accuracy |
