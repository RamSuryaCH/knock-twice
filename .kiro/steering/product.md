---
inclusion: always
description: What Knock Twice is, who it serves, and the product rules every change must respect.
---

# Product: Knock Twice

Knock Twice is a two-way conversation bridge for deafblind people. A hearing,
sighted person speaks or types. The words are shortened into telegram style and
delivered to the deafblind reader as Morse code: phone vibration, an optional
tone, and an optional screen flash. The reader answers by tapping anywhere on
the screen. The app learns the reader's rhythm, decodes the taps, and speaks
the reply aloud.

It is the telegraph raised from the dead (India sent its last telegram on
14 July 2013) and dressed as a Victorian seance, because a seance is the oldest
story about knocking to be heard.

## Users

- **Reader**: deafblind or deaf and low-vision. Feels Morse, taps replies.
  Cannot rely on sight or sound. Often already knows tactile Morse on a palm.
- **Speaker**: family member, carer, shopkeeper, doctor. Hearing and sighted,
  usually does not know Morse.
- **Learner**: anyone trying the tutorial or the judge tour on a laptop.

## Modes (routes in `apps/web/src/App.tsx`)

| Route | Mode | Needs backend |
|-------|------|---------------|
| `/` | Landing, story and live Morse demo | No |
| `/tutorial` | Five lessons: E, T, SOS, HI, YES | No |
| `/tour` | 60 second judge loop: "Are you okay?" to "R U OK?", reply "yes" | No (uses `/api/compress` when present) |
| `/face` | Face to face on one device: speaker half plus tap pad | No |
| `/pair`, `/join/:code`, `/room/:code` | Two devices paired by room code or QR | Yes (`/ws`) |
| `/settings` | Speed, Farnsworth, pulse weight, tone, flash, telegram style, theme, motion | No |

## Product rules

1. **The reader is the primary user.** Every screen used by the reader must be
   fully operable with no sight and no hearing: one large tap target, haptic
   confirmation, no timing that the reader did not choose.
2. **Offline first.** Everything except pairing works without a network. AI
   compression always has a deterministic on-device fallback.
3. **No accounts, no tracking.** Room codes are short-lived; message text is
   never logged.
4. **Flash is opt-in.** Screen flash is off by default, requires an explicit
   acknowledgement, and is rate limited to 3 onsets per second (WCAG 2.3.1).
5. **Honest claims.** Vibration works on Android Chrome; iOS Safari has no
   vibration API, so the app says so and falls back to tone and flash.
