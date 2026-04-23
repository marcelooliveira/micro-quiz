# New Project: Micro-Quiz

## Initial idea (from an initial prompt):

Give me a minimalist microservices architecture for an educational application, where I can use 2 aws lambdas (nodeJS-based): one behind api gateway for REST (and creating a single line on dynamodb table containing the student ID, the question ID, and a string with comma-separated letters with multiple-choice answer(s) to the question ), and one lambda for schedule by eventbridge that marks the answer as correct or incorrect based on a hard-coded array of answers. Think about a VERY minimalist approach.

## Architecture

For **you (Node.js + TypeScript in VS Code, with DynamoDB + EventBridge‑like behavior)**, the **simplest and most straightforward** option is:

> **Use `aws-sam-cli` + `sam local start-api` for the REST Lambda, and LocalStack + `testcontainers` for DynamoDB (and optionally EventBridge).**

This gives you:

- A **real‑ish Lambda + API Gateway** dev experience (URLs like `http://localhost:3000/answers`). [stackoverflow](https://stackoverflow.com/questions/45719388/aws-sam-local-vs-localstack)
- A **fully local DynamoDB** that behaves almost like AWS, via LocalStack + `@testcontainers/localstack`. [testcontainers](https://testcontainers.com/modules/localstack/)
- TypeScript + VS Code debugging via `sam local start-api` in a debug‑attach config. [stackoverflow](https://stackoverflow.com/questions/65197581/how-to-debug-in-vs-code-a-local-aws-lambda-function-with-api-gateway-written-in)

***

### Why this is the easiest path

- **REST Lambda behind “API Gateway”**  
  - You write a normal Lambda handler in TypeScript.  
  - `sam local start-api` spins a local HTTP server that calls your Lambda on each route (e.g., `POST /answers`), so you can test with `curl` or Postman. [angelo.mandato](https://angelo.mandato.com/2022/09/21/run-api-gateway-locally-with-nodejs-lambda-functions/)
  - VS Code debugging works via `launch.json` by attaching to the SAM process or `sam local invoke`‑style launches. [040code.github](https://040code.github.io/2021/12/15/run-debug-lambda-local)

- **DynamoDB + EventBridge layer**  
  - Start a LocalStack container with `testcontainers` (or plain Docker‑Compose) and create your single DynamoDB table there. [dev](https://dev.to/jonathanbrizio/how-to-test-aws-services-in-nodejs-with-localstack-testcontainers-and-jest-45o7)
  - Point the AWS SDK in your Lambda to `http://localhost:4566` instead of AWS.  
  - Optionally, mount LocalStack’s EventBridge so your “grading Lambda” can be triggered by a local‑scheduled rule, mirroring your eventual AWS setup. [docs.aws.amazon](https://docs.aws.amazon.com/lambda/latest/dg/foundation-iac-local-development.html)

***

### What you *don’t* need (for now)

- **Heavy custom HTTP proxy scripts** that fake API Gateway manually (they’re flexible but more boilerplate). [livefiredev](https://livefiredev.com/run-aws-lambda-locally-nodejs-api-gateway-no-installs/)
- **Full “real AWS” deployment** just to develop; you only need AWS when you want production traffic or production‑grade EventBridge rules. [awsforengineers](https://awsforengineers.com/blog/aws-sam-cli-local-development-tips/)

***

If you want, I can give you a **minimal template** for:
- `template.yaml` (SAM for one REST Lambda + one scheduled‑style Lambda),  
- a simple `tsconfig.json` + `package.json` for Node.js + TypeScript,  
- a tiny `@testcontainers/localstack` test file that spins DynamoDB and inserts a flash‑card answer, so you can run it entirely from VS Code.

## git repo

For your very‑minimalist micro‑quiz / flash‑card app (two Node.js Lambdas, DynamoDB, EventBridge, and local‑dev‑friendly architecture), the **minimum practical recommendation is one GitHub repo**.

### Recommended: 1 repo (monorepo‑style)

- **Single repo layout example:**
  - `/src/`
    - `/handlers/answer-submission.ts` (REST Lambda behind API Gateway)  
    - `/handlers/grading-scheduler.ts` (scheduled Lambda via EventBridge)  
  - `/infrastructure/` (SAM, CDK, or Terraform) to define:
    - DynamoDB table  
    - API Gateway → Lambda integrations  
    - EventBridge rule → grading Lambda  
  - `/tests/` or `/e2e/` with integration tests using `@testcontainers/localstack` and `@aws-sdk/client-dynamodb`, etc. [reddit](https://www.reddit.com/r/aws/comments/10ln3fm/how_to_structure_serverless_git_repos_and/)

- **Why 1 repo is enough here:**
  - You have a **single bounded domain** (“micro‑quiz drills”) with just two Lambdas, not a full‑scale microservices portfolio.  
  - CI/CD setup is simpler: one `main` branch, one `workflow.yml` that spins LocalStack, runs tests, and optionally deploys to AWS. [securityboulevard](https://securityboulevard.com/2020/08/mono-or-multi-repository-a-dilemma-in-the-serverless-world/)
  - Easier to refactor, while‑still being fully “microservice‑oriented” in design (separate handlers, separate concerns). [readysetcloud](https://www.readysetcloud.io/blog/allen.helton/serverless-microservice-best-practices/)
