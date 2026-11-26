# Demo video script (target 2:50, hard limit 3:00)

The video is scored on one question: does it show the project working end to
end, with a clear pitch? So it follows the order a judge thinks in: the
problem, the product working on real devices, how Kiro built it, and why it
matters. Every claim on screen is something the viewer sees happen.

**Audio:** voiceover plus the app's own synthesized Morse tones. No music, no
copyrighted audio. Burned-in captions for every line, so the video is
accessible too.

**Kit:** the deployed app at `[LIVE_URL]`, an Android phone with vibration on
(iPhones have no vibration API), a laptop in Chrome, a second camera or phone
for the hand shots, Settings at 12 WPM, flash off. Record the screen at
1920 x 1080.

## Shot list

| Time | Shot | Voiceover and on-screen text |
|------|------|------------------------------|
| 0:00 to 0:12 | **Cold open, no UI.** Close-up of a hand resting on an Android phone. The phone buzzes `.-. ..- / --- -.-` (R U OK). Caption: "This hand just read a question." | "This hand just read a question. No sight. No sound. Just touch." |
| 0:12 to 0:30 | **The problem.** Slow scroll through the graveyard headstones on the landing page (1844, 1848, 2013, 2026). | "Deafblind people talk through touch: signs in the hand, letters on the palm, and for some, Morse code. All of it needs the other person in the room, and fluent. A phone can vibrate, listen and speak. Almost nothing uses it to hold that conversation." |
| 0:30 to 0:40 | **The idea.** Landing hero. Click "Knock on the door"; two knocks, the spirits answer YES. Title card "Knock Twice". | "India sent its last telegram in 2013. I raised the telegraph from the dead. Knock Twice turns any phone into a telegraph you feel." |
| 0:40 to 1:20 | **The core loop, on two real devices.** Laptop on `/pair` starts a room; phone scans the QR. Speaker says "Do you want water?". On screen it shortens to the telegram form. Cut to the hand on the phone buzzing. The reader taps the WATER shortcut. The laptop speaks "water". The speaker's thread flips to "Delivered". | "A friend speaks. Knock Twice shortens it to telegram style so it is felt in about half the time, and the reader feels every letter as a pulse. They answer by tapping anywhere, at their own speed. The app learns their rhythm, and the reply comes back as a voice. Delivered means delivered: the label only changes when the reader really felt it." |
| 1:20 to 1:35 | **It survives real life.** Turn the phone's Wi-Fi off. Speaker sends "Back in 5 minutes". Thread shows "Waiting for the reader". Wi-Fi back on; the phone buzzes; the label turns "Delivered". | "Networks drop. The room waits, replays what was missed in order, and the speaker always knows the truth." |
| 1:35 to 1:50 | **Built for this reader.** Quick cuts: `/face` on one phone, `/tutorial` lesson SOS, Ghost hunt with "Feel each ghost" on, Settings with high contrast and reduced motion. | "Face to face on one phone, five short lessons, and a practice game you can play by touch alone. Zero accessibility violations on every screen, and flash that can never pass three per second." |
| 1:50 to 2:35 | **How Kiro built it.** In Kiro: `requirements.md` with R4.2 highlighted. Then the property test file. Save a morse-core file; the hook runs; show the shrunk counterexample `I` versus `TT` (record this by temporarily widening the test to all-dot input, then revert). Then `docs/build-log/review-v1.md` with "NEEDS_CHANGES, 9 issues" visible, then the privacy issue line. Then the commit list. | "I built it solo in Kiro, spec first, and Kiro kept proving me wrong. I asked for a decoder that reads any message at any speed. The property test shrank my requirement to one letter: I tapped slowly is TT tapped fast. No decoder can tell them apart, so the spec changed, not the test. Then a reviewer agent found that a new reader could see the last person's messages. Nine issues, each fixed with a test that fails without the fix. Steering kept every change on the reader's side; hooks re-ran 15 property tests on every save." |
| 2:35 to 2:50 | **Close.** Back to the hand on the phone. It buzzes `-.- -. --- -.-. -.-` (KNOCK). Text: "Knock Twice. Free, open source, works offline. github.com/RamSuryaCH/knock-twice" | "In 1848 the spirits that knocked were a hoax. The need to be heard was always real. Knock twice." |

## Recording notes

- The hand shots carry the whole video. Vibration is invisible on a screen
  recording, so film the phone in a hand with a second camera, close enough
  to see it move, and keep the tone on so the viewer hears the rhythm too.
- Record the two-device loop in one take if possible. A cut in the middle of
  the core loop makes it look staged.
- Keep the cursor still during Morse playback.
- The Kiro section should show real files and a real hook run, not slides.
- Export at 1080p, under 3:00, upload to YouTube as public, then replace `[YOUTUBE_URL]` in `README.md` and `docs/devpost.md`.
