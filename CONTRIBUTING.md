# Contributing to mineflayer-bedrock-adapter

## The Idea

This project ports mineflayer's bot API to Bedrock Edition by building an
adapter layer between mineflayer's intent-based API and edition-specific
protocol packets. The work is **decomposed into independent, testable units**
that can be completed in a single session — by a human or an AI agent.

## How It Works

```
┌──────────────────────────────────────────────────┐
│  Mineflayer Plugins / VOYAGER / Your Bot Code    │
│  bot.dig()  bot.placeBlock()  bot.equip()        │
├──────────────────────────────────────────────────┤
│              GameAdapter Interface                │
│  sendDigStart()  sendPlace()  sendInventory...() │
├─────────────────────┬────────────────────────────┤
│    JavaAdapter      │     BedrockAdapter         │
│  minecraft-protocol │     bedrock-protocol       │
│  (TCP, port 25565)  │     (UDP/RakNet, 19132)    │
└─────────────────────┴────────────────────────────┘
```

**JavaAdapter** = reference implementation (extracts existing mineflayer behavior)  
**BedrockAdapter** = the work we're doing (translates intents to Bedrock packets)

## Picking a Work Unit

Work is tracked as GitHub issues, labeled by phase:

| Phase | Label | Scope | Depends On |
|-------|-------|-------|------------|
| 1 | `phase-1` | Connection, Auth, Movement, Chat | Nothing |
| 2 | `phase-2` | Blocks, Entities, World query | Phase 1 |
| 3 | `phase-3` | Inventory, Crafting, Containers | Phase 2 |
| 4 | `phase-4` | Combat, Vehicles, Advanced | Phase 2 |

Each issue contains:

- **Intent**: What the method should DO (edition-agnostic)
- **Java reference**: How JavaAdapter implements it (packet names, fields)
- **Bedrock spec**: Links to Mojang protocol docs for the equivalent packet
- **Test criteria**: How to verify it works
- **Estimated scope**: S (< 1hr), M (1-3hr), L (3-8hr)

### For AI Agent Sessions

1. Pick an issue labeled `good-first-issue` or `agent-ready`
2. Read this file and `.claude/rules/project.md`
3. Read the JavaAdapter method for context
4. Read the linked Bedrock protocol doc
5. Implement the BedrockAdapter method
6. Write/run the test
7. Submit PR

### For Humans

Same as above, but you can also:
- Create new issues by identifying gaps
- Review agent-submitted PRs
- Work on the test infrastructure
- Improve protocol documentation mapping

## Implementation Pattern

Every BedrockAdapter method follows this pattern:

```typescript
/**
 * [Method name] — [one-line intent description]
 * 
 * Bedrock: '[packet_name]' packet
 * Java equivalent: '[java_packet_name]' (see JavaAdapter)
 * Spec: [link to Mojang protocol docs]
 * 
 * Differences from Java:
 *   - [key difference 1]
 *   - [key difference 2]
 */
sendSomething(args: SomeType): void {
  this.requireConnection();
  this.client!.write('bedrock_packet_name', {
    // Map intent args to Bedrock packet fields
    field1: args.someProperty,
    field2: this.convertSomething(args.otherProperty),
  });
}
```

For **event normalization** (server→client), the pattern is:

```typescript
// In connect(), add packet listener:
this.client!.on('bedrock_packet_name', (packet: any) => {
  // Normalize to AdapterEvents shape
  const normalized: SomeEventType = {
    field1: packet.bedrock_field,
    field2: this.convertBack(packet.other_field),
  };
  this.emit('eventName', normalized);
});
```

## Testing

Tests run against real servers using Docker:

```bash
# Start both test servers
docker compose up -d

# Run all tests
npm test

# Run tests for a specific method
npm test -- --grep "sendDigStart"

# Run only Bedrock tests
npm test -- --grep "BedrockAdapter"
```

### Test Structure

Each adapter method has a test that:
1. Connects to the appropriate test server
2. Executes the adapter method
3. Verifies the expected game state change
4. Confirms the event was emitted with correct shape

```typescript
describe('sendDigStart', () => {
  it('should break a block on Java', async () => {
    const adapter = createAdapter('java');
    await adapter.connect(javaTestConfig);
    // Place a known block, dig it, verify it's gone
  });

  it('should break a block on Bedrock', async () => {
    const adapter = createAdapter('bedrock');
    await adapter.connect(bedrockTestConfig);
    // Same test, different adapter — behavior should match
  });
});
```

### Behavioral Equivalence

The key testing principle: **both adapters should produce the same observable
result for the same intent.** The packets differ, but the outcome (block broken,
item moved, entity damaged) should be identical.

## Project Structure

```
src/
  types/
    GameAdapter.ts       # The interface — read this first
  adapters/
    JavaAdapter.ts       # Reference implementation
    BedrockAdapter.ts    # Where contributors work
    AdapterFactory.ts    # Edition selection
  events/
    EventNormalizer.ts   # Shared event normalization utilities
test/
  adapters/
    java/                # Java-specific tests
    bedrock/             # Bedrock-specific tests
    shared/              # Cross-edition behavioral tests
  fixtures/              # Test worlds, configs
docker/
  docker-compose.yml     # Java + Bedrock test servers
docs/
  PACKET_MAP.md          # Java↔Bedrock packet equivalence table
  PROTOCOL_NOTES.md      # Gotchas and edge cases
.claude/
  rules/
    project.md           # Agent context for Claude Code sessions
```

## Key Resources

- [Mojang Bedrock Protocol Docs](https://github.com/Mojang/bedrock-protocol-docs)
- [Bedrock Wiki - Protocol](https://wiki.bedrock.dev/servers/bedrock)
- [bedrock-protocol npm](https://github.com/PrismarineJS/bedrock-protocol)
- [mineflayer API docs](https://github.com/PrismarineJS/mineflayer/blob/master/docs/api.md)
- [Minecraft Wiki - Bedrock Protocol](https://minecraft.wiki/w/Bedrock_Edition_protocol)

## "Donate a Session"

Got Claude Code / an AI coding agent? You can contribute a session:

1. Fork the repo
2. `git checkout -b bedrock/[method-name]`
3. Point your agent at an `agent-ready` issue
4. Agent reads `.claude/rules/project.md` → implements → tests → commits
5. Open PR
6. CI runs tests against Bedrock Dedicated Server in Docker
7. Maintainer reviews and merges

No prior Minecraft protocol knowledge needed — each issue is self-contained
with all the context an agent (or human) needs to implement it.
