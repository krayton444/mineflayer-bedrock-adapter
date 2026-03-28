---
name: evaluate
description: Run the behavioral equivalence evaluator against Docker test servers
user-invocable: true
---

Run the behavioral equivalence evaluator to test that BedrockAdapter and JavaAdapter produce the same observable behavior.

## Steps

1. Check if Docker containers are running: `docker compose ps`
2. If not running, start them: `docker compose up -d`
3. Wait for both containers to be healthy (poll every 5s, max 3 minutes)
4. Run the evaluator: `npm run evaluate`
5. Present the results
6. If any tests failed, explain what diverged and suggest fixes

## Interpreting results

- **PASS**: Both editions produced the same behavior for that intent
- **FAIL**: Behavioral divergence detected — the details show what differed
- Exit code 0 = all pass, 1 = failures, 2 = infrastructure error

## Options

For different output formats: `npm run evaluate -- --format json|markdown|console`
