# Demo video script (target 2:45, hard limit 3:00)

**Audio:** voiceover plus the app's own synthesized Morse tones. No music, no
copyrighted audio. Record the screen at 1920 x 1080; record the phone with a
second camera or screen mirroring.

**Before recording:** deployed app open at `[LIVE_URL]`, an Android phone with
vibration on, a laptop in Chrome, Settings at 12 WPM, flash off.

| Time | Shot | Voiceover and on-screen text |
|------|------|------------------------------|
| 0:00 to 0:10 | Black screen. A single tone keys `.... ..` (HI). Fade into the landing page with candles and the spirit board. | "On 14 July 2013, India sent its last telegram." |
| 0:10 to 0:25 | Slow scroll through the four eras on the landing page (1844, 1848, 2013, 2026). | "For deafblind people, Morse never died. Some still talk by tapping it on a palm. But only if you are in the room, and only if you know the code." |
| 0:25 to 0:35 | Title card: "Knock Twice". Click "Feel knock twice"; the planchette glides and the key presses. | "So I raised the telegraph from the dead. Knock Twice turns any phone into a telegraph key you can feel." |
| 0:35 to 1:05 | `/tour`. Voice says "Are you okay?". Text shrinks to "R U OK?" with time saved. Close-up of the phone vibrating in sync with the spirit board. | "A friend speaks. The sentence becomes a telegram, so the reader feels R U OK in half the time. Every letter is a pulse: short and long." |
| 1:05 to 1:25 | Space bar taps YES (`.-.-`). Decoded letters appear; the reply is spoken aloud. Elapsed clock stops. | "The reader answers by tapping anywhere. The app learns their rhythm, decodes it, and speaks the reply. The whole loop takes about fifteen seconds." |
| 1:25 to 1:55 | Two devices. Laptop on `/pair` starts a room; phone scans the QR. Speaker says "Do you want water?". Phone vibrates. Reader taps the WATER shortcut. Laptop speaks "water". | "Two phones, anywhere. Scan a code and talk. Shortcuts like YES, HELP and WATER are one knock each. If the network drops, the room waits and replays what was missed." |
| 1:55 to 2:10 | `/face` split screen; then `/tutorial` lesson SOS; then Settings with high contrast and reduced motion. | "Face to face on one phone. Five short lessons to learn. High contrast, reduced motion, keyboard everything, and flash that can never exceed three per second." |
| 2:10 to 2:35 | Kiro IDE: `.kiro/specs/knock-twice-core/requirements.md` (EARS lines), the property test file, saving a morse-core file and the hook running tests green. Quick pan over steering, agents and the morse-haptics power. | "I built it solo in Kiro, spec first. Each requirement became a property test. Saving the Morse engine runs 15 property tests automatically. A custom agent audits accessibility, and a custom power shares what I learned about haptic Morse." |
| 2:35 to 2:45 | Back to the candle. Tone keys `.-. ..- / --- -.-` then fades. Text: "Knock Twice. Open source. github.com/RamSuryaCH/knock-twice" | "The spirits were never real. The need to be heard always was. Knock twice." |

## Shot checklist

- Phone close-up must show the vibration (hand holding the phone, slight
  motion) since vibration is invisible on a screen recording.
- Show captions for every voiceover line (burned in), so the video is
  accessible too.
- Keep the cursor still during Morse playback.
- Export at 1080p, under 3:00, upload to YouTube as public, then replace
  `[YOUTUBE_URL]` in `README.md` and `docs/devpost.md`.
