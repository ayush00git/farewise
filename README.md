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

Measured on 24 December 2026 against the live Sarvam API.

| Test set | Right | Wrong winner named |
|---|---|---|
| 24 written conversations nobody had tuned on, first run | 10 of 24 | 3 |
| The same 24, after fixing what they exposed | 23 of 24 | 0 |
| 46 written conversations used during development | 46 of 46 | 0 |
| 30 short replies used during development | 30 of 30 | 0 |
| 12 spoken quotes, each clean and as noisy phone audio | 24 of 24 | 0 |

Only the first row is a fair test, because the rest were used to find and fix mistakes. A fresh unseen set has not been run yet. The spoken quotes use macOS voices, not real drivers.

## Known problems

- An odd figure waiting for a yes can be forgotten if the trip is edited, a term is removed or the other driver speaks. An older price may then count again.
- Removing a price keeps that driver's old "included" terms, which then apply to the next price given.
- A flat price stays the same when the trip is changed, though the driver quoted it for the old trip.
- "Hear it" can play the wrong moment for a figure that had to be confirmed.
- A spoken line that is still loading can play after you press mute.

## Where things are

| Path | What it does |
|---|---|
| `src/engine` | Fare ranges, the decision, which question to ask, the counter-offer |
| `src/server` | Sarvam calls, and the checks between the model and the maths |
| `src/phrases` | Every line Farewise says, in Hindi and English |
| `src/components` | The page |
| `evals` | Conversations and spoken quotes used to measure accuracy |
