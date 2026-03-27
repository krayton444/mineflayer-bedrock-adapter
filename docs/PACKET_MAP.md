# Java ↔ Bedrock Packet Map

Quick reference for contributors implementing BedrockAdapter methods.
Each row maps a GameAdapter intent to the packets used by each edition.

## Phase 1: Connection & Basics

| Intent | Java Packet | Bedrock Packet | Notes |
|--------|-------------|----------------|-------|
| Connect | `login` (handled by mc-protocol) | `login` (handled by bedrock-protocol) | Both libs handle auth internally |
| Chat message | `chat_message` | `text` (type: 'chat') | Bedrock has more chat types |
| Command | `chat_command` | `command_request` | Bedrock separates commands from chat |
| Position update | `position_look` | `move_player` | Bedrock: floats + head_yaw + mode |
| Arm swing | `arm_animation` | `animate` | Bedrock: no off-hand distinction in animation |
| Sneak | `entity_action` (id 0/1) | `player_action` (start_sneak/stop_sneak) | |
| Sprint | `entity_action` (id 3/4) | `player_action` (start_sprint/stop_sprint) | |
| Jump | *(physics layer)* | `player_action` (jump) | Bedrock has explicit jump packet |

## Phase 2: Blocks & Entities

| Intent | Java Packet | Bedrock Packet | Notes |
|--------|-------------|----------------|-------|
| Start dig | `block_dig` (status 0) | `player_action` (start_break) | |
| Cancel dig | `block_dig` (status 1) | `player_action` (abort_break) | |
| Finish dig | `block_dig` (status 2) | `player_action` (stop_break) | |
| Place block | `block_place` | `inventory_transaction` (item_use, place) | **Major difference** — Bedrock routes through inventory system |
| Entity interact | `use_entity` (mouse 0) | `inventory_transaction` (item_use_on_entity) | Same — goes through inventory |
| Entity attack | `use_entity` (mouse 1) | `inventory_transaction` (item_use_on_entity, attack) | |
| Block update (recv) | `block_change` | `update_block` | |
| Entity spawn (recv) | `spawn_entity` | `add_entity` / `add_player` | Bedrock splits player/entity |
| Entity move (recv) | `entity_move_look` | `move_entity_delta` | Bedrock uses delta encoding |

## Phase 3: Inventory & Crafting

| Intent | Java Packet | Bedrock Packet | Notes |
|--------|-------------|----------------|-------|
| Move item | `window_click` (mode 0) | `item_stack_request` (take+place) | **Completely different model** |
| Drop item | `window_click` (mode 4) | `item_stack_request` (drop) | |
| Swap items | `window_click` (mode 0, two clicks) | `item_stack_request` (swap) | Bedrock: single atomic operation |
| Craft | `window_click` (crafting output slot) | `item_stack_request` (craft_recipe) | |
| Hotbar select | `held_item_slot` | `mob_equipment` | Bedrock includes item data |
| Use item | `use_item` | `inventory_transaction` (item_use, use) | |
| Open container (recv) | `open_window` | `container_open` | |
| Close container | `close_window` | `container_close` | |
| Slot update (recv) | `set_slot` | `inventory_slot` / `inventory_content` | Bedrock can send full inventory |
| Confirm transaction (recv) | `transaction` | `item_stack_response` | |

## Phase 4: Combat & Vehicles

| Intent | Java Packet | Bedrock Packet | Notes |
|--------|-------------|----------------|-------|
| Mount | `use_entity` (interact) | `interact` (ride) | |
| Dismount | `entity_action` (id 5) | `interact` (leave_vehicle) | |
| Steer vehicle | `steer_vehicle` | `player_input` | Similar fields |

## Events (Server → Client)

| AdapterEvent | Java Packet | Bedrock Packet | Notes |
|--------------|-------------|----------------|-------|
| `health` | `update_health` | `update_attributes` | Bedrock: generic attribute system |
| `chat` | `chat` / `system_chat` | `text` | |
| `position` | `position` | `move_player` (for our entity) | |
| `death` | `death_combat_event` | `death_info` | |
| `respawn` | `respawn` | `respawn` | |
| `experience` | `experience` | `update_attributes` | Bedrock: via attribute system |
| `blockUpdate` | `block_change` | `update_block` | |
| `chunkLoaded` | `map_chunk` | `level_chunk` | Different chunk formats |
| `entitySpawned` | `spawn_entity` | `add_entity` | |
| `entityMoved` | `entity_move_look` | `move_entity_delta` | |
| `windowOpen` | `open_window` | `container_open` | |
| `slotUpdate` | `set_slot` | `inventory_slot` | |

## Key Architectural Differences

### Inventory Transaction Model

**Java**: Click-based. Client sends individual click events (left-click slot,
right-click slot). Server tracks cursor item state. Multiple clicks = one
logical move.

**Bedrock**: Request-based. Client sends a single `item_stack_request` describing
the complete intended operation (take from here, place there). Server approves
or rejects atomically via `item_stack_response`.

The GameAdapter interface uses the transaction model (closer to Bedrock).
JavaAdapter translates transactions into click sequences.

### Entity Runtime IDs

**Java**: Entities have persistent network IDs assigned by server.
**Bedrock**: Entities have `runtime_entity_id` (bigint) that can change on respawn.
The adapter must track the player's own runtime ID from the `start_game` packet.

### Block State Representation

**Java**: Block state ID (integer mapping to property combinations).
**Bedrock**: Block runtime ID (changes per version). Block data stored differently
in chunks. `minecraft-data` Bedrock support needed for proper mapping.
