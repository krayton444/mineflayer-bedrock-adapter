# mineflayer-bedrock-adapter

**Bringing Minecraft bot AI to Bedrock Edition.**

An adapter layer that lets [mineflayer](https://github.com/PrismarineJS/mineflayer) — and everything built on it (VOYAGER, custom bots, AI agents) — work with Bedrock Edition, not just Java Edition.

## The Problem

Mineflayer is the backbone of Minecraft AI agent research. VOYAGER, GITM, and hundreds of custom bots use it. But it only speaks Java Edition protocol. Bedrock Edition — the version running on consoles, mobile, and Windows 10/11 — uses a completely different protocol (UDP/RakNet vs TCP, different packet structures, different inventory model). The 400M+ Bedrock players are locked out.

## The Approach

Instead of forking mineflayer, we insert a **translation layer**:

```
  Bot code / VOYAGER / Plugins
          │
    GameAdapter interface  ← edition-agnostic intents
          │
    ┌─────┴─────┐
    │           │
 JavaAdapter  BedrockAdapter
    │           │
 mc-protocol  bedrock-protocol
```

Plugins express intent ("dig this block"). The adapter translates to the right packets for the target edition. Both adapters emit the same normalized events back up.

## Status

| Phase | Scope | Java | Bedrock |
|-------|-------|------|---------|
| 1 | Connection, Movement, Chat | ✅ | ✅ |
| 2 | Blocks, Entities | ✅ | 🔨 In Progress |
| 3 | Inventory, Crafting | ✅ | 📋 Planned |
| 4 | Combat, Vehicles | ✅ | 📋 Planned |

## Quick Start

```bash
git clone https://github.com/[org]/mineflayer-bedrock-adapter
cd mineflayer-bedrock-adapter
npm install

# Start test servers
docker compose up -d

# Run tests
npm test
```

## Usage

```typescript
import { createAdapter } from 'mineflayer-bedrock-adapter';

const bot = createAdapter('bedrock');

await bot.connect({
  host: 'localhost',
  port: 19132,
  username: 'MyBot',
  auth: 'offline',
});

bot.on('spawned', () => {
  bot.sendChat('Hello Bedrock world!');
});

bot.on('chat', (message) => {
  console.log(`${message.sender}: ${message.text}`);
});
```

## Contributing

**This project is designed for parallel contribution.** Each adapter method is a self-contained work unit with clear specs, a reference implementation (JavaAdapter), and test criteria.

Contributions welcome from:
- **Humans** — pick an issue, implement, PR
- **AI agents** — point your Claude Code / coding agent at an `agent-ready` issue. The `.claude/rules/project.md` file gives full context.

See [CONTRIBUTING.md](./CONTRIBUTING.md) for the full guide.

### "Donate a Session"

Got a Claude Code subscription? Fork, branch, point your agent at an issue, let it implement + test, open PR. The repo is structured so each task is completable in a single agent session.

## Architecture

- `src/types/GameAdapter.ts` — The interface contract (read this first)
- `src/adapters/JavaAdapter.ts` — Reference implementation (Java Edition)
- `src/adapters/BedrockAdapter.ts` — Where the work happens (Bedrock Edition)
- `docs/PACKET_MAP.md` — Java ↔ Bedrock packet equivalence table

## License

MIT — same as mineflayer.
