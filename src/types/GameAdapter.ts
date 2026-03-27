/**
 * GameAdapter Interface
 * 
 * The abstraction boundary between mineflayer's plugin/bot API and
 * edition-specific protocol implementations (Java Edition / Bedrock Edition).
 * 
 * Design principles:
 * - Methods express INTENT, not packets ("dig this block" not "send packet 0x1A")
 * - Events flow UP through a normalizer (both editions emit the same event shapes)
 * - The transactional model is the base (Java's simpler model is a degenerate case)
 * - Escape hatch exists for edition-specific needs (adapter.sendRaw, adapter.edition)
 * 
 * Implementation phases:
 *   Phase 1: Connection, Authentication, Movement, Chat
 *   Phase 2: Blocks (dig, place, query), Entities (track, interact)
 *   Phase 3: Inventory, Crafting, Containers
 *   Phase 4: Combat, Vehicles, Advanced mechanics
 */

import { EventEmitter } from 'events';
import { Vec3 } from 'vec3';

// ─── Core Types ──────────────────────────────────────────────────────────────

export type Edition = 'java' | 'bedrock';

export interface ConnectionOptions {
  host: string;
  port: number;
  username: string;
  auth: 'microsoft' | 'offline';
  version?: string;
}

export interface BlockInfo {
  position: Vec3;
  type: number;          // Normalized block type ID
  name: string;          // e.g. "stone", "oak_planks"  
  metadata: number;
  stateId?: number;
  blockEntity?: Record<string, unknown>;
}

export interface EntityInfo {
  id: number;
  type: string;          // Normalized entity type name
  position: Vec3;
  velocity: Vec3;
  yaw: number;
  pitch: number;
  metadata: Record<string, unknown>;
  equipment?: ItemInfo[];
}

export interface ItemInfo {
  type: number;
  name: string;
  count: number;
  metadata: number;
  nbt?: Record<string, unknown>;
  slot?: number;
}

export interface WindowInfo {
  id: number;
  type: string;          // "inventory", "chest", "crafting_table", etc.
  title?: string;
  slots: (ItemInfo | null)[];
}

/**
 * Inventory transaction — the general model.
 * Java's click-based system maps to this; Bedrock's ItemStackRequest IS this.
 */
export interface InventoryTransaction {
  type: 'move' | 'drop' | 'use' | 'craft' | 'swap';
  sourceWindow: number;
  sourceSlot: number;
  destWindow?: number;
  destSlot?: number;
  item: ItemInfo;
  count?: number;
}

export interface ChatMessage {
  text: string;
  sender?: string;
  type: 'chat' | 'system' | 'action_bar' | 'whisper';
  timestamp: number;
}

export interface PositionUpdate {
  position: Vec3;
  yaw: number;
  pitch: number;
  onGround: boolean;
}

export interface DigestAction {
  position: Vec3;
  face: number;           // 0-5 block face
}

export interface PlaceAction {
  position: Vec3;         // Block to place against
  face: number;
  cursorX: number;
  cursorY: number;
  cursorZ: number;
  item: ItemInfo;
}

// ─── Normalized Events ───────────────────────────────────────────────────────
// Both editions emit these same event shapes to mineflayer's plugin layer.

export interface AdapterEvents {
  // Connection
  'connected': ()                           => void;
  'disconnected': (reason: string)          => void;
  'error': (error: Error)                   => void;
  'spawned': ()                             => void;

  // World  
  'blockUpdate': (oldBlock: BlockInfo | null, newBlock: BlockInfo) => void;
  'chunkLoaded': (x: number, z: number)     => void;
  'chunkUnloaded': (x: number, z: number)   => void;

  // Entities
  'entitySpawned': (entity: EntityInfo)     => void;
  'entityDespawned': (entity: EntityInfo)   => void;
  'entityMoved': (entity: EntityInfo)       => void;
  'entityEquipment': (entity: EntityInfo)   => void;

  // Player state
  'health': (health: number, food: number, saturation: number) => void;
  'position': (update: PositionUpdate)      => void;
  'respawn': ()                             => void;
  'death': ()                               => void;
  'experience': (level: number, points: number, progress: number) => void;

  // Inventory
  'windowOpen': (window: WindowInfo)        => void;
  'windowClose': (windowId: number)         => void;
  'slotUpdate': (windowId: number, slot: number, item: ItemInfo | null) => void;

  // Chat
  'chat': (message: ChatMessage)            => void;

  // Interaction feedback
  'digComplete': (position: Vec3)           => void;
  'digAborted': (position: Vec3)            => void;
  'placeComplete': (position: Vec3)         => void;
}

// ─── The Adapter Interface ───────────────────────────────────────────────────

export interface GameAdapter extends EventEmitter {
  readonly edition: Edition;
  readonly connected: boolean;

  // ── Phase 1: Connection & Basics ─────────────────────────────────────────

  /** Connect to server and complete auth handshake */
  connect(options: ConnectionOptions): Promise<void>;

  /** Graceful disconnect */
  disconnect(reason?: string): Promise<void>;

  /** Send chat message or command */
  sendChat(message: string): void;

  /** Send position/look update to server */
  sendPosition(update: PositionUpdate): void;

  /** Send arm swing animation */
  sendArmSwing(hand?: 'main' | 'off'): void;

  /** Send sneak state */
  sendSneak(sneaking: boolean): void;

  /** Send sprint state */
  sendSprint(sprinting: boolean): void;

  /** Send jump */
  sendJump(): void;

  // ── Phase 2: Block & Entity Interaction ──────────────────────────────────

  /** Start digging a block */
  sendDigStart(action: DigestAction): void;

  /** Cancel digging */
  sendDigCancel(action: DigestAction): void;

  /** Finish digging (Java: sends finish packet; Bedrock: may be implicit) */
  sendDigFinish(action: DigestAction): void;

  /** Place a block */
  sendPlace(action: PlaceAction): void;

  /** Interact with entity (right-click) */
  sendEntityInteract(entityId: number, sneaking: boolean): void;

  /** Attack entity */
  sendEntityAttack(entityId: number): void;

  /** Query block at position from local world state */
  getBlock(position: Vec3): BlockInfo | null;

  /** Query entity by ID from local state */
  getEntity(entityId: number): EntityInfo | null;

  /** Find blocks matching criteria within radius */
  findBlocks(options: {
    matching: number | string | ((block: BlockInfo) => boolean);
    point?: Vec3;
    maxDistance?: number;
    count?: number;
  }): Vec3[];

  // ── Phase 3: Inventory & Crafting ────────────────────────────────────────

  /** 
   * Execute an inventory transaction.
   * Java adapter: translates to click packets.
   * Bedrock adapter: wraps in ItemStackRequest.
   */
  sendInventoryTransaction(transaction: InventoryTransaction): Promise<boolean>;

  /** Close current window/container */
  sendWindowClose(windowId: number): void;

  /** Get current inventory state */
  getInventory(): WindowInfo;

  /** Get held item (main hand) */
  getHeldItem(): ItemInfo | null;

  /** Select hotbar slot (0-8) */
  sendHotbarSelect(slot: number): void;

  /** Use/activate held item (right-click in air) */
  sendUseItem(hand?: 'main' | 'off'): void;

  /** Drop item from inventory */
  sendDropItem(slot: number, full: boolean): void;

  // ── Phase 4: Combat & Vehicles ───────────────────────────────────────────

  /** Mount entity (vehicle, horse, boat, etc.) */
  sendMount(entityId: number): void;

  /** Dismount current vehicle */
  sendDismount(): void;

  /** Steer vehicle */
  sendSteerVehicle(sideways: number, forward: number, jump: boolean, unmount: boolean): void;

  // ── Escape Hatch ─────────────────────────────────────────────────────────

  /** Send a raw protocol packet. Type depends on edition. */
  sendRaw(packetName: string, data: Record<string, unknown>): void;

  /** Access the underlying protocol client (minecraft-protocol or bedrock-protocol) */
  getProtocolClient(): unknown;
}
