---
name: Adapter Method Implementation
about: Implement a BedrockAdapter method
title: "bedrock: implement [METHOD_NAME]"
labels: ["agent-ready", "phase-N"]
---

## Intent

**Method:** `sendPlace(action: PlaceAction)`  
**What it does:** Places a block in the world at the specified position and face.

## Java Reference

File: `src/adapters/JavaAdapter.ts`

Java uses `block_place` packet:
```typescript
this.client!.write('block_place', {
  location: { x, y, z },
  direction: face,
  hand: 0,
  cursorX, cursorY, cursorZ,
  insideBlock: false,
  sequence: 0,
});
```

## Bedrock Spec

**Packet:** `inventory_transaction` with `transaction_type: 'item_use'`

**Docs:** https://github.com/Mojang/bedrock-protocol-docs  
**Wiki:** https://wiki.bedrock.dev/servers/bedrock

**Key differences from Java:**
- Block placement goes through the inventory transaction system, not a dedicated packet
- Must include held item data, player position, and block runtime ID
- Server confirms via `inventory_transaction` response

**Packet structure (from bedrock-protocol):**
```typescript
this.client!.write('inventory_transaction', {
  transaction: {
    legacy: { type: 'legacy_request_id', request_id: 0 },
    transaction_type: 'item_use',
    actions: [],
    transaction_data: {
      action_type: 'place',          // 'place' | 'use' | 'destroy'
      block_position: { x, y, z },
      face: 0-5,
      hotbar_slot: 0-8,
      held_item: { network_id, count, metadata, ... },
      player_position: { x, y, z },
      click_position: { x, y, z },   // Cursor position on face
      block_runtime_id: 0,
    }
  }
});
```

## Test Criteria

- [ ] Places a stone block at a known position on Bedrock server
- [ ] Block appears at the correct coordinates (verify via getBlock or server query)
- [ ] PlaceAction fields (face, cursor position) are respected
- [ ] Cross-edition test confirms same outcome on Java and Bedrock

## Scope

**Estimate:** M (1-3 hours)  
**Depends on:** Phase 1 connection working  
**Files to modify:**
- `src/adapters/BedrockAdapter.ts` — implement `sendPlace()`
- `test/adapters/bedrock/place.test.ts` — create
- `test/adapters/shared/place.test.ts` — create
