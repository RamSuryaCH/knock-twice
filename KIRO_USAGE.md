# How Kiro was used to build Knock Twice

Knock Twice was built solo with Kiro as the main development environment. This
page shows how the project got from an idea to a working product, where Kiro
changed the plan, and which Kiro features did which job. Every file mentioned
is committed, so each claim can be checked.

## The AI development strategy in one paragraph

Plan first, then build in gated slices, then let independent agents attack the
result. Kiro broke the idea into four features with testable acceptance
criteria ([`docs/build-log/plan/`](docs/build-log/plan)). Each feature had to
pass typecheck, tests and build before the next one started. Steering kept the
agent inside the product rules (the deafblind reader comes first, AI is never
the only path), and hooks re-ran the property tests on every save. Then a
separate reviewer agent read the whole diff as an adversary, and its findings
were fixed with a test per fix before any new feature was added.

## How it got here: the build in eight commits

| Commit | Step | What Kiro did |
|--------|------|---------------|
| `0e2630c` | Engine and protocol | Wrote the Morse engine and zod schemas property-first. The I/TT ambiguity (below) surfaced here. |
| `cfd83ab` | Server | Relay, AI provider with fallback, own SigV4 signer checked against AWS test vectors. |
| `2b51f50` | Web app | Tap pad, haptics, pairing, tutorial. Playwright MCP drove every route. |
| `c656954` | Kiro artifacts | Specs, steering, hooks, agents, power and docs written from what the code actually does. |
| `c1cff91` | Review v1 fixes | The reviewer agent returned **NEEDS_CHANGES with 9 issues** ([review](docs/build-log/review-v1.md), [fixes](docs/build-log/fixes-v1.md)). All 9 fixed; each fix was mutated back to prove its test fails (7 of 7 mutants killed). |
| `338b73e` | Review v2 fixes | 5 smaller regressions caused by the v1 fixes ([review](docs/build-log/review-v2.md), [fixes](docs/build-log/fixes-v2.md)). |
| `3b34ecf` | Kiroween redesign | The seance-telegraph night, bound by the design and accessibility steering. |
| `7a18cc2` | Three parallel subagents | 3D seance table, Ghost hunt and haunted telegrams built at the same time under file contracts. |

Review v3 ([review](docs/build-log/review-v3.md)) approved the build and left
two low issues, which were fixed in the final polish pass with a test each.

## Where Kiro surprised me

1. **A property test proved my requirement was impossible.** I asked for a
   decoder that reads any message at any speed from 5 to 30 WPM. fast-check
   shrank a failure to one letter: `I` tapped slowly is exactly `TT` tapped
   fast. No decoder can tell them apart without knowing the speed. Kiro did
   not weaken the test. It narrowed requirement R4.2 to messages with at least
   one dot and one dash, and added R4.3 (decode correctly after calibration)
   with its own property.
2. **The reviewer agent found a privacy bug I would have shipped.** When a
   reader left a room, the next person to take the seat received the previous
   reader's last 50 messages. Nothing failed, because every test used one
   reader. The fix, seat-scoped history, now has a test where a stranger joins
   after a leave and receives nothing.
3. **It found that my "Delivered" label was lying.** After the privacy fix,
   messages deleted with a freed seat still showed "Delivered". That led to
   honest receipts: "Waiting for the reader", "Delivered" only after the reader
   really received it, and "Not delivered" when it was deleted unread.
4. **It caught that nothing stopped the AI from changing meaning.** Model
   output was accepted on length alone, so a reply like "WANT WATER" for "I do
   not want water" would have passed. Kiro added a meaning
   check: the output must keep exactly the negations and numbers of the input,
   or the deterministic fallback is used. For a reader who cannot double-check
   by sight or sound, this is a safety rule.
5. **The browser test found a bug that only a real phone would show.**
   Playwright's own delay pushed a 90 ms test press over the dot-dash line.
   The cause was real: presses were timed when the handler ran, not when the
   finger moved. On a busy phone a dot could become a dash. Presses are now
   timed from each input event's `timeStamp`.

## Kiro features at a glance

| Kiro surface | Count | Used for |
|--------------|-------|----------|
| Specs | 2 | EARS requirements that became property tests, with full traceability |
| Steering | 8 | Product, stack, Morse domain, accessibility, security and writing rules, loaded only when relevant |
| Hooks | 8 | Property tests on save, a11y review on save, docs and spec sync, prose guard, secret-file guard |
| Custom agents | 3 | Morse timing expert, read-only accessibility auditor, seance designer |
| Subagents | 3 in parallel, plus a reviewer | Parallel feature builds under file contracts; adversarial review rounds |
| MCP | 2 active | Playwright for real-browser checks and screenshots, Context7 for current docs |
| Powers | 1 | `morse-haptics`, reusable skills for anyone building haptic Morse |
| Kiro Crew | 1 nightly job | Unattended night watch: tests, build and the axe-core browser suite; its first run caught a flaky check |

The sections below are the detailed reference for each one.

## 1. Spec-driven development

The project started as a plan, not as code. Kiro's agent broke the idea into
four features (engine and protocol, server, web app, docs), each with steps and
testable acceptance criteria, and built them one at a time with a build and
test gate between them. That plan is recorded as two Kiro specs:

| Spec | Files | Scope |
|------|-------|-------|
| `knock-twice-core` | [requirements](.kiro/specs/knock-twice-core/requirements.md), [design](.kiro/specs/knock-twice-core/design.md), [tasks](.kiro/specs/knock-twice-core/tasks.md) | 11 requirement groups in EARS form: encoding, timing, output channels, adaptive decoding, AI compression with fallback, speech, offline modes, settings, accessibility, security, performance |
| `pairing-protocol` | [requirements](.kiro/specs/pairing-protocol/requirements.md), [design](.kiro/specs/pairing-protocol/design.md), [tasks](.kiro/specs/pairing-protocol/tasks.md) | Rooms, seats, delivery, resume, validation, privacy |

How the spec shaped the code:

- **EARS criteria became tests.** For example R4.2 ("decode messages that
  contain at least one dot and one dash correctly at 5 to 30 WPM with up to 20
  percent jitter") is a fast-check property in
  `packages/morse-core/tests/property/morse-core.property.test.ts`. The
  design's testing table maps each property name to its requirement.
- **The spec caught a real ambiguity.** Writing R4.2 as a property exposed that
  an all-dot or all-dash message cannot be decoded at an unknown speed (`I` at
  speed u is identical to `TT` at 3u). Instead of weakening the test, the
  requirement was narrowed and R4.3 (learned speed after calibration) got its
  own property.
- **Tasks trace back.** Every top-level task in `tasks.md` ends with
  `_Requirements: Rx.y_`, so any file can be traced to the reason it exists.
- **Design covers every pillar.** `design.md` has C4 context and container
  diagrams, sequence diagrams for speak to vibrate and tap to speech, error
  handling per requirement, a Well-Architected table and a cost model written
  as drivers.

## 2. Steering

Eight steering files in [`.kiro/steering/`](.kiro/steering) keep the agent
consistent across sessions. Three load always; four load only when matching
files are open; one loads by description.

| File | Inclusion | Why it exists |
|------|-----------|---------------|
| `product.md` | always | The reader is the primary user. Offline first, flash opt-in, honest claims about iOS. |
| `tech.md` | always | Pinned stack, commands, "AI is never the only path", no SDK for Bedrock. |
| `structure.md` | always | Package boundaries and naming. |
| `accessibility.md` | fileMatch `apps/web/src/**/*.tsx`, CSS | Tap pad semantics, live regions, flash limiter, contrast. |
| `design-system.md` | fileMatch styles, visuals, screens | Seance-telegraph look, tokens, one-clock motion. |
| `morse-domain.md` | fileMatch morse-core, input, output | PARIS and Farnsworth timing, decoder rules, compression invariants. |
| `server-security.md` | fileMatch server, protocol, deploy config | Validation, limits, redaction, resume tokens, origin checks. |
| `writing-style.md` | auto (by description) | No em dashes, no emoji, real numbers, no comparisons. |

The fileMatch split matters: the Morse timing rules are long, and loading them
only while editing the engine keeps the rest of the conversation focused.

## 3. Agent hooks

Hook files in [`.kiro/hooks/`](.kiro/hooks) use the current `version: "v1"`
JSON format.

| Hook | Trigger | Action |
|------|---------|--------|
| `pbt-on-core-save.json` | PostFileSave on `packages/morse-core/src/*.ts` | Runs the morse-core project: 69 unit tests and 15 properties at 250 runs, in about a second |
| `relay-tests-on-save.json` | PostFileSave on server `ws`, `rooms`, `ai` | Runs the server project, including real-socket tests |
| `protocol-schema-sync.json` | PostFileSave on `packages/protocol/src` | Agent checks both ends of the wire, backward compatibility, and the pairing spec |
| `a11y-guard.json` | PostFileSave on `apps/web/src/**/*.tsx` | Agent reviews the file against the accessibility steering |
| `docs-sync.json` | PostFileSave on `config.ts`, `.env.example`, deploy files | Agent keeps the README env table matching the zod config |
| `spec-sync.json` | Stop | Agent keeps `tasks.md` checkboxes honest |
| `prose-guard.json` | Stop | Runs `scripts/check-prose.mjs`: no em dashes, no emoji, `.kiro` JSON parses |
| `guard-secret-files.json` | PreToolUse on write tools | `scripts/guard-secret-write.mjs` blocks writes to `.env` files and private keys |

The hooks were added once the code layout settled, so they guard ongoing work
rather than the first build. The property-test hook gives the fastest signal:
decoder thresholds are easy to tweak and hard to reason about, and fast-check
prints the failing seed and the shrunk input on the first save that breaks an
invariant.

## 4. Custom agents

Three project agents in [`.kiro/agents/`](.kiro/agents), in the Markdown
format (front matter for config, body for the system prompt):

- **`morse-timing-expert`**: owns `packages/morse-core`. Starts from a
  requirement, writes the property first, keeps the package pure. Shell access
  is limited to vitest, build, typecheck and git status.
- **`accessibility-auditor`**: read-only (no write tool). Uses the Playwright
  MCP server to drive each route by keyboard and reports WCAG issues with fixes.
- **`seance-designer`**: the visual language. Bound by the design system and
  accessibility steering so decoration never gets in the reader's way.

Each agent loads only the steering it needs through `resources`, because custom
agents do not include steering automatically.

### Parallel subagents for the Kiroween redesign

The second design pass ran three subagents in parallel, each with a written
file contract (the files it may create, and the shared files it must not touch).
The 3D seance table, Haunted telegrams and Ghost hunt were built at the same
time without merge conflicts. The lead agent then wired the routes, the
navigation and the landing page, and ran the full test and browser suite on the
result. Each subagent had to deliver its own pure logic module with fast-check
properties, so every new feature arrived with tests, not just a screen.

The browser smoke test also found a real timing issue. A 90 ms test key press
landed on the decoder's dot-dash boundary once Playwright's own delay was
added. The fix was to time presses from each input event's `timeStamp`
instead of the moment the handler runs. A busy main thread can no longer
stretch a dot into a dash on a real phone, and a unit test covers it.

## 5. MCP

[`.kiro/settings/mcp.json`](.kiro/settings/mcp.json) holds credential-free
servers, pinned to exact versions:

- **Playwright** (`@playwright/mcp@0.0.86`): driving the running app in a
  real browser to check layouts at phone width and keyboard-only flows. The
  README screenshots in `docs/screenshots/` come from Playwright as well.
- **Context7** (`@upstash/context7-mcp@4.7.3`): looks up current docs for Hono,
  ws, React 19 and Vite 7 instead of relying on memory.
- **GitHub**: present but `disabled: true`, because it needs a personal token
  from the environment. No secret is in the file.

## 6. A custom power

[`.kiro/powers/morse-haptics/`](.kiro/powers/morse-haptics) is a Kiro power in
the Agent Plugins format (`plugin.json` plus `skills/`). It packages what this
project learned so any Kiro user can build Morse haptics:

- `design-haptic-pattern`: timing choice, `navigator.vibrate` rules, chunking
  at 99 entries and 10 seconds, one-clock sync, the WCAG flash limit.
- `tune-adaptive-decoder`: geometric-mean thresholds (sqrt 3 and sqrt 21
  units), the dot-only ambiguity, gestures, and how to property-test generated
  human tapping.

## 7. Property-based testing

Kiro specs treat correctness properties as first-class. This repo has 40
fast-check properties: the engine (15 at 250 runs), the protocol (12 at 300
runs), the relay (3: random frame sequences never crash the hub, every message
is acked exactly once and delivered in order, and the same against a real
socket), haunted telegram links (4: round trip, never throws on arbitrary
input, only encodable output, cleaning is idempotent) and Ghost hunt (6: same
seed and actions give the same game, score never drops, candles stay between 0
and 3, the game ends exactly when it should, calm mode never loses a candle).
The full suite is 387 tests in 27 files.

## 8. Kiro Crew: a night watch that keeps working after I stop

Hooks guard the code while I am editing. Kiro Crew guards it while I am not.
A Crew cron job runs [`scripts/night-watch.sh`](scripts/night-watch.sh) at
02:00 IST every night: typecheck, the full test suite, a production build,
then the axe-core browser suite (every route, two browsers pairing and talking)
against that build, plus `/api/health` on the live site when `LIVE_URL` is set.
It never edits the repo, and it alerts after the first failed night.

```bash
kirocrew cron add 'knock-twice-night-watch' 'Nightly typecheck, tests, build and axe-core smoke' \
  --cron '0 2 * * *' --timezone Asia/Kolkata --alert-after 1 --timeout-secs 900 \
  --command "cd <repo> && ./scripts/night-watch.sh"
```

What happened when I set it up:

- My first version was an agent job: a Crew agent would run the script and
  open a GitHub issue on failure. Its first run ended when the model provider
  shut down mid-turn. That taught me to keep a check that must run every night
  free of a model. The job is now a zero-token `--command` job, so it costs
  nothing and cannot fail for model reasons.
- **Its first real run failed, and it was right to.** The tutorial check in the
  browser suite reported `decoded "Tap"`: a Space press that never registered.
  I had seen that failure once before and dismissed it, because the next run
  passed. Crew hit it again on an unattended run, so it was a flaky check, not
  bad luck. The smoke test now waits for the renderer to go idle before
  pressing, and if a press is still dropped it retries once and prints a
  `NOTE` line, so the flake stays visible instead of being hidden.

GitHub Actions ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) runs
the same gate on demand.

## 9. The final polish: three subagents, two skills, one file contract each

For the last design pass I first screenshotted every route at 1440 px and at
390 px phone width and reviewed them by eye. The landing page was 10,762 px
tall on a phone, the footer was a paragraph, and the reader's key in face to
face mode sat about 1,000 px below the top of the screen. Three subagents then
worked in parallel, each limited to its own files and its own new CSS file:

| Subagent | Skill loaded | Result |
|----------|--------------|--------|
| Landing | `emil-design-eng` | A "Who sits at the table" section, graves as a swipeable row on phones, compact cards, charms and the device check merged into "Built to be trusted", a quiet "Built with Kiro" strip. Phone height down from 10,762 px to 8,123 px. |
| Shell | `emil-design-eng` | Footer links (source, this page, accessibility statement, report a problem), Morse line that breaks only between words, 44 px nav pills, a 404 page with the three core tasks. |
| Conversation screens | `break-ui` | 15 worst-case breakages fixed, for example six room code tiles needing 261 px inside a 240 px card at 320 px, a long URL widening the thread, a whitespace-padded pasted room code, Enter sending while a message was still keying, and a "Go to the reader's key" button on phones. 6 new tests. |

The first dispatch went to an agent type that had no file or shell tools, and
all three said so instead of pretending to finish. I re-sent the same briefs to
the general agent. Afterwards I rebuilt, ran the full suite and the axe-core
browser suite, and checked the new screenshots. One phone footer layout bug
was left, which I fixed by hand.

## What I would do differently

- Write the hooks on day one instead of after the first build, so the
  property and relay tests run on every save from the start.
- Keep one spec per deployable from the start. Splitting pairing out of the
  core spec later made the traceability cleaner.
