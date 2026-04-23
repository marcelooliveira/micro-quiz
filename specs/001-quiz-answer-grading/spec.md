# Feature Specification: Quiz Answer Submission and Grading

**Feature Branch**: `001-quiz-answer-grading`
**Created**: 2026-04-23
**Status**: Draft
**Input**: User description: "specify the story described in README.md file"

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Student Submits a Multiple-Choice Answer (Priority: P1)

A student sends their answer(s) for a specific quiz question to the submission
endpoint, providing their student ID, the question ID, and the letter(s) of
their chosen option(s). The system validates the input, persists the record,
and returns a confirmation. This is the primary user interaction and the
foundation of the entire system.

**Why this priority**: Without answer submission there is nothing to grade. A
working submission endpoint alone constitutes a demonstrable MVP that delivers
immediate value.

**Independent Test**: Can be fully tested by sending a POST request with a
valid student ID, question ID, and answer letters to the submission endpoint,
then verifying that a record with the exact submitted values exists in
persistent storage.

**Acceptance Scenarios**:

1. **Given** a student has chosen answer(s) for a question, **When** they
   submit a request containing their student ID, the question ID, and their
   chosen letter(s), **Then** the system stores the record and returns a
   success confirmation.
2. **Given** a valid submission already exists for a student and question,
   **When** the same student submits new answer(s) for the same question,
   **Then** the system overwrites the previous record with the new answer(s)
   and returns a success confirmation.
3. **Given** a student submits a request with any required field missing (student
   ID, question ID, or answers), **When** the system processes the request,
   **Then** the system rejects the request and returns a descriptive error
   indicating which field is absent.
4. **Given** a student submits a request where the answers field contains
   characters other than letters and commas, **When** the system processes
   the request, **Then** the system rejects the request and returns a
   descriptive validation error.

---

### User Story 2 - System Automatically Grades Pending Submissions (Priority: P2)

On a scheduled basis, the grading process scans all answer records that have
not yet been evaluated, compares each student's submitted answer(s) against
the correct answer(s) for that question from a hard-coded answer key, and
updates each record to reflect whether the submission was correct or incorrect.

**Why this priority**: Automated grading is the core educational value of the
system. Without it, submissions are collected but produce no outcome or
learning signal.

**Independent Test**: Can be fully tested by pre-populating the data store with
ungraded answer records, triggering the grading process once, and verifying
that every record has been updated with the correct grading result consistent
with the hard-coded answer key.

**Acceptance Scenarios**:

1. **Given** one or more ungraded answer records exist, **When** the scheduled
   grading process runs, **Then** every ungraded record is evaluated and
   updated with a correct or incorrect grading result.
2. **Given** a student's submitted answer(s) exactly match the correct
   answer(s) for that question, **When** the grading process evaluates the
   record, **Then** the record is marked as correct.
3. **Given** a student's submitted answer(s) do not match the correct
   answer(s) for that question, **When** the grading process evaluates the
   record, **Then** the record is marked as incorrect.
4. **Given** a mix of already-graded and ungraded records exists, **When** the
   grading process runs, **Then** only ungraded records are updated; previously
   graded records remain unchanged.
5. **Given** no ungraded records exist, **When** the grading process runs,
   **Then** no changes are made and the process completes without error.

---

### Edge Cases

- What happens when a submitted question ID has no entry in the hard-coded
  answer key? (Grading process skips the record and logs the anomaly; it does
  not crash or lose data.)
- What happens when the grading process is triggered while a new submission is
  simultaneously being written? (Only fully-committed records are read;
  partially-written records are not evaluated.)
- What happens when the answers field uses a mix of upper and lower case letters
  or a different letter order (e.g., `"b,A"` vs `"A,B"`)? (Letters are normalised
  to a sorted upper-case set before comparison — see Assumptions.)
- What happens when a grading run is interrupted mid-way? (Idempotency ensures
  the next run re-evaluates any still-ungraded records without double-grading
  already-updated records.)
- What happens when the answer key is updated (via code change) after some records
  are already graded? (Already-graded records are never retroactively changed;
  only records still in `pending` status are evaluated on future grading runs.)

---

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The system MUST accept answer submissions containing a student
  identifier, a question identifier, and one or more answer letter(s) formatted
  as a comma-separated string.
- **FR-002**: The system MUST persist each valid submission durably so that the
  record survives independent restarts of the submission and grading components.
- **FR-003**: The system MUST return HTTP 200 with a JSON body containing
  `studentId`, `questionId`, and `status: "pending"` after storing a valid
  answer submission.
- **FR-004**: The system MUST reject submissions that are missing any required
  field with HTTP 400 and a JSON body containing a human-readable `error`
  message identifying the absent field.
- **FR-005**: The system MUST reject submissions where the answers field
  contains characters other than letters and commas with HTTP 400 and a JSON
  body containing a human-readable `error` message describing the violation.
- **FR-006**: The system MUST overwrite an existing record when the same student
  submits a new answer for the same question, keeping only the latest submission.
- **FR-007**: The grading component MUST run automatically on a configurable
  periodic schedule without manual intervention. Each run MUST process all
  records currently in `pending` status in a single pass (no batch size cap).
- **FR-008**: The grading component MUST evaluate each ungraded record against a
  hard-coded, version-controlled answer key that maps question identifiers to
  correct answer letter(s).
- **FR-009**: The grading component MUST update each evaluated record with a
  grading result of correct or incorrect.
- **FR-010**: The grading component MUST skip records that have already been
  graded, ensuring the process is safe to run multiple times (idempotent).
- **FR-011**: The grading component MUST NOT crash or lose data when it
  encounters a question ID absent from the answer key; it MUST log the anomaly
  and continue processing remaining records.

### Key Entities

- **AnswerRecord**: Represents a single student's response to one quiz question.
  Attributes: student identifier, question identifier, submitted answer(s)
  (comma-separated letters), grading status (pending / correct / incorrect),
  and timestamp of the most recent update.
- **AnswerKey**: The hard-coded reference data mapping each question identifier
  to its correct answer letter(s). This is not a stored entity — it is embedded
  directly in the grading component's logic and updated only via code change.

---

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A student receives a success confirmation for a valid answer
  submission in under 3 seconds under normal operating conditions.
- **SC-002**: 100% of submitted answer records that reference questions present
  in the answer key are graded on the next scheduled grading run following
  their submission.
- **SC-003**: The grading process produces zero incorrect grading outcomes for
  all question IDs present in the answer key.
- **SC-004**: 100% of submissions with missing or invalid fields receive a
  rejection response that includes a human-readable description of the error.
- **SC-005**: The grading process completes without error and without modifying
  any data when no ungraded records exist.

---

## Clarifications

### Session 2026-04-23

- Q: When a question has multiple correct letters, does the order of letters in a student's answer matter for grading? → A: Order-insensitive — `"B,A"` and `"A,B"` are treated as the same answer set
- Q: What should the submission endpoint return in the HTTP response body on success? → A: Minimal JSON — `{ "studentId": "...", "questionId": "...", "status": "pending" }`
- Q: If the answer key is updated after records have already been graded, should those records be re-evaluated? → A: No re-grading — already-graded records are never changed retroactively
- Q: When the grading Lambda scans for ungraded records, should it process all pending records or cap the batch? → A: Unbounded — every pending record is processed in a single grading run
- Q: What HTTP status code should the submission endpoint return for validation errors? → A: HTTP 400 for all validation errors (missing field and invalid characters)

## Assumptions

- Each combination of student ID and question ID is treated as a unique
  submission slot; re-submitting overwrites the previous answer without error.
- Answer letter comparison is case-insensitive and order-insensitive: submitted
  letters are normalised to a sorted, upper-case set before comparison (e.g.,
  `"b,A"` and `"A,B"` both evaluate identically to `{"A","B"}`).
- The answer key is hard-coded in the grading component's source code and is
  updated only via a code change; there is no admin UI or API to manage it at
  runtime. Updating the answer key has no retroactive effect — already-graded
  records retain their original result; only records still in `pending` status
  are affected by the next grading run.
- The grading schedule interval (e.g., every 5 minutes) is configurable via
  infrastructure configuration; no specific interval is mandated by this spec.
- The grading Lambda processes all `pending` records in one unbounded scan per
  run. No batch-size cap is applied; pagination complexity is deferred until
  scale demands it.
- Student and question identifiers are opaque strings supplied by the caller;
  the system does not validate them against any external user or question
  registry.
- There is no authentication or authorization on the submission endpoint for
  v1; caller-supplied student IDs are trusted. Rate limiting and auth are
  deferred to a future iteration.
- The system operates in a single region; multi-region replication and disaster
  recovery are out of scope for v1.
