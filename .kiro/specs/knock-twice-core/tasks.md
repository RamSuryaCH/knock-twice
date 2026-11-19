# Implementation plan: Knock Twice core

- [x] 1. Scaffold the monorepo
  - [x] 1.1 Root `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json` (strict, NodeNext, noUncheckedIndexedAccess)
  - [x] 1.2 Root `vitest.config.ts` with projects for every workspace
  - [x] 1.3 MIT `LICENSE`, `.gitignore` that keeps `.kiro/` tracked
  - _Requirements: R11.2_

- [x] 2. Morse codec and alphabet (`packages/morse-core/src/alphabet.ts`, `codec.ts`)
  - [x] 2.1 ITU table, prosigns, reader shortcuts, collision test
  - [x] 2.2 `normalizeText`, `encode`, `decode`, `toMorseString`, `symbolsFromMorse`
  - [x] 2.3 Property: round trip for any supported text
  - _Requirements: R1.1, R1.2, R1.3, R1.4, R1.5_

- [x] 3. Timing and vibration patterns (`timing.ts`)
  - [x] 3.1 PARIS and Farnsworth timing models
  - [x] 3.2 `patternFromText`, `timelineFromSymbols`, `estimateDurationMs`
  - [x] 3.3 `vibrationChunks` with 99 entry and 10 s limits split at word gaps
  - [x] 3.4 Properties: alternating positive patterns, contiguous timeline, chunk reassembly
  - _Requirements: R2.1, R2.2, R2.3, R2.4, R2.5_

- [x] 4. Adaptive decoder (`adaptive-decoder.ts`)
  - [x] 4.1 `press`, `release`, `tick`, `endMessage` with learned unit
  - [x] 4.2 Long hold ends the message; 8 dots erase the previous character
  - [x] 4.3 Events: symbol, letter, word, correction, longHoldArmed, end
  - [x] 4.4 Properties: 5 to 30 WPM with 20 percent jitter, calibrated follow-up, streamed events agree
  - _Requirements: R4.1, R4.2, R4.3, R4.4, R4.5_

- [x] 5. Prediction and compression (`predict.ts`, `wordlist.ts`, `compress.ts`)
  - [x] 5.1 About 700 authored words and 30 quick phrases; prefix predictor with `learn()`
  - [x] 5.2 `compress` with standard and telegraphese modes and optional Q-codes
  - [x] 5.3 Properties: never longer, never slower, idempotent, encodable; prediction prefix guarantee
  - _Requirements: R4.8, R5.1, R5.2_

- [x] 6. Protocol schemas (`packages/protocol/src`)
  - [x] 6.1 Client and server frame unions, REST bodies, error envelope
  - [x] 6.2 `parseClientMessage` and `parseServerMessage` never throw
  - [x] 6.3 Properties: round trip, disjoint unions, version, extra fields, size limits
  - _Requirements: R10.1_

- [x] 7. AI providers (`apps/server/src/ai`)
  - [x] 7.1 `FallbackProvider` on morse-core
  - [x] 7.2 `BedrockProvider` (Converse over fetch) and `sigv4.ts` checked against AWS vectors
  - [x] 7.3 `ResilientProvider`: timeout, output validation, circuit breaker
  - [x] 7.4 `createProvider` falls back with a warning when credentials are missing
  - _Requirements: R5.3, R5.4, R5.5_

- [x] 8. HTTP API and hardening (`apps/server/src/http`, `security`)
  - [x] 8.1 `/api/health`, `/api/compress`, `/api/predict` (rooms are created over the WebSocket only)
  - [x] 8.2 Token-bucket rate limits, security headers, client IP behind proxies
  - [x] 8.3 Static hosting with SPA fallback and traversal protection
  - [x] 8.4 Redacting JSON logger, graceful shutdown
  - _Requirements: R10.2, R10.3, R10.4, R10.5, R10.6, R11.2, R11.3_

- [x] 9. Output engine (`apps/web/src/output`)
  - [x] 9.1 `planPlayback` and one-clock `Scheduler` with cancel and replay
  - [x] 9.2 Haptic, audio and flash channels; `safeFlashIntervals`
  - [x] 9.3 Capability detection with iOS explanation
  - _Requirements: R3.1, R3.2, R3.3, R3.4, R3.5, R3.6, R3.7, R11.1_

- [x] 10. Tap input (`apps/web/src/input`)
  - [x] 10.1 `TapController` feeds the decoder on key-up only; swipe gestures
  - [x] 10.2 `TapPad` with pointer capture and keyboard keys; live region
  - [x] 10.3 `SpeechInput` with typed fallback and speech replies
  - _Requirements: R4.6, R4.7, R6.1, R6.2, R6.3, R9.2_

- [x] 11. Screens and modes (`apps/web/src/screens`)
  - [x] 11.1 Landing, Tutorial, Tour, Face to face, Settings, Not found
  - [x] 11.2 Settings store with field-level repair
  - [x] 11.3 Service worker that never caches `/api` or `/ws`
  - _Requirements: R7.1, R7.2, R7.3, R7.4, R8.1, R8.2_

- [x] 12. Accessibility pass
  - [x] 12.1 Skip link, focus to h1, labels, `aria-hidden` art, `role="log"`
  - [x] 12.2 Reduced motion and high contrast themes
  - [x] 12.3 axe-core smoke on every route in both themes, zero violations
  - _Requirements: R9.1, R9.2, R9.3, R9.4, R9.5_

- [x] 13. Single container deploy
  - [x] 13.1 Multi-stage `Dockerfile` (non-root, healthcheck), `render.yaml`, `fly.toml`
  - [x] 13.2 `.env.example` for every variable
  - _Requirements: R11.2, R10.6_

- [x] 14. Review fixes v1
  - [x] 14.1 Reject model compressions that drop a negation or a number
  - [x] 14.2 One per-IP model budget shared by `/api/compress` and the relay
  - [x] 14.3 Proxy trust modes `fly`, `xff` (rightmost hop) and `none`
  - [x] 14.4 Absolute `og:image` and `twitter:image` from `PUBLIC_URL`
  - _Requirements: R5.8, R5.9, R10.3, R10.7_

- [x] 15. Review fixes v2
  - [x] 15.1 Meaning check is strict both ways: equal negation count, identical digit runs
  - [x] 15.2 Cache accepted model compressions by (text, mode, qCodes) for 10 minutes; budget charged only on a real model call
  - _Requirements: R5.8, R5.9, R5.10_

- [ ] 16. Post-hackathon
  - [ ] 16.1 Shared RoomStore for more than one instance
  - [ ] 16.2 Field study with deafblind readers and their families
  - _Requirements: R11.2_
