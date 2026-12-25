# Farewise

**Which cab is really cheaper?** Say two outstation cab quotes in Hindi, English or a mix of both. Farewise works out what each one really costs, asks only the question that could change the winner, and writes your counter-offer.

> Driver A: ₹8,500, everything included. Driver B: ₹18 per km for a 350 km drop.
>
> *"Sirf jaane ka"* and B saves you ₹2,200. *"Aana-jaana dono ka"* and A saves you ₹4,100.
>
> Same ₹18. One phrase decides it.

Built for the [Sarvam Year-End Hackathon](https://www.sarvam.ai/year-end-hackathon), **Save More Money** track.

## How it works

1. **Saaras v4** writes down what the driver said, Hindi and English mixed as spoken, with a time for every word.
2. **Sarvam 105B** labels the commercial terms and quotes the exact words behind each one.
3. **Plain code checks the labels.** A term is dropped if the driver never said those words, or never said that number. "Toll included *nahi* hai" can't slip through as included. A strange figure, such as ₹1 crore per km, is read back before it counts.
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

`npm test` includes a stress test: thousands of random half-known quotes, each completed in many possible ways and priced by a second, separately written calculator. No completed bill may ever overturn a winner Farewise has named.

## How accurate is it?

Measured on 25 December 2026 against the live Sarvam API.

**Fair tests: conversations written after the rules, run once**

| Test set | Right | Wrong winner named |
|---|---|---|
| First 24 conversations | 10 of 24 | 3 |
| Next 24, after fixing what the first exposed | 15 of 24 | 1 |

In 8 of the 9 misses on the second set, Farewise did not name a wrong winner. It asked something it should already have known.

**Checks that nothing broke: these were used to find and fix mistakes, so they say little about new conversations**

| Test set | Right | Wrong winner named |
|---|---|---|
| The same 48 conversations today | 48 of 48 | 0 |
| 46 conversations used during development | 46 of 46 | 0 |
| 30 short replies | 30 of 30 | 0 |
| 12 spoken quotes, each clean and as noisy phone audio | 24 of 24 | 0 |

The spoken quotes use macOS voices, not real drivers.

## Limits

- No real driver's voice has been tested yet.
- It covers one-way and round trips priced per km, as a flat price or as a package. It does not know real toll rates or distances: you enter the distance, and the driver states the charges.
- A price for the whole trip is forgotten when you change the trip, because it was quoted for the old one.
- Request limits are kept in memory, so on a host with several servers each one counts separately.

## Where things are

| Path | What it does |
|---|---|
| `src/engine` | Fare ranges, the decision, which question to ask, the counter-offer |
| `src/server` | Sarvam calls, and the checks between the model and the maths |
| `src/phrases` | Every line Farewise says, in Hindi and English |
| `src/components` | The page, and the rules for what happens after each reply (`turn.ts`) |
| `evals` | Conversations and spoken quotes used to measure accuracy |
