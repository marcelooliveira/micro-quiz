# Data Model: Quiz Answer Submission and Grading

**Feature**: `001-quiz-answer-grading` | **Date**: 2026-04-23

---

## DynamoDB Table: `quiz-answers`

Single table. No secondary indexes in v1.

### Key Schema

| Attribute | Type | Role | Description |
|-----------|------|------|-------------|
| `studentId` | String (S) | Partition Key (PK) | Opaque caller-supplied student identifier |
| `questionId` | String (S) | Sort Key (SK) | Opaque caller-supplied question identifier |

### Item Attributes

| Attribute | Type | Required | Values | Description |
|-----------|------|----------|--------|-------------|
| `studentId` | String | ✅ | any non-empty string | Student identifier (key) |
| `questionId` | String | ✅ | any non-empty string | Question identifier (key) |
| `answers` | String | ✅ | comma-separated letters, e.g. `"A,B"` | Submitted answer letter(s), stored as-received (normalisation applied only at grading time) |
| `status` | String | ✅ | `"pending"` \| `"correct"` \| `"incorrect"` | Grading state; set to `"pending"` on submission |
| `updatedAt` | String | ✅ | ISO-8601 UTC, e.g. `"2026-04-23T12:00:00.000Z"` | Timestamp of most-recent write (submission or grading update) |

### Composite Key Semantics

The `(studentId, questionId)` pair uniquely identifies a submission slot. A
`PutItem` with these key values always overwrites any pre-existing record for
that student–question pair, implementing FR-006 (re-submission overwrites)
without conditional expressions.

---

## State Machine: `status` Attribute

```
                  ┌─────────────────────┐
  POST /answers   │                     │   POST /answers (re-submit)
 ─────────────►  │      pending         │◄──────────────────────────
                  │                     │
                  └─────────┬───────────┘
                            │
                  Grading Lambda runs
                            │
              ┌─────────────┴─────────────┐
              │                           │
              ▼                           ▼
     ┌────────────────┐         ┌──────────────────┐
     │    correct     │         │    incorrect     │
     └────────────────┘         └──────────────────┘
```

**Transition rules**:
- Submission handler always writes `status = "pending"` regardless of prior state.
- Grading handler reads only items where `status = "pending"` and updates each
  to `"correct"` or `"incorrect"`. Already-graded records are never modified
  (FR-010 — idempotency).
- Re-submission after grading resets the record to `"pending"`, making it
  eligible for grading again on the next scheduled run.

---

## TypeScript Interface (src/shared/types.ts)

```typescript
export type GradingStatus = 'pending' | 'correct' | 'incorrect';

export interface AnswerRecord {
  studentId: string;      // PK
  questionId: string;     // SK
  answers: string;        // comma-separated letters as submitted
  status: GradingStatus;
  updatedAt: string;      // ISO-8601 UTC
}
```

---

## Answer Key (hard-coded in grading-scheduler handler)

The answer key is **not** a stored entity. It is a compile-time constant in
`src/handlers/grading-scheduler/index.ts` updated only via code change.

```typescript
// Example shape — actual values determined at implementation time
const ANSWER_KEY: Record<string, string> = {
  'q1': 'A',
  'q2': 'B,C',
  'q3': 'D',
  // ...
};
```

Values are stored pre-normalised (uppercase, sorted). The grading handler
normalises the student's `answers` field before comparison.

---

## DynamoDB Table CloudFormation Resource

```yaml
# Excerpt from template.yaml
QuizAnswersTable:
  Type: AWS::DynamoDB::Table
  Properties:
    TableName: quiz-answers
    BillingMode: PAY_PER_REQUEST
    AttributeDefinitions:
      - AttributeName: studentId
        AttributeType: S
      - AttributeName: questionId
        AttributeType: S
    KeySchema:
      - AttributeName: studentId
        KeyType: HASH
      - AttributeName: questionId
        KeyType: RANGE
```

---

## Validation Rules

Applied by the **submission handler** before any DynamoDB write:

| Rule | Spec Ref | Behaviour |
|------|----------|-----------|
| `studentId` must be present and non-empty | FR-004 | HTTP 400, `{ "error": "Missing required field: studentId" }` |
| `questionId` must be present and non-empty | FR-004 | HTTP 400, `{ "error": "Missing required field: questionId" }` |
| `answers` must be present and non-empty | FR-004 | HTTP 400, `{ "error": "Missing required field: answers" }` |
| `answers` must contain only letters and commas | FR-005 | HTTP 400, `{ "error": "Invalid answers format: only letters and commas are allowed" }` |

Regex for `answers` validation: `/^[a-zA-Z](,[a-zA-Z])*$/`

Applied by the **grading handler** at runtime:

| Rule | Spec Ref | Behaviour |
|------|----------|-----------|
| `questionId` not found in answer key | FR-011 | Log anomaly, skip record, continue processing remaining records |
