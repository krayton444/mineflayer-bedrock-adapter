# mineflayer-bedrock-adapter

## What this is
An adapter layer porting mineflayer (Minecraft bot framework) from Java Edition 
to Bedrock Edition. GameAdapter interface defines intents. JavaAdapter is the 
reference. BedrockAdapter is where work happens.

## First steps — every session
1. Read `.claude/rules/project.md` for full context
2. Read the GitHub issue or prompt you were given for your specific task
3. Read the JavaAdapter method you're implementing to understand intent
4. Read `docs/PACKET_MAP.md` for the packet equivalence

## Rules
- Never modify `src/types/GameAdapter.ts` unless the task explicitly says to
- Never modify `src/adapters/JavaAdapter.ts` — it's reference only
- Match JavaAdapter BEHAVIOR, not packets. Different packets, same outcome.
- Use bedrock-protocol string packet names, not numeric IDs
- Every implementation needs a test in `test/adapters/bedrock/`
- Every implementation needs a cross-edition test in `test/adapters/shared/`
- Follow the pattern in `test/adapters/shared/chat.test.ts`

## Bedrock gotchas
- Player ID is `runtime_entity_id` (bigint) from `start_game` packet
- Block placement goes through `inventory_transaction`, not a place packet
- Entity interaction also goes through `inventory_transaction`
- Inventory is request-based (item_stack_request), not click-based
- Position uses floats, not doubles

## Commit format
feat(bedrock): implement [methodName]