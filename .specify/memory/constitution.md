<!--
SYNC IMPACT REPORT
==================
Version Change: (none) → 1.0.0 (initial ratification)
Modified Principles: N/A — initial creation
Added Sections:
  - Core Principles (5 principles)
  - Technology Stack Constraints
  - Development Workflow
  - Governance
Removed Sections: N/A
Templates Reviewed:
  - .specify/templates/plan-template.md      ✅ compatible — no principle-driven changes required
  - .specify/templates/spec-template.md      ✅ compatible — no principle-driven changes required
  - .specify/templates/tasks-template.md     ✅ compatible — no principle-driven changes required
  - .github/prompts/*.prompt.md              ✅ compatible — generic guidance, no agent-specific conflicts
Follow-up TODOs: none — all placeholders resolved
-->

# Micro-Quiz Constitution

## Core Principles

### I. Minimalism First

This project MUST resist scope creep at every level. New capabilities are only
introduced when a concrete, immediate use case demands them. Specifically:
- A single DynamoDB table serves all persistence needs; no additional tables
  may be added without a documented justification and constitution amendment.
- Answer correctness logic MUST remain hard-coded until an explicit requirement
  for dynamic answer management is approved.
- No infrastructure component (queue, cache, additional Lambda, etc.) may be
  added "just in case." YAGNI is the default decision rule.

**Rationale**: The project's stated goal is a *very minimalist* architecture.
Keeping the footprint small reduces operational burden, cost, and cognitive
overhead for a solo or small-team educational tool.

### II. Serverless-Native

All compute MUST be delivered via AWS Lambda. Long-running servers, containers
(outside local development), or self-managed EC2 instances are not permitted in
production. Infrastructure MUST be defined in the SAM `template.yaml`; manual
console provisioning is not allowed for production resources.
- The submission path MUST use API Gateway → Lambda.
- The grading path MUST use EventBridge Scheduler → Lambda.

**Rationale**: Lambda + EventBridge exactly matches the stated architecture.
Keeping to these primitives ensures the local development story (SAM + LocalStack)
remains valid without additional tooling.

### III. Local-First Development (NON-NEGOTIABLE)

Every developer MUST be able to run the full system locally without an AWS
account. Specifically:
- DynamoDB MUST be reachable at `http://localhost:4566` via LocalStack during
  local runs and integration tests.
- The REST Lambda MUST be invokable via `sam local start-api` without any
  live-AWS dependency.
- Integration tests MUST start LocalStack via `@testcontainers/localstack`
  rather than assuming a pre-running instance, so they are self-contained.
- AWS SDK clients MUST read `AWS_ENDPOINT_URL` (or equivalent override) so
  the same code targets LocalStack locally and AWS in production.

**Rationale**: Local-first development removes AWS cost/latency from the
feedback loop and makes the project runnable in CI without credentials.

### IV. Test-Driven Grading Logic

Grading logic (the EventBridge Lambda) MUST have unit tests written *before*
implementation, following a strict Red → Green → Refactor cycle:
1. Write unit tests covering each answer-correctness rule.
2. Confirm tests fail.
3. Implement the hard-coded answer array and evaluation function.
4. Confirm tests pass; then refactor if needed.

Integration tests MUST cover the full round-trip: submission → DynamoDB write
→ grading Lambda execution → DynamoDB update (correct/incorrect flag).

**Rationale**: Grading logic is the core business rule of the app. Bugs here
directly affect the educational outcome and are silent if untested.

### V. Single Bounded Domain — One Repo, Clear Separation

The project MUST remain a single monorepo containing exactly two Lambda
handlers, one SAM template, and one test suite. Handler responsibilities
MUST NOT overlap:
- `answer-submission` handler: receive HTTP POST, validate input, write one
  DynamoDB record (studentId, questionId, answers), return HTTP 200/4xx.
- `grading-scheduler` handler: read ungraded records, evaluate against
  hard-coded answers, update records with result. No HTTP concerns.

Cross-handler shared code (e.g., DynamoDB client factory, types) MUST live
in `src/shared/` and MUST NOT duplicate between handlers.

**Rationale**: Maintaining a clear bounded context prevents the two Lambdas
from becoming entangled, enabling independent testing and future extraction
into separate repos if the domain grows.

## Technology Stack Constraints

The following stack is fixed for this project. Deviations require a constitution
amendment:

- **Runtime**: Node.js 20.x (LTS) with TypeScript (strict mode enabled)
- **IaC**: AWS SAM (`template.yaml`) — no CDK or Terraform
- **Database**: Amazon DynamoDB (single table: `quiz-answers`)
- **Scheduling**: Amazon EventBridge Scheduler
- **Local AWS**: LocalStack via `@testcontainers/localstack`
- **Test framework**: Jest with `ts-jest`
- **Package manager**: npm (no yarn or pnpm without amendment)
- **Node version management**: `.nvmrc` MUST be present in the repo root

All `@aws-sdk/client-*` packages MUST use v3 modular clients; v2 (`aws-sdk`)
is prohibited.

## Development Workflow

1. **Branch strategy**: feature branches off `main`; `main` is always deployable.
2. **PR gate**: All tests (unit + integration) MUST pass in CI before merge.
3. **CI environment**: GitHub Actions runs `sam build` and integration tests
   against LocalStack (no live AWS credentials required in CI).
4. **Local run sequence**:
   - `npm install`
   - `npm test` (spins LocalStack via testcontainers, runs all tests, tears down)
   - `sam local start-api` (for interactive REST testing)
5. **Deployment**: `sam deploy` to a named AWS environment using a
   `samconfig.toml`; manual `aws` CLI deployments are not permitted.
6. **Secrets**: No credentials or secret values MUST be committed. Use
   environment variables resolved at Lambda runtime via AWS SSM or
   environment variable injection in `template.yaml`.

## Governance

This constitution supersedes all other documented practices in this repository.
Any practice not covered here defaults to the spirit of **Principle I (Minimalism
First)**.

- Amendments MUST be made via a PR that updates this file, increments the
  version following semantic versioning rules (MAJOR/MINOR/PATCH), and
  documents the change in the Sync Impact Report comment above.
- All PRs that add infrastructure, dependencies, or new Lambdas MUST include
  a reference to the constitution principle they satisfy.
- Complexity MUST be justified; "nice to have" is not a valid justification.
- Compliance is reviewed on every PR by the author (self-review checklist)
  and confirmed by a peer reviewer.

**Version**: 1.0.0 | **Ratified**: 2026-04-23 | **Last Amended**: 2026-04-23
