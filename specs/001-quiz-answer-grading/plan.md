# Implementation Plan: Quiz Answer Submission and Grading

**Branch**: `feature/micro-quiz-init` | **Date**: 2026-04-23 | **Spec**: [spec.md](spec.md)
**Input**: Feature specification from `/specs/001-quiz-answer-grading/spec.md`

## Summary

Implement a two-Lambda serverless system on AWS: (1) a REST Lambda behind API
Gateway that validates and persists student quiz answer submissions to a single
DynamoDB table, and (2) a scheduled Lambda triggered by EventBridge Scheduler
that scans all pending submissions, evaluates them against a hard-coded answer
key, and marks each record correct or incorrect. All compute runs on Node.js
20.x TypeScript, infrastructure is defined in SAM `template.yaml`, and the
full system is runnable locally via `sam local start-api` + LocalStack.

## Technical Context

**Language/Version**: Node.js 20.x (LTS), TypeScript 5.x (strict mode)
**Primary Dependencies**: `@aws-sdk/client-dynamodb`, `@aws-sdk/lib-dynamodb`, `@types/aws-lambda`
**Storage**: Amazon DynamoDB — single table `quiz-answers`; PK = `studentId` (S), SK = `questionId` (S)
**Testing**: Jest with `ts-jest`; unit tests + integration tests via `@testcontainers/localstack`
**Target Platform**: AWS Lambda (2× functions) — API Gateway (REST) + EventBridge Scheduler
**Project Type**: serverless / AWS SAM
**Performance Goals**: Submission response < 3 s under normal load (SC-001)
**Constraints**: Grading must be idempotent (safe to re-run); no batch-size cap on pending records
**Scale/Scope**: v1 minimal — single region, no auth, no rate limiting

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| # | Principle | Status | Notes |
|---|-----------|--------|-------|
| I | **Minimalism First** — single DynamoDB table, YAGNI | ✅ PASS | One table (`quiz-answers`), no GSI for v1 (full-table scan for pending records is acceptable at this scale), answer key is hard-coded |
| II | **Serverless-Native** — API GW → Lambda (submission), EventBridge → Lambda (grading) | ✅ PASS | Both Lambda paths defined in SAM `template.yaml`; no EC2/containers in production |
| III | **Local-First Development** — LocalStack at `localhost:4566`, `sam local start-api` | ✅ PASS | AWS SDK reads `AWS_ENDPOINT_URL`; integration tests bootstrap LocalStack via `@testcontainers/localstack` |
| IV | **Test-Driven Grading Logic** — unit tests written BEFORE implementation | ✅ PASS | Tasks will require grading unit tests authored before the evaluation function |
| V | **Single Bounded Domain** — two handlers, shared code in `src/shared/` | ✅ PASS | `answer-submission` and `grading-scheduler` handlers have zero overlap; DynamoDB client factory in `src/shared/` |

**Constitution gate result**: ALL PASS — proceed to Phase 0.

## Project Structure

### Documentation (this feature)

```text
specs/001-quiz-answer-grading/
├── plan.md              # This file (/speckit.plan command output)
├── research.md          # Phase 0 output
├── data-model.md        # Phase 1 output
├── quickstart.md        # Phase 1 output
├── contracts/           # Phase 1 output
│   ├── submit-answer-request.json
│   └── submit-answer-response.json
└── tasks.md             # Phase 2 output (/speckit.tasks — NOT created here)
```

### Source Code (repository root)

```text
src/
├── handlers/
│   ├── answer-submission/
│   │   ├── index.ts          # Lambda handler (API Gateway event)
│   │   └── handler.test.ts   # Unit tests
│   └── grading-scheduler/
│       ├── index.ts          # Lambda handler (EventBridge Scheduler event)
│       └── handler.test.ts   # Unit tests (TDD: written before implementation)
└── shared/
    ├── dynamodb-client.ts    # DynamoDB DocumentClient factory (reads AWS_ENDPOINT_URL)
    └── types.ts              # Shared TypeScript interfaces (AnswerRecord)

template.yaml               # SAM definition (two functions, one DynamoDB table)
tsconfig.json               # TypeScript strict config
jest.config.ts              # Jest + ts-jest config
package.json
.nvmrc                      # Node version pin (20)
```

**Structure Decision**: Standard SAM monorepo layout. Handlers are independent
compilation roots; shared utilities live in `src/shared/` to satisfy Constitution
Principle V.

## Complexity Tracking

No constitution violations detected. No justifications required.
