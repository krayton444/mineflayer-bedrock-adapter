# mineflayer-bedrock-adapter — Agent Context

## What This Project Is

An adapter layer that lets mineflayer (a Minecraft bot framework) work with
Bedrock Edition, not just Java Edition. The `GameAdapter` interface defines
edition-agnostic intents (dig, place, move, craft). `JavaAdapter` implements
them for Java Edition. **Your job is implementing methods in `BedrockAdapter`.**

## How to Orient

1. Read `src/types/GameAdapter.ts` — the interface contract
2. Read the JavaAdapter method you're implementing — understand the intent
3. Read the BedrockAdapter method stub — see the TODO and Bedrock-specific notes
4. Check `docs/PACKET_MAP.md` for the Java↔Bedrock packet equivalence
5. Implement, test, commit

## Critical Rules

- **Match JavaAdapter behavior, not packets.** The observable outcome must be
  the same. Different packets are expected and correct.
- **Bedrock inventory is transactional.** Don't try to make it click-based.
  The adapter interface already uses a transaction model for this reason.
- **Use bedrock-protocol's packet names**, not raw numeric IDs. The library
  uses string names like `'player_action'`, `'text'`, `'move_player'`.
- **Normalize events upward.** When you wire a new Bedrock packet listener,
  emit the same AdapterEvents shape that JavaAdapter emits.
- **Don't modify GameAdapter.ts** unless your issue explicitly calls for it.
  The interface is the contract — adapters conform to it.

## Bedrock Protocol Quick Reference

- Transport: UDP via RakNet (handled by bedrock-protocol, invisible to you)
- Auth: Xbox Live (handled by bedrock-protocol when `offline: false`)
- Player ID: `runtime_entity_id` (bigint) — set in `start_game` packet
- Block breaking: `player_action` packet, not `block_dig`
- Block placing: `inventory_transaction` with `item_use` type
- Entity interaction: `inventory_transaction` with `item_use_on_entity` type
- Inventory: `item_stack_request` / `item_stack_response` (NOT click-based)
- Chat: `text` packet (outbound), `command_request` for slash commands
- Position: `move_player` packet, floats not doubles

## Testing Your Implementation

```bash
# Start test servers
docker compose up -d

# Run the specific test for your method
npm test -- --grep "methodName"

# Verify behavioral equivalence across editions
npm test -- --grep "shared"
```

## Commit Convention

```
feat(bedrock): implement sendDigStart

Implements block break initiation for Bedrock Edition using
player_action packet with start_break action.

Closes #XX
```

## Files You'll Touch

- `src/adapters/BedrockAdapter.ts` — your implementation
- `test/adapters/bedrock/[method].test.ts` — your test
- `test/adapters/shared/[method].test.ts` — cross-edition test (if applicable)

## Files You Should NOT Touch

- `src/types/GameAdapter.ts` — the interface (unless issue says otherwise)
- `src/adapters/JavaAdapter.ts` — reference only
- `src/adapters/AdapterFactory.ts` — unless adding a new edition
