/**
 * BedrockAdapter — Bedrock Edition protocol implementation
 * 
 * This adapter wraps bedrock-protocol and translates GameAdapter intents
 * into Bedrock Edition packets.
 * 
 * CONTRIBUTORS: This is where the work happens. Each method needs to:
 *   1. Read the corresponding JavaAdapter method to understand the INTENT
 *   2. Find the equivalent Bedrock packet in Mojang's protocol docs
 *      (https://github.com/Mojang/bedrock-protocol-docs)
 *   3. Implement the translation
 *   4. Add event normalization for server→client packets
 *   5. Write tests that verify behavior matches JavaAdapter
 * 
 * Key Bedrock protocol differences to be aware of:
 *   - UDP/RakNet transport (handled by bedrock-protocol, transparent to us)
 *   - Position uses floats, not doubles
 *   - Inventory uses ItemStackRequest transactions (not click-based)
 *   - Block breaking uses PlayerAction packets with different action IDs
 *   - Entity IDs are runtime IDs, not persistent
 *   - Chat uses TextPacket with multiple message types
 * 
 * Status: Phase 1 (Connection, Movement, Chat) — implemented
 *         Phase 2-4 — stubbed, see GitHub issues for work items
 */

import { EventEmitter } from 'events';
import {
  GameAdapter,
  Edition,
  ConnectionOptions,
  PositionUpdate,
  DigAction,
  PlaceAction,
  InventoryTransaction,
  BlockInfo,
  EntityInfo,
  ItemInfo,
  WindowInfo,
  ChatMessage,
  AdapterEvents,
} from '../types/GameAdapter';
import { Vec3 } from 'vec3';
import { BedrockInventoryTracker } from '../inventory/BedrockInventoryTracker';
import { BedrockEntityTracker } from '../entities/BedrockEntityTracker';

// Type for the bedrock-protocol client
type BedrockClient = any; // In production: import from 'bedrock-protocol'

export class BedrockAdapter extends EventEmitter implements GameAdapter {
  readonly edition: Edition = 'bedrock';
  private client: BedrockClient | null = null;
  private _connected = false;
  private runtimeEntityId: bigint = 0n;
  private _ready = false; // true once start_game is received and runtimeEntityId is valid
  private inventory: BedrockInventoryTracker | null = null;
  private entityTracker: BedrockEntityTracker | null = null;
  private currentPosition: Vec3 = new Vec3(0, 0, 0);
  private currentYaw: number = 0;
  private currentPitch: number = 0;

  get connected(): boolean {
    return this._connected;
  }

  // ══════════════════════════════════════════════════════════════════════════
  // Phase 1: Connection & Basics  ✅ IMPLEMENTED (reference for contributors)
  // ══════════════════════════════════════════════════════════════════════════

  async connect(options: ConnectionOptions): Promise<void> {
    const bedrock = require('bedrock-protocol');

    this.client = bedrock.createClient({
      host: options.host,
      port: options.port || 19132,
      username: options.username,
      offline: options.auth === 'offline',
      version: options.version,  // Must match server version to avoid outdatedServer disconnect
      // bedrock-protocol handles Xbox Live auth when offline=false
    });

    this.inventory = new BedrockInventoryTracker(this.client);
    this.entityTracker = new BedrockEntityTracker(this.client, this);

    return new Promise((resolve, reject) => {
      this.client!.once('join', () => {
        this._connected = true;
        this.emit('connected');
      });

      this.client!.once('spawn', () => {
        this.emit('spawned');
        resolve();
      });

      this.client!.once('error', (err: Error) => {
        this.emit('error', err);
        reject(err);
      });

      this.client!.on('close', () => {
        this._connected = false;
        this.emit('disconnected', 'Connection closed');
      });

      this.client!.on('disconnect', (packet: any) => {
        this._connected = false;
        this.emit('disconnected', packet.message || 'Kicked');
      });

      // ── Event normalization: Bedrock packets → AdapterEvents ─────────

      /**
       * Bedrock start_game packet contains the runtime entity ID
       * we need for all subsequent player action packets.
       */
      this.client!.on('start_game', (packet: any) => {
        this.runtimeEntityId = BigInt(packet.runtime_entity_id);
        this._ready = true;
        if (packet.player_position) {
          this.currentPosition = new Vec3(
            packet.player_position.x,
            packet.player_position.y,
            packet.player_position.z,
          );
        }
      });

      /**
       * Chat normalization.
       * Bedrock TextPacket has a 'type' field:
       *   0 = raw, 1 = chat, 2 = translation, 3 = popup,
       *   4 = jukebox_popup, 5 = tip, 6 = system, 7 = whisper,
       *   8 = announcement, 9 = json_whisper, 10 = json
       */
      this.client!.on('text', (packet: any) => {
        const message: ChatMessage = {
          text: packet.message,
          sender: packet.source_name || undefined,
          type: this.normalizeBedrockChatType(packet.type),
          timestamp: Date.now(),
        };
        this.emit('chat', message);
      });

      /**
       * Position correction from server.
       * Bedrock: 'move_player' or 'correct_player_move_prediction'
       */
      this.client!.on('move_player', (packet: any) => {
        // Only handle if it's about us
        if (BigInt(packet.runtime_id) === this.runtimeEntityId) {
          const update: PositionUpdate = {
            position: new Vec3(packet.position.x, packet.position.y, packet.position.z),
            yaw: packet.yaw,
            pitch: packet.pitch,
            onGround: packet.on_ground ?? true,
          };
          this.currentPosition = update.position;
          this.currentYaw = update.yaw;
          this.currentPitch = update.pitch;
          this.emit('position', update);
        }
      });

      /**
       * Health update.
       * Bedrock: 'update_attributes' packet with health/hunger attributes.
       */
      this.client!.on('update_attributes', (packet: any) => {
        if (BigInt(packet.runtime_entity_id) === this.runtimeEntityId) {
          let health = 20, food = 20, saturation = 5;
          for (const attr of (packet.attributes || [])) {
            switch (attr.name) {
              case 'minecraft:health':
                health = attr.current;
                break;
              case 'minecraft:player.hunger':
                food = attr.current;
                break;
              case 'minecraft:player.saturation':
                saturation = attr.current;
                break;
            }
          }
          this.emit('health', health, food, saturation);
        }
      });

      this.client!.on('respawn', () => {
        this.emit('respawn');
      });

      this.client!.on('death_info', () => {
        this.emit('death');
      });
    });
  }

  async disconnect(reason?: string): Promise<void> {
    if (this.client) {
      this.client.close(reason || 'Disconnect requested');
      this._connected = false;
    }
  }

  /**
   * Send chat message or command.
   * 
   * Bedrock: 'text' packet with type 1 (chat).
   * Commands: 'command_request' packet.
   */
  sendChat(message: string): void {
    this.requireConnection();
    if (message.startsWith('/')) {
      this.client!.write('command_request', {
        command: message.slice(1),
        internal: false,
        version: 52, // command version
        origin: {
          type: 0, // player
          uuid: '',
          request_id: '',
        },
      });
    } else {
      this.client!.write('text', {
        type: 'chat',
        needs_translation: false,
        source_name: this.client!.username || '',
        message,
        xuid: '',
        platform_chat_id: '',
        filtered_message: '',
      });
    }
  }

  /**
   * Send position update.
   * 
   * Bedrock: 'move_player' packet.
   * Note: Bedrock uses floats for position, Java uses doubles.
   * bedrock-protocol handles the encoding.
   */
  sendPosition(update: PositionUpdate): void {
    this.requireConnection();
    this.requireEntityId();
    this.currentPosition = update.position;
    this.currentYaw = update.yaw;
    this.currentPitch = update.pitch;
    this.client!.write('move_player', {
      runtime_id: this.runtimeEntityId.toString(),
      position: {
        x: update.position.x,
        y: update.position.y,
        z: update.position.z,
      },
      pitch: update.pitch,
      yaw: update.yaw,
      head_yaw: update.yaw, // Bedrock has separate head yaw
      mode: 'normal',       // normal, reset, teleport, rotation
      on_ground: update.onGround,
      riding_eid: 0n,
      tick: 0n,
    });
  }

  /**
   * Arm swing animation.
   * Bedrock: 'animate' packet with action_id.
   */
  sendArmSwing(_hand: 'main' | 'off' = 'main'): void {
    this.requireConnection();
    this.requireEntityId();
    // Bedrock's 'animate' packet has no off-hand swing action — swing_arm is
    // the only animation available regardless of hand. Off-hand item use is
    // signalled through inventory_transaction, not the animate packet.
    this.client!.write('animate', {
      action_id: 'swing_arm',
      runtime_entity_id: this.runtimeEntityId.toString(),
    });
  }

  /**
   * Sneak state.
   * Bedrock: 'player_action' with START_SNEAK / STOP_SNEAK.
   */
  sendSneak(sneaking: boolean): void {
    this.requireConnection();
    this.requireEntityId();
    this.client!.write('player_action', {
      runtime_entity_id: this.runtimeEntityId.toString(),
      action: sneaking ? 'start_sneak' : 'stop_sneak',
      position: { x: 0, y: 0, z: 0 },
      result_position: { x: 0, y: 0, z: 0 },
      face: 0,
    });
  }

  /**
   * Sprint state.
   * Bedrock: 'player_action' with START_SPRINT / STOP_SPRINT.
   */
  sendSprint(sprinting: boolean): void {
    this.requireConnection();
    this.requireEntityId();
    this.client!.write('player_action', {
      runtime_entity_id: this.runtimeEntityId.toString(),
      action: sprinting ? 'start_sprint' : 'stop_sprint',
      position: { x: 0, y: 0, z: 0 },
      result_position: { x: 0, y: 0, z: 0 },
      face: 0,
    });
  }

  /**
   * Jump.
   * Bedrock actually has a player_action for jump (unlike Java).
   */
  sendJump(): void {
    this.requireConnection();
    this.requireEntityId();
    this.client!.write('player_action', {
      runtime_entity_id: this.runtimeEntityId.toString(),
      action: 'jump',
      position: { x: 0, y: 0, z: 0 },
      result_position: { x: 0, y: 0, z: 0 },
      face: 0,
    });
  }

  // ══════════════════════════════════════════════════════════════════════════
  // Phase 2: Block & Entity Interaction
  // STATUS: Stubbed — see CONTRIBUTING.md for how to implement
  //
  // Key Bedrock differences:
  //   - Block breaking: 'player_action' with START_BREAK/ABORT_BREAK/STOP_BREAK
  //   - Block placing: 'inventory_transaction' with type 'item_use'
  //     (NOT a separate place packet like Java)
  //   - Entity interaction: 'inventory_transaction' with type 'item_use_on_entity'
  // ══════════════════════════════════════════════════════════════════════════

  /**
   * Start digging a block.
   * Bedrock: 'player_action' with action 'start_break'.
   * 
   * CONTRIBUTOR NOTE: Unlike Java's simple 'block_dig' packet, Bedrock
   * also requires sending 'level_sound_event' for the breaking sound
   * and tracking the break progress client-side.
   */
  sendDigStart(action: DigAction): void {
    this.requireConnection();
    this.requireEntityId();
    this.client!.write('player_action', {
      runtime_entity_id: this.runtimeEntityId.toString(),
      action: 'start_break',
      position: {
        x: action.position.x,
        y: action.position.y,
        z: action.position.z,
      },
      result_position: { x: 0, y: 0, z: 0 },
      face: action.face,
    });
  }

  sendDigCancel(action: DigAction): void {
    this.requireConnection();
    this.requireEntityId();
    this.client!.write('player_action', {
      runtime_entity_id: this.runtimeEntityId.toString(),
      action: 'abort_break',
      position: {
        x: action.position.x,
        y: action.position.y,
        z: action.position.z,
      },
      result_position: { x: 0, y: 0, z: 0 },
      face: action.face,
    });
  }

  sendDigFinish(action: DigAction): void {
    this.requireConnection();
    this.requireEntityId();
    this.client!.write('player_action', {
      runtime_entity_id: this.runtimeEntityId.toString(),
      action: 'stop_break',
      position: {
        x: action.position.x,
        y: action.position.y,
        z: action.position.z,
      },
      result_position: { x: 0, y: 0, z: 0 },
      face: action.face,
    });
  }

  /**
   * Place a block.
   * 
   * CONTRIBUTOR NOTE: Bedrock handles block placement through
   * 'inventory_transaction' with use_item type, NOT a dedicated
   * block_place packet. This is one of the biggest Java→Bedrock
   * differences. The transaction includes the held item, block
   * position, face, and click position.
   */
  sendPlace(action: PlaceAction): void {
    this.requireConnection();
    this.requireEntityId();
    this.client!.write('inventory_transaction', {
      transaction: {
        legacy: { type: 'legacy_request_id', request_id: 0 },
        transaction_type: 'item_use',
        actions: [],
        transaction_data: {
          action_type: 0, // 0 = click_block (place block on block face)
          block_position: {
            x: action.position.x,
            y: action.position.y,
            z: action.position.z,
          },
          face: action.face,
          hotbar_slot: this.inventory?.getCurrentHotbarSlot() ?? 0,
          held_item: this.itemToWireFormat(this.inventory?.getHeldItem() ?? null),
          player_position: this.positionWire,
          click_position: {
            x: action.cursorX,
            y: action.cursorY,
            z: action.cursorZ,
          },
          block_runtime_id: 0,
        },
      },
    });
  }

  /**
   * Entity interaction.
   * Bedrock: 'inventory_transaction' with item_use_on_entity type.
   */
  /**
   * Entity right-click (interact).
   * Bedrock: 'inventory_transaction' with item_use_on_entity, action_type 0.
   */
  sendEntityInteract(entityId: number, sneaking: boolean = false): void {
    this.requireConnection();
    this.requireEntityId();
    this.client!.write('inventory_transaction', {
      transaction: {
        legacy: { type: 'legacy_request_id', request_id: 0 },
        transaction_type: 'item_use_on_entity',
        actions: [],
        transaction_data: {
          runtime_entity_id: BigInt(entityId).toString(),
          action_type: 0, // 0 = interact / right-click
          slot: 0,
          held_item: this.itemToWireFormat(this.inventory?.getHeldItem() ?? null),
          player_position: this.positionWire,
          clicked_position: { x: 0, y: 0, z: 0 },
        },
      },
    });
  }

  /**
   * Entity left-click (attack).
   * Bedrock: 'inventory_transaction' with item_use_on_entity, action_type 1.
   */
  sendEntityAttack(entityId: number): void {
    this.requireConnection();
    this.requireEntityId();
    this.client!.write('inventory_transaction', {
      transaction: {
        legacy: { type: 'legacy_request_id', request_id: 0 },
        transaction_type: 'item_use_on_entity',
        actions: [],
        transaction_data: {
          runtime_entity_id: BigInt(entityId).toString(),
          action_type: 1, // 1 = attack / left-click
          slot: 0,
          held_item: this.itemToWireFormat(this.inventory?.getHeldItem() ?? null),
          player_position: this.positionWire,
          clicked_position: { x: 0, y: 0, z: 0 },
        },
      },
    });
  }

  getBlock(_position: Vec3): BlockInfo | null {
    throw new Error('Not yet implemented — requires prismarine-world Bedrock support');
  }

  getEntity(entityId: number): EntityInfo | null {
    return this.entityTracker?.getEntity(entityId) ?? null;
  }

  findBlocks(_options: any): Vec3[] {
    throw new Error('Not yet implemented — requires prismarine-world Bedrock support');
  }

  // ══════════════════════════════════════════════════════════════════════════
  // Phase 3: Inventory & Crafting
  // STATUS: Stubbed — this is the HARDEST phase
  //
  // Key Bedrock differences:
  //   - No click-based model. Uses ItemStackRequest / ItemStackResponse.
  //   - Client proposes a transaction, server approves/rejects.
  //   - Crafting is also done via ItemStackRequest with craft action.
  //   - Container interactions use container_open / container_close packets.
  // ══════════════════════════════════════════════════════════════════════════

  async sendInventoryTransaction(transaction: InventoryTransaction): Promise<boolean> {
    this.requireConnection();
    if (!this.inventory) {
      throw new Error('Inventory tracker not initialised');
    }

    const requestId = this.inventory.nextRequestId();
    let request;

    switch (transaction.type) {
      case 'move': {
        const count = transaction.count ?? transaction.item.count;
        request = this.inventory.buildMoveRequest(
          requestId,
          count,
          transaction.sourceWindow,
          transaction.sourceSlot,
          transaction.destWindow ?? transaction.sourceWindow,
          transaction.destSlot ?? 0,
        );
        break;
      }

      case 'drop': {
        const count = transaction.count ?? transaction.item.count;
        request = this.inventory.buildDropRequest(
          requestId,
          count,
          transaction.sourceWindow,
          transaction.sourceSlot,
        );
        break;
      }

      case 'swap': {
        request = {
          request_id: requestId,
          actions: [{
            type: 'swap' as const,
            source: { container_id: transaction.sourceWindow, slot: transaction.sourceSlot },
            destination: { container_id: transaction.destWindow ?? transaction.sourceWindow, slot: transaction.destSlot ?? 0 },
          }],
        };
        break;
      }

      case 'use': {
        // Item use (eating, drinking, etc.) — consume action
        request = {
          request_id: requestId,
          actions: [{
            type: 'consume' as const,
            count: transaction.count ?? 1,
            source: { container_id: transaction.sourceWindow, slot: transaction.sourceSlot },
          }],
        };
        break;
      }

      case 'craft': {
        // Crafting — requires recipe ID in the item metadata
        request = {
          request_id: requestId,
          actions: [{
            type: 'craft_recipe' as const,
            recipe_network_id: transaction.item.type,
          }],
        };
        break;
      }

      default:
        throw new Error(`Unknown transaction type: ${(transaction as any).type}`);
    }

    // Send the request and wait for server confirmation
    const resultPromise = this.inventory.trackRequest(requestId);
    this.client!.write('item_stack_request', { requests: [request] });
    return resultPromise;
  }

  sendWindowClose(windowId: number): void {
    this.requireConnection();
    this.client!.write('container_close', {
      window_id: windowId,
      server: false,
    });
  }

  getInventory(): WindowInfo {
    if (!this.inventory) {
      throw new Error('Not connected — inventory tracker not initialised');
    }
    return this.inventory.getInventory();
  }

  getHeldItem(): ItemInfo | null {
    return this.inventory?.getHeldItem() ?? null;
  }

  sendHotbarSelect(slot: number): void {
    this.requireConnection();
    this.requireEntityId();
    this.inventory?.setHotbarSlot(slot);
    this.client!.write('mob_equipment', {
      runtime_entity_id: this.runtimeEntityId.toString(),
      item: this.itemToWireFormat(this.inventory?.getHeldItem() ?? null),
      slot,
      selected_slot: slot,
      window_id: 'inventory',
    });
  }

  /**
   * Use/activate held item in air (right-click in air).
   * Bedrock: 'inventory_transaction' with item_use, action_type 1.
   */
  sendUseItem(_hand: 'main' | 'off' = 'main'): void {
    this.requireConnection();
    this.requireEntityId();
    this.client!.write('inventory_transaction', {
      transaction: {
        legacy: { type: 'legacy_request_id', request_id: 0 },
        transaction_type: 'item_use',
        actions: [],
        transaction_data: {
          action_type: 1, // 1 = use in air (0 = click_block, 2 = destroy_block)
          block_position: { x: 0, y: 0, z: 0 },
          face: -1,
          hotbar_slot: this.inventory?.getCurrentHotbarSlot() ?? 0,
          held_item: this.itemToWireFormat(this.inventory?.getHeldItem() ?? null),
          player_position: this.positionWire,
          click_position: { x: 0, y: 0, z: 0 },
          block_runtime_id: 0,
        },
      },
    });
  }

  sendDropItem(slot: number, full: boolean): void {
    this.requireConnection();
    if (!this.inventory) {
      throw new Error('Inventory tracker not initialised');
    }

    const inv = this.inventory.getInventory();
    const item = inv.slots[slot];
    const count = full ? (item?.count ?? 1) : 1;

    const requestId = this.inventory.nextRequestId();
    const request = this.inventory.buildDropRequest(
      requestId,
      count,
      0, // player inventory container ID
      slot,
    );

    this.client!.write('item_stack_request', { requests: [request] });
  }

  // ══════════════════════════════════════════════════════════════════════════
  // Phase 4: Combat & Vehicles
  // ══════════════════════════════════════════════════════════════════════════

  sendMount(entityId: number): void {
    this.requireConnection();
    this.requireEntityId();
    this.client!.write('interact', {
      action: 'ride',
      runtime_entity_id: BigInt(entityId).toString(),
      position: this.positionWire,
    });
  }

  sendDismount(): void {
    this.requireConnection();
    this.requireEntityId();
    this.client!.write('interact', {
      action: 'leave_vehicle',
      runtime_entity_id: this.runtimeEntityId.toString(),
      position: this.positionWire,
    });
  }

  sendSteerVehicle(sideways: number, forward: number, jump: boolean, unmount: boolean): void {
    this.requireConnection();
    this.client!.write('player_input', {
      motion_x: sideways,
      motion_z: forward,
      jumping: jump,
      sneaking: unmount,
    });
  }

  // ══════════════════════════════════════════════════════════════════════════
  // Escape Hatch
  // ══════════════════════════════════════════════════════════════════════════

  sendRaw(packetName: string, data: Record<string, unknown>): void {
    this.requireConnection();
    this.client!.write(packetName, data);
  }

  getProtocolClient(): unknown {
    return this.client;
  }

  // ══════════════════════════════════════════════════════════════════════════
  // Internal helpers
  // ══════════════════════════════════════════════════════════════════════════

  /**
   * Convert a nullable ItemInfo into the wire format expected by bedrock-protocol
   * for held_item fields inside inventory_transaction and mob_equipment packets.
   */
  private itemToWireFormat(item: ItemInfo | null): Record<string, unknown> {
    if (!item) return { network_id: 0 };
    return {
      network_id: item.type,
      count: item.count,
      metadata: item.metadata,
      ...(item.nbt ? { nbt: item.nbt } : {}),
    };
  }

  private get positionWire(): { x: number; y: number; z: number } {
    return { x: this.currentPosition.x, y: this.currentPosition.y, z: this.currentPosition.z };
  }

  private requireConnection(): void {
    if (!this.client || !this._connected) {
      throw new Error('Not connected — call connect() first');
    }
  }

  private requireEntityId(): void {
    if (!this._ready) {
      throw new Error('Entity ID not yet assigned — start_game packet has not been received');
    }
  }

  private normalizeBedrockChatType(type: string | number): ChatMessage['type'] {
    // Bedrock text packet types
    const typeNum = typeof type === 'string' ? parseInt(type) : type;
    switch (typeNum) {
      case 1: return 'chat';
      case 6: return 'system';
      case 7: return 'whisper';
      case 3: // popup
      case 5: // tip
        return 'action_bar';
      default: return 'system';
    }
  }
}
