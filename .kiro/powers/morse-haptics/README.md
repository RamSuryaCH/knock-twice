# morse-haptics power

A Kiro power in the Agent Plugins format (`plugin.json` plus `skills/`). It
teaches an agent how to design Morse vibration patterns people can feel and how
to decode human taps that drift in speed. It has no MCP server and needs no
credentials.

| Skill | Use it for |
|-------|-----------|
| `skills/design-haptic-pattern/SKILL.md` | WPM and Farnsworth choice, `navigator.vibrate` patterns, chunking, one-clock sync, safe flash |
| `skills/tune-adaptive-decoder/SKILL.md` | Dot and dash thresholds, learned unit, gestures, property tests with generated tap timing |

Install in Kiro: Powers panel, Add Custom Power, Import power from a folder,
then pick `.kiro/powers/morse-haptics`. It activates on keywords such as
"morse", "haptics", "navigator.vibrate" and "tap decoder".
