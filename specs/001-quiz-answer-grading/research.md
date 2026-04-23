# Research: Quiz Answer Submission and Grading

**Feature**: `001-quiz-answer-grading` | **Date**: 2026-04-23

---

## 1. DynamoDB Table Design

### Decision
Single table `quiz-answers` with:
- **Partition key (PK)**: `studentId` (String)
- **Sort key (SK)**: `questionId` (String)
- **Attributes**: `answers` (String, comma-separated letters), `status` (String — `pending` | `correct` | `incorrect`), `updatedAt` (String, ISO-8601)

No secondary indexes in v1.

### Rationale
A composite PK of `(studentId, questionId)` naturally models the "one submission slot per student–question pair" invariant (FR-006: re-submission overwrites). A `PutItem` with no condition expression automatically overwrites any existing record with the same key — exactly the required semantics, with zero extra logic.

For the grading scan, a `Scan` with `FilterExpression: '#s = :pending'` is adequate at v1 scale. The operation is idempotent (Principle I: YAGNI on GSIs). A GSI on `status` can be added later if table size makes full-table scans impractical.

### Alternatives Considered
| Alternative | Rejected Because |
|-------------|-----------------|
| GSI on `status` for efficient pending-record query | Adds infrastructure complexity; violates Principle I (Minimalism First) until scale proves it necessary |
| Separate `submissions` and `grades` tables | Violates Principle I — single-table design is sufficient; joining across tables would complicate grading Lambda |
| DynamoDB Streams to trigger grading | Adds an extra AWS service (stream consumer); spec explicitly states EventBridge Scheduler as the trigger |

---

## 2. SAM Template Structure

### Decision
`template.yaml` declares:
- **`SubmissionFunction`**: `Runtime: nodejs20.x`, `Handler: src/handlers/answer-submission/index.handler`, event source = `Api` (implicit REST API via SAM)
- **`GradingFunction`**: `Runtime: nodejs20.x`, `Handler: src/handlers/grading-scheduler/index.handler`, event source = `ScheduleV2` (EventBridge Scheduler via SAM)
- **`QuizAnswersTable`**: `AWS::DynamoDB::Table`, `BillingMode: PAY_PER_REQUEST`, PK = `studentId` (S), SK = `questionId` (S)
- Table name injected into both Lambda functions via environment variable `TABLE_NAME`

### Rationale
SAM's `ScheduleV2` event type maps directly to EventBridge Scheduler (not the older EventBridge rules), matching Principle II. `PAY_PER_REQUEST` billing avoids capacity planning for v1. The table ARN/name is injected as an environment variable so both handlers and the shared DynamoDB client can reference it without hard-coding.

### Alternatives Considered
| Alternative | Rejected Because |
|-------------|-----------------|
| EventBridge Rule (scheduled expression) instead of ScheduleV2 | SAM `ScheduleV2` is the current recommended approach for EventBridge Scheduler; the spec mentions EventBridge Scheduler specifically |
| Provisioned capacity for DynamoDB | Requires capacity estimation; PAY_PER_REQUEST is simpler and cheaper at v1 scale |

---

## 3. TypeScript Project Configuration

### Decision
- Single `tsconfig.json` at repo root with `"strict": true`, `"target": "ES2022"`, `"module": "CommonJS"`, `"outDir": ".aws-sam/build"` (SAM build target)
- `jest.config.ts` uses `ts-jest` preset; `testMatch: ["**/*.test.ts"]`
- Integration tests in `src/__tests__/integration/` use `@testcontainers/localstack`
- `package.json` scripts: `test` (unit + integration), `test:unit`, `test:integration`, `build` (`tsc`)

### Rationale
CommonJS output is required by Node.js Lambda at runtime without additional bundling. `ts-jest` compiles TypeScript inline during test runs, avoiding a separate build step for testing. Separating `test:unit` and `test:integration` scripts lets CI run fast unit tests without Docker (LocalStack) when desired.

### Alternatives Considered
| Alternative | Rejected Because |
|-------------|-----------------|
| ESM modules | Lambda Node.js 20 supports ESM but requires `.mjs` extensions or `"type": "module"` — adds complexity for SAM builds without benefit at this scale |
| esbuild / webpack bundling | Adds toolchain complexity; plain `tsc` to CommonJS works directly with SAM |
| Vitest instead of Jest | Constitution mandates Jest; no amendment requested |

---

## 4. LocalStack / Testcontainers Integration Pattern

### Decision
Integration tests use `@testcontainers/localstack` to spin up a LocalStack container before the test suite, create the `quiz-answers` table, run assertions, and tear down automatically. The DynamoDB client factory (`src/shared/dynamodb-client.ts`) reads `process.env.AWS_ENDPOINT_URL` (or `LOCALSTACK_ENDPOINT`) and falls back to the default AWS endpoint when the variable is absent.

```typescript
// src/shared/dynamodb-client.ts (design sketch)
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';

export function createDynamoDBClient(): DynamoDBDocumentClient {
  const client = new DynamoDBClient({
    ...(process.env.AWS_ENDPOINT_URL
      ? { endpoint: process.env.AWS_ENDPOINT_URL, region: 'us-east-1', credentials: { accessKeyId: 'test', secretAccessKey: 'test' } }
      : {}),
  });
  return DynamoDBDocumentClient.from(client);
}
```

### Rationale
Reading `AWS_ENDPOINT_URL` is the standard AWS SDK v3 endpoint override mechanism. The same code works locally (pointing at LocalStack) and in production (pointing at real AWS) with no code changes — only environment differs.

### Alternatives Considered
| Alternative | Rejected Because |
|-------------|-----------------|
| Pre-running LocalStack via Docker Compose | Requires developer to manually start/stop; `@testcontainers/localstack` is self-contained (Principle III) |
| Mocking DynamoDB with `@aws-sdk/client-dynamodb` mock | Mocks diverge from real DynamoDB behaviour; integration tests against LocalStack catch real marshalling bugs |

---

## 5. Answer Key and Normalisation

### Decision
The answer key is a `Record<string, string[]>` constant defined in the grading handler source file. Before comparison, both the student's answer and the correct answer are normalised: split by comma, trim whitespace, convert to uppercase, sort alphabetically, then join. This makes comparison order- and case-insensitive.

```typescript
// Normalisation sketch
function normalise(raw: string): string {
  return raw.split(',').map(s => s.trim().toUpperCase()).sort().join(',');
}
```

The answer key record maps question IDs to already-normalised correct answers.

### Rationale
Per spec clarification: `"b,A"` and `"A,B"` must evaluate identically. Normalising both sides before string comparison is the simplest correct approach. Hard-coding in source satisfies Principle I (no runtime admin API).

### Alternatives Considered
| Alternative | Rejected Because |
|-------------|-----------------|
| Store answer key in DynamoDB | Violates Principle I; adds runtime dependency and "just in case" infra |
| JSON config file loaded at runtime | Slightly more flexible but still requires file I/O in Lambda; constitution mandates hard-coded approach |

---

## Summary of Resolved Unknowns

| Unknown | Resolution |
|---------|-----------|
| DynamoDB key design | PK = `studentId`, SK = `questionId`; attributes: `answers`, `status`, `updatedAt` |
| Scan strategy for ungraded records | `Scan` + `FilterExpression` on `status = 'pending'`; no GSI in v1 |
| SAM event type for grading Lambda | `ScheduleV2` (EventBridge Scheduler) |
| TypeScript module format | CommonJS (required by Lambda Node.js runtime without bundler) |
| LocalStack integration | `@testcontainers/localstack`; client factory reads `AWS_ENDPOINT_URL` |
| Answer normalisation | Split → trim → uppercase → sort → join; applied to both sides before comparison |
