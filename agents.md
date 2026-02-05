# Agents

Spec-driven development is mandatory.

Rules
- Every change starts with a spec (or ADR) in `docs/` and links to it in the PR/commit message.
- No implementation work before the spec is at least Draft and approved by the code owner.
- Specs must include: Problem, Goals/Non-Goals, Requirements, Data/API, Test Plan, Rollout.
- ADRs required for architectural or dependency decisions.

Quality Gates
- `npm run lint`, `npm test`, `npm run build` must pass.
- Prisma schema changes require migration + generated client update.
- Docker build must succeed if Docker-related files changed.
- New endpoints require tests.

Do not bypass gates without an explicit waiver.
