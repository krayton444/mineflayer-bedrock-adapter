/**
 * JavaAdapter — Java Edition protocol implementation
 * 
 * This adapter wraps node-minecraft-protocol (the existing mineflayer transport)
 * and translates GameAdapter intents into Java Edition packets.
 * 
 * This serves as the REFERENCE IMPLEMENTATION. Contributors building the
 * BedrockAdapter should match the behavior of each method here, using
 * bedrock-protocol packets instead.
 * 
 * Status: Phase 1 (Connection, Movement, Chat) — implemented
 *         Phase 2-4 — stubbed, awaiting implementation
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

// Type for the minecraft-protocol client
type JavaClient = any; // In production: import from 'minecraft-protocol'

export class JavaAdapter extends EventEmitter implements GameAdapter {
  readonly edition: Edition = 'java';
  private client: JavaClient | null = null;
  private _connected = false;

  get connected(): boolean {
    return this._connected;
  }

  // ══════════════════════════════════════════════════════════════════════════
  // Phase 1: Connection & Basics
  // ══════════════════════════════════════════════════════════════════════════

  async connect(options: ConnectionOptions): Promise<void> {
    const mc = require('minecraft-protocol');

    this.client = mc.createClient({
      host: options.host,
      port: options.port || 25565,
      username: options.username,
      auth: options.auth,
      version: options.version,
      disableChatSigning: true, // Required for offline mode in 1.19+
    });

    return new Promise((resolve, reject) => {
      // In 1.21+, event order is: playerJoin → spawn → login
      // We must set _connected before spawn resolves the promise,
      // otherwise callers get "Not connected" immediately after connect().
      this.client!.once('playerJoin', () => {
        this._connected = true;
        this.emit('connected');
      });

      this.client!.once('spawn', () => {
        // Ensure _connected is set even if playerJoin didn't fire (older versions)
        this._connected = true;
        this.emit('spawned');
        resolve();
      });

      this.client!.once('error', (err: Error) => {
        this.emit('error', err);
        reject(err);
      });

      this.client!.on('end', (reason: string) => {
        this._connected = false;
        this.emit('disconnected', reason || 'Connection closed');
      });

      // ── Event normalization: packets → AdapterEvents ─────────────────

      // minecraft-protocol 1.19+ emits 'playerChat' and 'systemChat'
      // instead of the legacy 'chat' event.
      this.client!.on('playerChat', (packet: any) => {
        const message: ChatMessage = {
          text: packet.plainMessage || packet.formattedMessage || packet.unsignedContent || '',
          sender: packet.senderName || packet.sender,
          type: 'chat',
          timestamp: Date.now(),
        };
        this.emit('chat', message);
      });

      this.client!.on('systemChat', (packet: any) => {
        const message: ChatMessage = {
          text: packet.content || packet.formattedMessage || '',
          sender: undefined,
          type: packet.isActionBar ? 'action_bar' : 'system',
          timestamp: Date.now(),
        };
        this.emit('chat', message);
      });

      this.client!.on('position', (packet: any) => {
        const update: PositionUpdate = {
          position: new Vec3(packet.x, packet.y, packet.z),
          yaw: packet.yaw,
          pitch: packet.pitch,
          onGround: packet.onGround ?? true,
        };
        this.emit('position', update);
      });

      this.client!.on('update_health', (packet: any) => {
        this.emit('health', packet.health, packet.food, packet.foodSaturation);
      });

      this.client!.on('respawn', () => {
        this.emit('respawn');
      });

      this.client!.on('death_combat_event', () => {
        this.emit('death');
      });
    });
  }

  async disconnect(reason?: string): Promise<void> {
    if (this.client) {
      this.client.end(reason || 'Disconnect requested');
      this._connected = false;
    }
  }

  /**
   * Send chat message or command.
   * 
   * Java: packet 'chat' (pre-1.19) or 'chat_message' (1.19+)
   * The protocol library handles version differences.
   */
  sendChat(message: string): void {
    this.requireConnection();
    // Use the protocol library's built-in chat() method which handles
    // message signing, timestamps, and version-specific packet formats.
    this.client!.chat(message);
  }

  /**
   * Send position + look update.
   * 
   * Java: 'position_look' packet (0x15)
   * Sent every tick by mineflayer's physics loop.
   */
  sendPosition(update: PositionUpdate): void {
    this.requireConnection();
    this.client!.write('position_look', {
      x: update.position.x,
      y: update.position.y,
      z: update.position.z,
      yaw: update.yaw,
      pitch: update.pitch,
      onGround: update.onGround,
    });
  }

  /**
   * Arm swing animation.
   * Java: 'arm_animation' packet with hand field.
   */
  sendArmSwing(hand: 'main' | 'off' = 'main'): void {
    this.requireConnection();
    this.client!.write('arm_animation', {
      hand: hand === 'main' ? 0 : 1,
    });
  }

  /**
   * Sneak/crouch state.
   * Java: 'entity_action' with actionId 0 (start) or 1 (stop).
   */
  sendSneak(sneaking: boolean): void {
    this.requireConnection();
    this.client!.write('entity_action', {
      entityId: this.client!.entityId,
      actionId: sneaking ? 0 : 1, // 0 = start sneaking, 1 = stop sneaking
      jumpBoost: 0,
    });
  }

  /**
   * Sprint state.
   * Java: 'entity_action' with actionId 3 (start) or 4 (stop).
   */
  sendSprint(sprinting: boolean): void {
    this.requireConnection();
    this.client!.write('entity_action', {
      entityId: this.client!.entityId,
      actionId: sprinting ? 3 : 4, // 3 = start sprinting, 4 = stop sprinting
      jumpBoost: 0,
    });
  }

  /**
   * Jump — not a distinct packet in Java.
   * Handled by physics layer setting onGround=false in position update.
   * Included in adapter interface for Bedrock compatibility where it may differ.
   */
  sendJump(): void {
    // In Java, jumping is handled by the physics engine modifying
    // the position update's onGround field and y velocity.
    // This is a no-op at the packet level — the physics layer calls sendPosition.
  }

  // ══════════════════════════════════════════════════════════════════════════
  // Phase 2: Block & Entity Interaction (reference stubs)
  // ══════════════════════════════════════════════════════════════════════════

  /**
   * Start digging a block.
   * Java: 'block_dig' with status 0 (started_digging), position, face.
   */
  sendDigStart(action: DigAction): void {
    this.requireConnection();
    this.client!.write('block_dig', {
      status: 0, // started_digging
      location: {
        x: action.position.x,
        y: action.position.y,
        z: action.position.z,
      },
      face: action.face,
      sequence: 0,
    });
  }

  /**
   * Cancel digging.
   * Java: 'block_dig' with status 1 (cancelled_digging).
   */
  sendDigCancel(action: DigAction): void {
    this.requireConnection();
    this.client!.write('block_dig', {
      status: 1, // cancelled_digging
      location: {
        x: action.position.x,
        y: action.position.y,
        z: action.position.z,
      },
      face: action.face,
      sequence: 0,
    });
  }

  /**
   * Finish digging.
   * Java: 'block_dig' with status 2 (finished_digging).
   */
  sendDigFinish(action: DigAction): void {
    this.requireConnection();
    this.client!.write('block_dig', {
      status: 2, // finished_digging
      location: {
        x: action.position.x,
        y: action.position.y,
        z: action.position.z,
      },
      face: action.face,
      sequence: 0,
    });
  }

  /**
   * Place a block.
   * Java: 'block_place' packet.
   */
  sendPlace(action: PlaceAction): void {
    this.requireConnection();
    this.client!.write('block_place', {
      location: {
        x: action.position.x,
        y: action.position.y,
        z: action.position.z,
      },
      direction: action.face,
      hand: 0,
      cursorX: action.cursorX,
      cursorY: action.cursorY,
      cursorZ: action.cursorZ,
      insideBlock: false,
      sequence: 0,
    });
  }

  sendEntityInteract(entityId: number, sneaking: boolean): void {
    this.requireConnection();
    this.client!.write('use_entity', {
      target: entityId,
      mouse: 0, // interact
      sneaking,
    });
  }

  sendEntityAttack(entityId: number): void {
    this.requireConnection();
    this.client!.write('use_entity', {
      target: entityId,
      mouse: 1, // attack
      sneaking: false,
    });
  }

  // World query — these delegate to prismarine-world, not packet-level
  getBlock(_position: Vec3): BlockInfo | null {
    // TODO: Implement via prismarine-world integration
    throw new Error('Not yet implemented — requires prismarine-world wiring');
  }

  getEntity(_entityId: number): EntityInfo | null {
    // TODO: Implement via entity tracker
    throw new Error('Not yet implemented — requires entity tracker wiring');
  }

  findBlocks(_options: any): Vec3[] {
    throw new Error('Not yet implemented — requires prismarine-world wiring');
  }

  // ══════════════════════════════════════════════════════════════════════════
  // Phase 3: Inventory & Crafting (stubs)
  // ══════════════════════════════════════════════════════════════════════════

  /**
   * Inventory transaction — Java implementation.
   * 
   * Java uses a click-based model:
   *   - 'window_click' packet with mode, button, slot
   *   - Server confirms with 'transaction' packet
   * 
   * The adapter translates the general InventoryTransaction into
   * the appropriate click sequence.
   */
  async sendInventoryTransaction(transaction: InventoryTransaction): Promise<boolean> {
    this.requireConnection();

    switch (transaction.type) {
      case 'move':
        // Java: click source slot (pickup), click dest slot (place)
        this.client!.write('window_click', {
          windowId: transaction.sourceWindow,
          slot: transaction.sourceSlot,
          mouseButton: 0,
          action: 0, // transaction counter
          mode: 0,   // normal click
          item: this.serializeItem(transaction.item),
        });
        if (transaction.destSlot !== undefined) {
          this.client!.write('window_click', {
            windowId: transaction.destWindow ?? transaction.sourceWindow,
            slot: transaction.destSlot,
            mouseButton: 0,
            action: 1,
            mode: 0,
            item: this.serializeItem(transaction.item),
          });
        }
        return true;

      case 'drop':
        this.client!.write('window_click', {
          windowId: transaction.sourceWindow,
          slot: transaction.sourceSlot,
          mouseButton: 0,
          action: 0,
          mode: 4, // drop mode
          item: this.serializeItem(transaction.item),
        });
        return true;

      default:
        throw new Error(`Transaction type '${transaction.type}' not yet implemented`);
    }
  }

  sendWindowClose(windowId: number): void {
    this.requireConnection();
    this.client!.write('close_window', { windowId });
  }

  getInventory(): WindowInfo {
    throw new Error('Not yet implemented');
  }

  getHeldItem(): ItemInfo | null {
    throw new Error('Not yet implemented');
  }

  sendHotbarSelect(slot: number): void {
    this.requireConnection();
    this.client!.write('held_item_slot', { slotId: slot });
  }

  sendUseItem(hand: 'main' | 'off' = 'main'): void {
    this.requireConnection();
    this.client!.write('use_item', {
      hand: hand === 'main' ? 0 : 1,
      sequence: 0,
    });
  }

  sendDropItem(slot: number, full: boolean): void {
    this.requireConnection();
    this.client!.write('window_click', {
      windowId: 0,
      slot,
      mouseButton: full ? 1 : 0,
      action: 0,
      mode: 4,
      item: { present: false },
    });
  }

  // ══════════════════════════════════════════════════════════════════════════
  // Phase 4: Combat & Vehicles (stubs)
  // ══════════════════════════════════════════════════════════════════════════

  sendMount(entityId: number): void {
    this.sendEntityInteract(entityId, false);
  }

  sendDismount(): void {
    this.requireConnection();
    this.client!.write('entity_action', {
      entityId: this.client!.entityId,
      actionId: 5, // leave_bed (also used for dismount in some contexts)
      jumpBoost: 0,
    });
  }

  sendSteerVehicle(sideways: number, forward: number, jump: boolean, unmount: boolean): void {
    this.requireConnection();
    let flags = 0;
    if (jump) flags |= 0x01;
    if (unmount) flags |= 0x02;
    this.client!.write('steer_vehicle', {
      sideways,
      forward,
      jump: flags,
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

  private requireConnection(): void {
    if (!this.client || !this._connected) {
      throw new Error('Not connected — call connect() first');
    }
  }

  private normalizeJavaChatType(position: number): ChatMessage['type'] {
    switch (position) {
      case 0: return 'chat';
      case 1: return 'system';
      case 2: return 'action_bar';
      default: return 'system';
    }
  }

  private serializeItem(item: ItemInfo): Record<string, unknown> {
    return {
      present: true,
      itemId: item.type,
      itemCount: item.count,
      nbtData: item.nbt || undefined,
    };
  }
}
