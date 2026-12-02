---
title: "Knock Twice: I raised the telegraph from the dead so deafblind people can talk to anyone"
published: false
tags: kiro, accessibility, typescript, hackathon
cover_image: [COVER_IMAGE_URL]
---

*Draft for dev.to (Kiroween 2026 Bonus Blog). Replace the placeholders before
publishing.*

On 14 July 2013, India sent its last telegram. For 163 years, families had
received exam results, wedding news and deaths by telegram. Then it was gone.

For one group of people, Morse code never died. Some deafblind people talk by
tapping Morse onto the palm of a hand. It needs no sight and no hearing. It
also needs the other person to be in the room and to know Morse, which almost
nobody does.

So for Kiroween I built **Knock Twice**: a phone app that turns speech into
Morse you can feel, and taps back into a voice. Live demo: `https://d1y693lh5lbejs.cloudfront.net`.
Code: [github.com/RamSuryaCH/knock-twice](https://github.com/RamSuryaCH/knock-twice).

## The loop

1. A hearing person says "Are you okay?".
2. The sentence becomes a telegram: "R U OK?". That is about half the Morse.
3. The deafblind reader feels it as vibration: short, long, pause.
4. The reader taps "YES" anywhere on the screen, at their own speed.
5. The phone says "yes" out loud.

The app is dressed as a Victorian seance, with candles, a spirit board and a
brass telegraph key. In 1848 the Fox sisters claimed spirits knocked out
answers in New York. Their spirits were a hoax. The need to be heard was real.

## The hard part: humans are not metronomes

Morse timing is defined in units. A dot is 1 unit, a dash 3, the gap inside a
letter 1, between letters 3, between words 7. At W words per minute, one unit
is `1200 / W` milliseconds.

People do not tap like that. They speed up, hesitate, and drift. So the
decoder never assumes a speed. It estimates the unit from the reader's own
presses and gaps and keeps updating it. To decide dot or dash it uses the
geometric mean of the ideal lengths: sqrt(1 x 3), about 1.73 units. For letter
or word gaps, sqrt(3 x 7), about 4.58 units. Geometric means split errors
evenly as ratios, which is how human timing errors scale.

## Letting a computer pretend to be a thousand humans

I did not trust example tests for this, so I wrote it as a property with
fast-check: generate random text, a random speed from 5 to 30 WPM, and up to
20 percent random jitter on every press and gap. Turn that into tap
timestamps. Feed them to the decoder. The text must come back.

```ts
// packages/morse-core/tests/property/morse-core.property.test.ts (trimmed)
fc.assert(
  fc.property(
    mixedText,                                   // has at least one dot and one dash
    fc.double({ min: 5, max: 30, noNaN: true }), // real speed in WPM
    fc.double({ min: 0, max: 0.2, noNaN: true }),// jitter up to 20 percent
    fc.integer(),                                // jitter seed
    fc.integer({ min: 5, max: 30 }),             // decoder's starting guess
    (s, wpm, jitterAmount, seed, initialWpm) => {
      const taps = synthesizeTaps(s, wpm, { jitterAmount, jitter: seededJitter(seed) });
      expect(decodeTaps(taps, { initialWpm })).toBe(normalizeText(s));
    },
  ),
  { numRuns: 250 },
);
```

Note the last argument: the decoder starts from a random guess of the speed,
anywhere from 5 to 30 WPM, and still has to get the text right.

The property found something I had not thought about: some messages are
mathematically ambiguous. "I" (two dots) tapped slowly is exactly "TT" (two
dashes) tapped three times faster. No decoder can tell them apart without
knowing the speed. Instead of weakening the test, I narrowed the requirement
to messages that contain both dots and dashes, and added a second property:
after one calibration message, any message at the same speed decodes.

The repo has 30 properties like this across the Morse engine, the protocol and
the relay server, and 290 tests in total.

## How Kiro shaped it

I built this solo in Kiro, and the spec-driven workflow changed how I worked.

- **Requirements in EARS.** "WHEN the reader holds a press for at least
  max(1200 ms, 7 units) THE SYSTEM SHALL end and send the message." A sentence
  like that is almost a test already.
- **Steering files that load when needed.** The Morse timing rules load only
  when I open engine files. The accessibility rules load only for React files.
- **Hooks.** Saving a Morse engine file runs its 84 tests, 15 of them property
  tests, in about a second. A Stop hook fails the turn if any Markdown has an
  em dash or emoji. A PreToolUse hook blocks writes to `.env` files.
- **Custom agents.** A read-only accessibility auditor drives the app through
  the Playwright MCP server with the keyboard only.
- **A custom power.** `morse-haptics` packages the timing and decoder lessons
  as two installable skills.

The full write-up is in
[KIRO_USAGE.md](https://github.com/RamSuryaCH/knock-twice/blob/main/KIRO_USAGE.md).

## Things I had to be honest about

- **iPhones cannot vibrate from the web.** Safari has no Vibration API. The app
  says so and uses tone and flash instead.
- **Flash can cause seizures.** It is off by default, needs an acknowledged
  warning, and a limiter keeps it to at most 3 flashes per second.
- **AI must never block a conversation.** Compression uses Amazon Bedrock when
  enabled, but every call has a 2.5 second timeout, output validation and a
  circuit breaker, and a deterministic on-device version is always ready.
- **I have not tested it with deafblind users yet.** That is the next step, and
  the most important one.

## Try it

- 60 second tour: `https://d1y693lh5lbejs.cloudfront.net/tour` (works on a laptop, Space bar to tap)
- Learn five letters: `https://d1y693lh5lbejs.cloudfront.net/tutorial`
- Two phones: `https://d1y693lh5lbejs.cloudfront.net/pair`

If you know someone in the deafblind community, or work with one, I would love
to hear from you.

*I am a student from India and this is my solo Kiroween 2026 entry. Built with
Kiro. Some parts of this post were drafted with AI assistance and edited by me.*
