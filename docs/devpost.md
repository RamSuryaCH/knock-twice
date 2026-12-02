# Knock Twice

**Tagline:** Knock twice if you can hear me. The telegraph, raised from the
dead, so deafblind people can talk to anyone.

**Category:** Resurrection. Also entering Best Student Project (solo student,
India), Best Demo, Bonus Blog and Social Blitz.

**Links:** Live app `https://d1y693lh5lbejs.cloudfront.net` | Video `[YOUTUBE_URL]` |
Code [github.com/RamSuryaCH/knock-twice](https://github.com/RamSuryaCH/knock-twice)

## Inspiration

On 14 July 2013, India sent its last telegram. People queued at counters to
send one final message home, and a 163 year old service went quiet.

Around the same time I learned that some deafblind people talk by Morse code
tapped onto the palm of a hand. It is fast and private, and it works with no
sight and no hearing. It also only works when the other person is in the
room and knows Morse.

Every phone in India can vibrate, listen and speak. I wanted to bring the
telegraph back to life for the people who never stopped needing it. Halloween
gave me the costume: a Victorian seance, where the Fox sisters claimed in 1848
that spirits rapped out answers. Their spirits were a hoax. The need to be
heard was real.

## What it does

A hearing person speaks or types. Knock Twice shortens the sentence into
telegram style ("Are you okay?" becomes "R U OK?") and the deafblind reader
feels it as Morse vibration, with an optional tone and a seizure-safe flash.
The reader replies by tapping anywhere on the screen at their own rhythm. The
app learns that rhythm, decodes the taps, shows the reply and speaks it aloud.

- **Adaptive tap decoder** that learns the reader's speed from their own taps,
  proved by property tests to decode 5 to 30 WPM with 20 percent jitter.
- **Reader shortcuts**: one code each for YES, NO, HELP, WATER, LOVE, PAIN,
  REPEAT. Long hold sends. Eight dots erase. Swipe right accepts a predicted word.
- **AI telegram compression** with Amazon Bedrock (Nova Micro), validated and
  backed by a deterministic fallback. A model call is capped at 2.5 seconds and
  rejected if it drops or adds a NOT or a number, so a slow or wrong model costs
  at most a short delay, never a wrong message. The speaker's preview and the
  reader's delivery share one cached model call, so what the speaker reviews is
  what the reader feels.
- **Honest receipts**: "Delivered" only when the reader received the message;
  "Waiting for the reader" while they are offline, and "Not delivered" if their
  seat is freed first.
- **Six modes**: a 60 second tour for judges, a five lesson tutorial, face to
  face on one phone, two phones paired by room code or QR, **Ghost hunt** (a
  Morse practice game you can play by feel alone), and **haunted telegrams** (a
  wax-sealed message inside a link that the recipient feels as vibration; the
  words never touch the server).
- **A Kiroween night you can feel**: a 3D seance table in three.js whose
  planchette glides to each letter while it is felt, a shader-drawn moonlit
  sky, and a haunted house whose window keys the same Morse on the same clock.
- **Offline first, no accounts, no tracking.** Hindi and English speech input.
- **WCAG 2.2 AA** with zero axe-core violations on every route, keyboard tap
  pad, high contrast theme, reduced motion.

## How I built it

I built it solo in Kiro, spec first.

- **Specs**: two Kiro specs with EARS acceptance criteria (`knock-twice-core`
  and `pairing-protocol`). Design docs have C4 and sequence diagrams, a
  Well-Architected review and a cost model. Every task traces to a requirement.
- **Steering**: eight files. The Morse timing and accessibility rules load only
  when the matching files are open.
- **Hooks**: saving a Morse engine file runs 84 tests including 15 fast-check
  properties; saving a React file triggers an accessibility review; a Stop hook
  blocks em dashes, emoji and broken JSON; a PreToolUse hook blocks writes to
  `.env` files.
- **Custom agents**: a Morse timing expert, a read-only accessibility auditor
  that drives the app through the Playwright MCP server, and a seance designer.
- **A custom power**, `morse-haptics`, packaging what I learned about haptic
  Morse into two skills anyone can install.
- **Parallel subagents** for the redesign. The 3D table, telegrams and Ghost hunt
  were built at the same time under written file contracts. Each came with its
  own property tests, then I wired them in and ran the full browser suite.
- **Kiro Crew** runs a nightly night watch (tests, build, the axe-core browser
  suite). Its first unattended run caught a flaky browser check I had dismissed.
- **An adversarial reviewer agent** read every change. Round one returned
  NEEDS_CHANGES with 9 issues, including a privacy bug where a new reader
  could receive the previous reader's messages. Every fix landed with a test
  that fails when the fix is reverted. The reviews are committed in
  `docs/build-log/`, and `KIRO_USAGE.md` tells the story commit by commit,
  including the five places Kiro surprised me.

Stack: TypeScript everywhere, a dependency-free Morse engine shared by browser
and server, zod schemas for every message, Hono and ws for a single-container
relay, Amazon Bedrock Converse called with `fetch` and my own SigV4 signer
(checked against AWS test vectors), and React 19 with Vite. The QR encoder,
router and service worker are written in-house to keep the bundle at 137 kB
gzip.

## Challenges I ran into

- **Humans do not tap at a fixed speed.** A decoder with fixed thresholds
  fails real people. Mine learns the unit from each reader's own presses and
  gaps and classifies with geometric-mean thresholds. A property test
  generates random text at random speeds with jitter to prove it holds.
- **Some messages are mathematically ambiguous.** "I" tapped slowly is
  identical to "TT" tapped fast. The property test found it; the answer was to
  narrow the requirement and calibrate on a mixed message.
- **iOS has no vibration API.** I could not fix that, so the app says so
  honestly and falls back to tone and flash.
- **Flash can trigger seizures.** Flash is off by default and a limiter merges
  pulses so there are never more than 3 per second.
- **AI must never be the bottleneck.** Bedrock calls have a 2.5 second timeout,
  output validation and a circuit breaker, and the fallback is always ready.

## Accomplishments that I'm proud of

- 387 tests, 40 of them property-based, all green.
- Zero axe-core violations on every route in both themes.
- A real two-device conversation that survives a dropped connection and
  replays missed messages, queued so the reader feels every one in order.
- A demo that works on a laptop with no phone and no backend.

## What I learned

- Writing acceptance criteria as properties finds bugs that example tests
  never would.
- Accessibility for deafblind users is about timing and touch more than
  screens.
- Small dependency surfaces make a project easier to reason about and to ship.

## What's next for Knock Twice

- Test with deafblind readers and their families, starting in India.
- Braille display output alongside vibration.
- A shared room store so more than one server instance can run.
- More Indian languages for speech input.

## Built with

TypeScript, React 19, Vite, three.js, WebGL shaders, Node.js 22, Hono, ws, zod, Amazon Bedrock (Nova
Micro, Converse API), Web Speech API, Web Audio API, Vibration API, Wake Lock
API, Service Worker, Vitest, fast-check, Playwright, axe-core, Docker, Render,
Fly.io, Kiro.
