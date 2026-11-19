# Requirements: Knock Twice core

## Introduction

Knock Twice lets a deafblind reader and a hearing, sighted speaker hold a live
two-way conversation. Speech or typed text becomes Morse code the reader feels
as vibration (with optional tone and flash). The reader replies by tapping; an
adaptive decoder turns the taps into text that is shown and spoken aloud.

This spec covers the Morse engine, output channels, tap input, AI compression,
the single-device and guided modes, accessibility, security and performance.
Room pairing between two devices has its own spec in
`.kiro/specs/pairing-protocol/`.

## Glossary

- **Reader**: the deafblind user who feels Morse and taps replies.
- **Speaker**: the hearing, sighted conversation partner.
- **Unit**: the length of one dot in ms. PARIS standard: `1200 / wpm`.
- **Element**: a dot or a dash. **Symbol**: element or gap.
- **Shortcut**: a single Morse code standing for a word, such as `<YES>`.
- **Compression**: rewriting text into telegram style to cut sending time.

---

## R1. Encode text to Morse

**User story:** As a speaker, I want my words turned into correct Morse, so that
the reader receives exactly what I said.

1.1 WHEN text is encoded THE SYSTEM SHALL normalize it to upper case, collapse
whitespace, and produce ITU Morse with letters separated by one space and words
by ` / `.
1.2 WHEN encoded Morse is decoded THE SYSTEM SHALL return the normalized input
for every supported character (round trip).
1.3 IF the input contains characters outside the supported alphabet THEN THE
SYSTEM SHALL drop them and report them in `dropped` instead of failing.
1.4 WHERE the text contains a shortcut token such as `<YES>` THE SYSTEM SHALL
encode it as its single shortcut code.
1.5 THE SYSTEM SHALL support the 54 ITU characters, the prosigns AR, SK, BT and
SOS, and the shortcuts YES, NO, HELP, WATER, LOVE, PAIN and REPEAT, with no code
shared between any two entries.

## R2. Timing and vibration patterns

**User story:** As a reader, I want Morse at a speed I choose, so that I can
follow it comfortably.

2.1 WHEN a pattern is generated at W words per minute THE SYSTEM SHALL use a
unit of `1200 / W` ms with dot 1, dash 3, element gap 1, letter gap 3 and word
gap 7 units.
2.2 WHERE Farnsworth timing is enabled THE SYSTEM SHALL send characters at the
character speed and stretch only letter and word gaps to reach the effective
speed.
2.3 WHEN a vibration pattern is produced THE SYSTEM SHALL output alternating
on and off durations that start with on and contain only positive integers.
2.4 IF a pattern exceeds 99 entries or 10 seconds THEN THE SYSTEM SHALL split it
into chunks at word gaps whose concatenation equals the full pattern.
2.5 THE SYSTEM SHALL estimate the sending time of any text before it is sent.

## R3. Output channels

**User story:** As a reader, I want to feel, hear or see each letter, so that I
can use whichever sense works for me.

3.1 WHEN a message plays THE SYSTEM SHALL drive vibration, tone, flash and the
on-screen apparatus from one clock so they stay in sync.
3.2 WHILE the browser supports `navigator.vibrate` THE SYSTEM SHALL deliver
Morse as vibration, keeping total duration unchanged when pulse weight changes.
3.3 WHERE audio output is enabled THE SYSTEM SHALL play a synthesized sine tone
with click-free ramps at the chosen pitch and volume.
3.4 WHERE flash output is enabled THE SYSTEM SHALL merge flashes so that no
1000 ms window contains more than 3 onsets.
3.5 THE SYSTEM SHALL keep flash output off until the user acknowledges a
seizure warning in Settings.
3.6 IF vibration is unavailable (for example iOS Safari) THEN THE SYSTEM SHALL
say so in the capability panel and offer tone and flash instead.
3.7 WHEN the user presses stop or replay THE SYSTEM SHALL cancel all channels
within one scheduler tick.

## R4. Adaptive tap decoding

**User story:** As a reader, I want to tap at my own rhythm, so that I never
have to match a machine's speed.

4.1 WHEN the reader taps THE SYSTEM SHALL classify presses as dots or dashes
and gaps as element, letter or word gaps from the reader's own timing.
4.2 THE SYSTEM SHALL decode messages that contain at least one dot and one dash
correctly at 5 to 30 WPM with up to 20 percent timing jitter and any starting
speed estimate.
4.3 WHILE the reader keeps tapping THE SYSTEM SHALL keep refining the learned
unit so a second message at the same speed decodes without calibration.
4.4 WHEN the reader holds a press for at least `max(1200 ms, 7 units)` THE
SYSTEM SHALL end and send the message.
4.5 WHEN the reader sends 8 or more dots in one letter THE SYSTEM SHALL erase
the previous character and emit a `correction` event with reason `backspace`.
4.6 IF a gesture moves far enough to be a swipe THEN THE SYSTEM SHALL NOT count
it as a tap; swipe right accepts the top prediction, swipe left erases.
4.7 WHEN a letter is decoded THE SYSTEM SHALL confirm it with a haptic tick and
a polite live-region announcement.
4.8 WHILE the reader is mid-word THE SYSTEM SHALL offer word predictions whose
text starts with the current prefix.

## R5. AI compression with deterministic fallback

**User story:** As a reader, I want long sentences shortened, so that I spend
less time feeling filler words.

5.1 WHEN a speaker sends text THE SYSTEM SHALL offer a telegram-style version
(for example "Are you okay?" becomes "R U OK?") with the time saved.
5.2 THE SYSTEM SHALL never produce compressed text that is longer, slower to
send, or not Morse encodable, and compressing twice SHALL equal compressing once.
5.3 WHERE `AI_PROVIDER=bedrock` and credentials exist THE SYSTEM SHALL ask
Amazon Bedrock (Converse API) for the compression.
5.4 IF Bedrock times out (default 2500 ms), errors, returns invalid output, or
credentials are missing THEN THE SYSTEM SHALL return the deterministic
on-device result with HTTP 200 and name the provider used.
5.5 IF Bedrock fails 3 times in a row THEN THE SYSTEM SHALL skip it for 30
seconds and use the fallback (circuit breaker).
5.6 IF the server cannot be reached THEN THE web app SHALL compress on the
device with morse-core within 3.5 seconds.
5.7 WHERE the recipient chose compression `off` or the text came from taps THE
SYSTEM SHALL deliver the text unchanged.
5.8 IF a model compression has a different number of negations (NOT, NO,
NEVER, DON'T, CAN'T and similar) than the input, or its digit sequences are not
exactly those of the input (one lost, changed or added), THEN THE SYSTEM SHALL
reject it and use the deterministic result.
5.9 THE SYSTEM SHALL charge every model call, from `/api/compress` or from the
relay, to one per-IP budget, and WHEN that budget is spent THE SYSTEM SHALL
compress with the deterministic rules instead of calling the model.
5.10 WHEN the model's compression of the same text with the same mode and
Q-code setting was accepted in the last 10 minutes THE SYSTEM SHALL reuse it
without a model call or a budget charge, so a previewed draft is delivered
exactly as previewed.

## R6. Speech in and speech out

**User story:** As a speaker, I want to talk instead of type, and hear the
reader's reply.

6.1 WHERE the Web Speech API is available THE SYSTEM SHALL transcribe speech in
English (India) `en-IN`, English (US) `en-US` or Hindi `hi-IN`.
6.2 IF speech recognition is unavailable or denied THEN THE SYSTEM SHALL offer a
typed input with the same send flow.
6.3 WHEN a reply is decoded from taps THE SYSTEM SHALL speak it aloud with
`speechSynthesis` WHERE "speak replies" is enabled.

## R7. Modes that work without a backend

**User story:** As a learner or judge, I want to try everything on one laptop.

7.1 WHEN the user opens `/tutorial` THE SYSTEM SHALL teach E, T, SOS, HI and YES,
each with "Feel it" playback and keyboard tapping.
7.2 WHEN the user opens `/tour` THE SYSTEM SHALL play the full loop (speech,
compression, Morse, reply, speech) in about 15 seconds, with a skip control and
a simulated tapper ("Let the spirits knock").
7.3 WHEN the user opens `/face` THE SYSTEM SHALL split one device into a speaker
half and a tap pad, side by side at 1100 px and wider, and request a wake lock.
7.4 WHILE offline THE SYSTEM SHALL serve all routes from the service worker,
which never caches `/api` or `/ws`.

## R8. Settings

8.1 THE SYSTEM SHALL let the user set WPM, Farnsworth, pulse weight, tone pitch
and volume, flash, telegram style, Q-codes, speak replies, speech language,
quick phrases, theme, motion and larger text.
8.2 WHEN stored settings are corrupt or from an older version THE SYSTEM SHALL
repair each invalid field to its default and keep the valid ones.

## R9. Accessibility

9.1 THE SYSTEM SHALL meet WCAG 2.2 AA on every route with zero axe-core
violations, in both themes.
9.2 THE SYSTEM SHALL make the tap pad operable by pointer, touch and keyboard
(Space or Enter to key, ArrowRight to accept, Backspace to erase).
9.3 WHEN the route changes THE SYSTEM SHALL move focus to the page heading and
provide a skip link.
9.4 WHERE the user prefers reduced motion THE SYSTEM SHALL stop decorative
animation (ectoplasm hidden, candles still) without hiding information.
9.5 THE SYSTEM SHALL hide decorative art from assistive technology.

## R10. Security and privacy

10.1 THE SYSTEM SHALL validate every REST body and WebSocket frame against the
protocol schemas and reject unknown fields with a typed error.
10.2 THE SYSTEM SHALL never write message text, predictions context or tokens
to logs.
10.3 THE SYSTEM SHALL rate limit each REST route per IP and each socket per
connection, returning 429 with `Retry-After`.
10.7 THE SYSTEM SHALL take the client IP from exactly one proxy header chosen
by `TRUST_PROXY`: `fly` reads only `Fly-Client-IP`, `xff` reads the
`X-Forwarded-For` entry `TRUST_PROXY_HOPS` places from the right, and `none`
reads the socket address, so a client cannot choose its own rate-limit key.
10.4 THE SYSTEM SHALL send CSP, nosniff, frame DENY, Referrer-Policy, COOP,
CORP and Permissions-Policy headers, and HSTS in production.
10.5 IF a static path contains traversal, dotfiles, NUL or backslashes THEN THE
SYSTEM SHALL refuse it.
10.6 THE SYSTEM SHALL read secrets only from environment variables and never
expose them to the browser.

## R11. Performance and operations

11.1 THE SYSTEM SHALL schedule output from one clock with no per-element timers
that drift.
11.2 THE SYSTEM SHALL ship as one container that serves the web app, REST API
and WebSocket, with `GET /api/health` for health checks.
11.3 WHEN the server receives SIGTERM THE SYSTEM SHALL stop accepting work and
exit within 10 seconds.
11.4 THE SYSTEM SHALL keep the whole web bundle under 150 kB gzip.
