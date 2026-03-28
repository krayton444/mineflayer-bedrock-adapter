---
name: orchestrate
description: Launch an agent team to implement BedrockAdapter methods from agent-ready GitHub issues
user-invocable: true
---

Create an agent team to implement BedrockAdapter methods in parallel.

## Setup

1. Read open issues: `gh issue list --label agent-ready --json number,title,body,labels`
2. Read STATUS.md to see what's already done or in-progress
3. Filter out issues that already have open PRs: `gh pr list --json headRefName`
4. Create a task list from eligible issues (one task per issue)

## Team structure

- **2-3 generator teammates** (Sonnet) — each assigned one issue/method
- **1 evaluator teammate** (Sonnet) — runs behavioral tests after generators commit

## Rules for generators

- Require plan approval before implementing
- Read `.claude/rules/project.md` for full project context
- Read the JavaAdapter method to understand the intent
- Implement in `src/adapters/BedrockAdapter.ts`
- Write unit tests in `test/adapters/bedrock.test.ts`
- Follow commit format: `feat(bedrock): implement [methodName]`
- Do NOT modify `src/types/GameAdapter.ts` or `src/adapters/JavaAdapter.ts`

## Rules for evaluator

- After a generator completes their task, run `npm run evaluate`
- If Docker isn't running, run `docker compose up -d` and wait up to 3 minutes for health
- Report specific failures: which test, what diverged between editions
- Message the generator directly with actionable feedback if tests fail

## Rules for you (lead)

- Review evaluator results before accepting work
- If evaluator reports failures, send feedback to the generator and keep the task open
- When work passes evaluation, create a PR: `gh pr create --title "feat(bedrock): implement [method]" --body "..."`
- Update STATUS.md after each completed method
- Ensure generators work on **different methods** to avoid file conflicts
- Shut down the team when all assigned issues are complete
