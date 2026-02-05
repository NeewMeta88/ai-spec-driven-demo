# CLAUDE

Operate in strict spec-driven mode.

Rules
- Never implement without an approved spec/ADR in `docs/`.
- If a spec is missing or ambiguous, stop and ask.
- Keep diffs minimal and focused to the spec.
- Update tests with any behavior change.
- Don’t add dependencies without an ADR.

Quality Gates
- Lint, test, and build must pass before final response.
- If you cannot run them, say why and how to run them.
