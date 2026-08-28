# CLAUDE.md

## Mandatory: Superpowers skill workflow

All work in this repository must go through the Superpowers skill system,
starting with `superpowers:using-superpowers`. It decides which skill
applies and when — brainstorming, TDD, systematic-debugging,
verification-before-completion, and the rest. Do not skip skill invocation
because a change looks small or "obvious."

## Mandatory: persist specs and plans

Every design, spec, or plan produced while working in this repo must be
written to disk and committed — not left only in chat history. This
includes the short in-chat design from a "bounded"-classified brainstorming
task, not just full written specs from "architectural" work.

- Specs/designs → `docs/superpowers/specs/YYYY-MM-DD-<topic>-design.md`
- Plans → `docs/superpowers/plans/YYYY-MM-DD-<feature-name>.md`

If a skill's normal flow wouldn't otherwise write one of these to disk,
write a short one anyway before implementing.

## Project context

See `spec.md` for the full system design and `README.md` for build order
status and usage.
