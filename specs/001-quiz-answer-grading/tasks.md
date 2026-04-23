---

description: "Task list for Quiz Answer Submission and Grading"
---

# Tasks: Quiz Answer Submission and Grading

**Input**: Design documents from `/specs/001-quiz-answer-grading/`
**Prerequisites**: plan.md ✅, spec.md ✅, research.md ✅, data-model.md ✅, contracts/ ✅, quickstart.md ✅

**Organization**: Tasks are grouped by user story to enable independent implementation and testing of each story.

## Format: `[ID] [P?] [Story?] Description`

- **[P]**: Can run in parallel (different files, no dependencies on incomplete tasks)
- **[Story]**: Which user story this task belongs to (US1 = Answer Submission, US2 = Auto-Grading)
- Exact file paths are included in every description

---

## Phase 1: Setup (Project Initialization)

**Purpose**: Create the project scaffolding — config files, directory structure. No implementation yet.

- [ ] T001 Create `package.json` at repo root with `name: "micro-quiz"`, `version: "0.1.0"`, `engines: { "node": ">=20" }`, and scripts: `"build": "tsc"`, `"test": "jest"`, `"test:unit": "jest --testPathPattern=handler.test"`, `"test:integration": "jest --testPathPattern=integration"`
- [ ] T002 [P] Create `tsconfig.json` at repo root with `"strict": true`, `"target": "ES2022"`, `"module": "CommonJS"`, `"rootDir": "src"`, `"outDir": ".aws-sam/build"`, `"esModuleInterop": true`, `"skipLibCheck": true`
- [ ] T003 [P] Create `jest.config.ts` at repo root using `ts-jest` preset: `preset: "ts-jest"`, `testEnvironment: "node"`, `testMatch: ["**/*.test.ts"]`
- [ ] T004 [P] Create `.nvmrc` at repo root with content `20`

**Checkpoint**: All config files present — ready to install dependencies and build.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Core infrastructure that MUST be complete before any user story can be implemented. Installs dependencies, defines the SAM template, and creates shared code used by both handlers.

**⚠️ CRITICAL**: No user story work can begin until this phase is complete.

- [ ] T005 Install npm dependencies via `npm install`: production deps `@aws-sdk/client-dynamodb`, `@aws-sdk/lib-dynamodb`, `@types/aws-lambda`, `aws-lambda`; dev deps `typescript`, `jest`, `ts-jest`, `@types/jest`, `@testcontainers/localstack`
- [ ] T006 Create `template.yaml` at repo root as an AWS SAM template declaring: (1) `QuizAnswersTable` — `AWS::DynamoDB::Table`, `BillingMode: PAY_PER_REQUEST`, `AttributeDefinitions: [{studentId: S}, {questionId: S}]`, `KeySchema: [{studentId: HASH}, {questionId: RANGE}]`; (2) `SubmissionFunction` — `Runtime: nodejs20.x`, `Handler: src/handlers/answer-submission/index.handler`, `Events: PostAnswers (Api: POST /answers)`; (3) `GradingFunction` — `Runtime: nodejs20.x`, `Handler: src/handlers/grading-scheduler/index.handler`, `Events: Schedule (ScheduleV2: rate expression)`; both functions receive `TABLE_NAME` env var referencing the table
- [ ] T007 [P] Implement `src/shared/types.ts`: export `type GradingStatus = 'pending' | 'correct' | 'incorrect'` and `interface AnswerRecord { studentId: string; questionId: string; answers: string; status: GradingStatus; updatedAt: string; }`
- [ ] T008 [P] Implement `src/shared/dynamodb-client.ts`: export `createDynamoDBClient(): DynamoDBDocumentClient` that constructs a `DynamoDBClient` reading `process.env.AWS_ENDPOINT_URL` for endpoint override (with dummy `accessKeyId: 'test'` and `secretAccessKey: 'test'` when endpoint is set), then wraps it in `DynamoDBDocumentClient.from(client)`

**Checkpoint**: Foundation ready — both user story phases can now begin.

---

## Phase 3: User Story 1 — Student Submits a Multiple-Choice Answer (Priority: P1) 🎯 MVP

**Goal**: A student POSTs to `/answers` with `studentId`, `questionId`, and `answers`; the system validates input, persists the record to DynamoDB with `status: "pending"`, and returns HTTP 200 `{ studentId, questionId, status }`. Invalid input returns HTTP 400 with an error message. Re-submission overwrites the existing record.

**Independent Test**: Send `POST /answers` with a valid body to `sam local start-api`; verify HTTP 200 and `{ "status": "pending" }`. Send requests with missing fields and invalid characters; verify HTTP 400 with descriptive errors. Confirm DynamoDB contains the record.

### Implementation for User Story 1

- [ ] T009 [US1] Write unit tests for `src/handlers/answer-submission/handler.test.ts` covering all 4 acceptance scenarios: (1) valid submission → HTTP 200 `{ studentId, questionId, status: "pending" }`; (2) re-submission of same student+question → HTTP 200 (PutItem always succeeds); (3) any required field (`studentId`, `questionId`, `answers`) missing → HTTP 400 with `{ "error": "Missing required field: <fieldName>" }`; (4) `answers` contains non-letter/non-comma characters → HTTP 400 with `{ "error": "Invalid answers format: only letters and commas are allowed" }`. Mock the DynamoDB client in unit tests.
- [ ] T010 [US1] Implement input validation in `src/handlers/answer-submission/index.ts`: export `handler` as `APIGatewayProxyHandler`; parse `event.body` as JSON; check each required field (`studentId`, `questionId`, `answers`) for presence and non-empty string — return HTTP 400 `{ error: "Missing required field: <fieldName>" }` for each violation; validate `answers` against regex `/^[a-zA-Z](,[a-zA-Z])*$/` — return HTTP 400 `{ error: "Invalid answers format: only letters and commas are allowed" }` on failure
- [ ] T011 [US1] Implement DynamoDB write and success response in `src/handlers/answer-submission/index.ts`: after validation passes, call `PutCommand` with `{ TableName: process.env.TABLE_NAME, Item: { studentId, questionId, answers, status: "pending", updatedAt: new Date().toISOString() } }` using `createDynamoDBClient()`; return HTTP 200 `{ studentId, questionId, status: "pending" }`; wrap in try/catch and return HTTP 500 `{ error: "Internal error" }` on DynamoDB failure
- [ ] T012 [P] [US1] Write integration test `src/__tests__/integration/answer-submission.test.ts` using `@testcontainers/localstack`: start LocalStack container in `beforeAll`, create `quiz-answers` table, set `AWS_ENDPOINT_URL` and `TABLE_NAME`; test (1) valid POST stores record in DynamoDB and returns 200; (2) re-submission overwrites; (3) missing field returns 400; (4) invalid answers returns 400; tear down in `afterAll`

**Checkpoint**: User Story 1 is fully functional and independently testable. `npm run test:unit` passes for answer-submission. MVP demonstrable.

---

## Phase 4: User Story 2 — System Automatically Grades Pending Submissions (Priority: P2)

**Goal**: The scheduled grading Lambda scans all DynamoDB records with `status: "pending"`, compares each submitted `answers` against a hard-coded answer key (order-insensitive, case-insensitive), updates the record to `status: "correct"` or `"incorrect"`, and skips records whose `questionId` is not in the answer key (logging the anomaly). Already-graded records are never modified.

**Independent Test**: Pre-populate DynamoDB with a mix of pending and already-graded records; invoke the grading Lambda once; verify every previously-pending record now has `status: "correct"` or `"incorrect"` per the answer key, and all previously-graded records are unchanged.

### Implementation for User Story 2

- [ ] T013 [US2] **[TDD — tests MUST fail before T014/T015 exist]** Write unit tests for `src/handlers/grading-scheduler/handler.test.ts` covering: (1) `normaliseAnswers("b,A")` returns `"A,B"`; (2) `normaliseAnswers("A,B")` returns `"A,B"` (already normalised); (3) a pending record whose answers match the key → UpdateItem called with `status: "correct"`; (4) a pending record whose answers do not match → `status: "incorrect"`; (5) a pending record with a `questionId` absent from the key → UpdateItem NOT called, anomaly logged; (6) a mix of pending and already-graded records → only pending records are passed to UpdateItem; (7) no pending records → UpdateItem never called. Export and test `normaliseAnswers` and the core evaluation function separately.
- [ ] T014 [US2] Hard-code `ANSWER_KEY: Record<string, string>` constant and implement `normaliseAnswers(raw: string): string` in `src/handlers/grading-scheduler/index.ts`: `ANSWER_KEY` maps sample question IDs (e.g. `{ q1: 'A', q2: 'B,C', q3: 'D' }`) to pre-normalised correct answers; `normaliseAnswers` splits by comma, trims, uppercases, sorts, and joins — makes all comparisons order- and case-insensitive
- [ ] T015 [US2] Implement the grading handler in `src/handlers/grading-scheduler/index.ts`: export `handler` as `ScheduledHandler`; use `ScanCommand` with `FilterExpression: '#s = :pending'` to fetch all pending records from `TABLE_NAME`; iterate each record — look up `questionId` in `ANSWER_KEY`: if absent, `console.warn` the anomaly and continue; if present, compare `normaliseAnswers(record.answers)` to `normaliseAnswers(ANSWER_KEY[questionId])` and issue `UpdateCommand` setting `status` to `"correct"` or `"incorrect"` and `updatedAt` to current ISO timestamp; handle DynamoDB errors per-record without crashing the whole run
- [ ] T016 [P] [US2] Write integration test `src/__tests__/integration/grading-scheduler.test.ts` using `@testcontainers/localstack`: start LocalStack, create `quiz-answers` table, seed records (pending-correct, pending-incorrect, already-graded, pending-unknown-question); invoke the handler directly; assert correct/incorrect updates on pending records; assert already-graded record is unchanged; assert unknown-question record is still pending; tear down in `afterAll`

**Checkpoint**: Both user stories are independently functional. `npm test` passes for all unit and integration tests.

---

## Phase 5: Polish & Cross-Cutting Concerns

**Purpose**: Final touches needed for local development, deployment, and project completeness.

- [ ] T017 [P] Create `events/grading-event.json` at repo root with a minimal EventBridge Scheduler payload: `{ "source": "aws.scheduler", "detail-type": "Scheduled Event", "detail": {} }` — enables `sam local invoke GradingFunction --event events/grading-event.json`
- [ ] T018 [P] Create `samconfig.toml` at repo root with `[default.deploy.parameters]`: `stack_name = "micro-quiz"`, `region = "us-east-1"`, `confirm_changeset = false`, `capabilities = "CAPABILITY_IAM"`, `resolve_s3 = true`
- [ ] T019 Run `npm test` and confirm all unit and integration tests pass; run `sam build` and confirm it succeeds without errors; run through the quickstart.md validation checklist end-to-end

---

## Dependencies & Execution Order

### Phase Dependencies

- **Phase 1 (Setup)**: No dependencies — start immediately
- **Phase 2 (Foundational)**: Depends on Phase 1 (T001–T004) — blocks both user stories
- **Phase 3 (US1)**: Depends on Phase 2 completion — no dependency on Phase 4
- **Phase 4 (US2)**: Depends on Phase 2 completion — no dependency on Phase 3
- **Phase 5 (Polish)**: Depends on Phase 3 + Phase 4

### User Story Dependencies

- **User Story 1 (P1)**: Independent after Foundational completes
- **User Story 2 (P2)**: Independent after Foundational completes — does NOT depend on US1 at the code level; integration tests share the same DynamoDB schema but are in separate files

### Within Each User Story

- **US1**: T009 (unit tests) → T010 (validation impl) → T011 (DynamoDB write impl) → T012 (integration test) [T012 parallelizable with T009]
- **US2**: T013 (unit tests — MUST FAIL first, per Constitution IV) → T014 (answer key + normaliser) → T015 (scan + grade loop) → T016 (integration test) [T016 parallelizable with T013]

---

## Parallel Execution Examples

### Phase 1 — All 4 tasks are independent:

```
T001 (package.json)  ──┐
T002 (tsconfig.json)   ├── all run in parallel
T003 (jest.config.ts)  │
T004 (.nvmrc)        ──┘
```

### Phase 2 — T007 and T008 run in parallel after T005/T006:

```
T005 (npm install) → T006 (template.yaml) → T007 (types.ts)  ──┐ parallel
                                           → T008 (dynamodb-client.ts) ─┘
```

### Phase 3 (US1) — T009 and T012 can overlap:

```
T009 (unit tests, write) ──→ T010 (validation) ──→ T011 (DynamoDB write)
T012 (integration test) ──────────────────────────────────────────────────→
(T012 can be authored in parallel with T009; it depends on T011 to pass)
```

### Phase 4 (US2) — T013 and T016 can overlap:

```
T013 (unit tests, RED) ──→ T014 (answer key/normaliser) ──→ T015 (scan+grade)
T016 (integration test) ──────────────────────────────────────────────────────→
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete Phase 1: Setup (T001–T004)
2. Complete Phase 2: Foundational (T005–T008) — CRITICAL, blocks everything
3. Complete Phase 3: User Story 1 (T009–T012)
4. **STOP and VALIDATE**: `npm run test:unit`, `sam local start-api`, manual curl
5. Demo/deploy if ready; then proceed to Phase 4

### Full Delivery

1. Phase 1 → Phase 2 → Phase 3 + Phase 4 (parallel if staffed) → Phase 5

### Task Count Summary

| Phase | Tasks | Story |
|-------|-------|-------|
| Phase 1 – Setup | T001–T004 (4 tasks) | — |
| Phase 2 – Foundational | T005–T008 (4 tasks) | — |
| Phase 3 – User Story 1 | T009–T012 (4 tasks) | US1 |
| Phase 4 – User Story 2 | T013–T016 (4 tasks) | US2 |
| Phase 5 – Polish | T017–T019 (3 tasks) | — |
| **Total** | **19 tasks** | |

### Format Validation

All 19 tasks follow the checklist format: `- [ ] [TaskID] [P?] [Story?] Description with file path`. ✅
