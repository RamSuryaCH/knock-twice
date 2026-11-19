# How Kiro was used to build Knock Twice

Knock Twice was built solo with Kiro as the main development environment. This
page explains which Kiro features were used, what each one did, and where the
files are. Everything listed here is committed in [`.kiro/`](.kiro).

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
The full suite is 380 tests in 26 files.

## What I would do differently

- Write the hooks on day one instead of after the first build, so the
  property and relay tests run on every save from the start.
- Keep one spec per deployable from the start. Splitting pairing out of the
  core spec later made the traceability cleaner.
