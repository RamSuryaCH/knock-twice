---
inclusion: auto
name: writing-style
description: Rules for README, docs, Devpost, blog and social copy. Use when writing or editing any Markdown or user-facing text.
---

# Writing style

- Plain English, short sentences, active voice.
- No em dashes. Use a period, a comma or parentheses instead.
- No emoji in Markdown or JSON.
- No real personal data except the author name. Use placeholders such as
  `[email]` and `[name]`.
- State real numbers from the code and test output (test counts, WPM range,
  frame limits). Never round up a claim.
- Say what does not work yet (for example: no vibration on iOS Safari, rooms
  are in memory on one instance).
- Describe Knock Twice on its own terms. Do not compare it with other projects.
- Run `node scripts/check-prose.mjs` before committing docs.
