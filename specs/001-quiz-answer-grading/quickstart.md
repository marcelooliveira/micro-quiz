# Quickstart: Quiz Answer Submission and Grading

**Feature**: `001-quiz-answer-grading` | **Date**: 2026-04-23

This guide gets you from a fresh clone to a running local system with all tests passing.

---

## Prerequisites

| Tool | Version | Install |
|------|---------|---------|
| Node.js | 20.x LTS | [nvm](https://github.com/nvm-sh/nvm) / `.nvmrc` |
| npm | ≥ 10 | bundled with Node.js |
| AWS SAM CLI | ≥ 1.110 | [Installation guide](https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/install-sam-cli.html) |
| Docker | ≥ 24 | Required by SAM local and Testcontainers |
| AWS CLI | ≥ 2 | Optional — only needed for `sam deploy` |

---

## 1. Clone and Install

```bash
git clone <repo-url>
cd micro-quiz

# Use the pinned Node version
nvm use        # reads .nvmrc → Node 20

npm install
```

---

## 2. Run All Tests (Unit + Integration)

Integration tests spin up LocalStack automatically via `@testcontainers/localstack`.
**Docker must be running.**

```bash
npm test
```

To run only unit tests (no Docker required):

```bash
npm run test:unit
```

To run only integration tests:

```bash
npm run test:integration
```

---

## 3. Start the Submission API Locally

```bash
sam build
sam local start-api
```

The submission endpoint is now available at `http://localhost:3000/answers`.

Example request:

```bash
curl -X POST http://localhost:3000/answers \
  -H "Content-Type: application/json" \
  -d '{"studentId": "student-1", "questionId": "q1", "answers": "A"}'
```

Expected response (HTTP 200):

```json
{
  "studentId": "student-1",
  "questionId": "q1",
  "status": "pending"
}
```

**Note**: `sam local start-api` uses an in-memory mock for DynamoDB by default.
To persist data to a local DynamoDB, start LocalStack separately and set:

```bash
export AWS_ENDPOINT_URL=http://localhost:4566
sam local start-api --env-vars env.json
```

---

## 4. Invoke the Grading Lambda Locally

```bash
sam local invoke GradingFunction --event events/grading-event.json
```

`events/grading-event.json` is a minimal EventBridge Scheduler payload:

```json
{
  "source": "aws.scheduler",
  "detail-type": "Scheduled Event",
  "detail": {}
}
```

---

## 5. Validation Errors

| Scenario | Request | Expected Response |
|----------|---------|------------------|
| Missing `studentId` | `{"questionId":"q1","answers":"A"}` | HTTP 400 `{"error":"Missing required field: studentId"}` |
| Missing `answers` | `{"studentId":"s1","questionId":"q1"}` | HTTP 400 `{"error":"Missing required field: answers"}` |
| Invalid `answers` characters | `{"studentId":"s1","questionId":"q1","answers":"A1"}` | HTTP 400 `{"error":"Invalid answers format: only letters and commas are allowed"}` |

---

## 6. Project Scripts Reference

| Script | Command | Description |
|--------|---------|-------------|
| Install | `npm install` | Install all dependencies |
| Build | `npm run build` | Compile TypeScript → CommonJS |
| Test (all) | `npm test` | Unit + integration tests (requires Docker) |
| Test (unit only) | `npm run test:unit` | Fast tests, no Docker needed |
| Test (integration) | `npm run test:integration` | LocalStack-backed tests |
| SAM build | `sam build` | Build Lambda deployment packages |
| SAM local API | `sam local start-api` | Interactive REST testing on port 3000 |
| SAM deploy | `sam deploy` | Deploy to AWS (requires `samconfig.toml`) |

---

## 7. Environment Variables

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `AWS_ENDPOINT_URL` | No | AWS default | Override DynamoDB endpoint (LocalStack: `http://localhost:4566`) |
| `TABLE_NAME` | Yes (injected by SAM) | — | DynamoDB table name (`quiz-answers`) |
| `AWS_REGION` | No | `us-east-1` | AWS region |
