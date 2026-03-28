/**
 * BedrockInventoryTracker
 *
 * Listens to Bedrock inventory packets and maintains local slot state.
 * Also provides helpers for building and tracking item_stack_request transactions.
 *
 * Bedrock inventory model differs from Java:
 *   - Server pushes inventory_content (all slots) and inventory_slot (single slot)
 *   - Client proposes mutations via item_stack_request; server confirms with item_stack_response
 *   - No click-based model — every inventory mutation is a named action (take/place/drop/swap/etc.)
 */

import { EventEmitter } from 'events';
import { ItemInfo, WindowInfo } from '../types/GameAdapter';

type BedrockClient = EventEmitter & {
  write(name: string, data: unknown): void;
};

interface PendingRequest {
  resolve: (value: boolean) => void;
  reject: (reason: Error) => void;
}

/** Raw slot data as sent by bedrock-protocol */
interface RawSlot {
  network_id?: number;
  count?: number;
  metadata?: number;
  name?: string;
  nbt?: Record<string, unknown>;
}

export interface MoveRequest {
  request_id: number;
  actions: Array<{
    type: 'take' | 'place';
    count: number;
    source: { container_id: number; slot: number };
    destination: { container_id: number; slot: number };
  }>;
}

export interface DropRequest {
  request_id: number;
  actions: Array<{
    type: 'drop';
    count: number;
    source: { container_id: number; slot: number };
    randomly: boolean;
  }>;
}

/** Maximum slot count for a player inventory window (hotbar + inv + armor + offhand) */
const PLAYER_INVENTORY_SIZE = 46;

export class BedrockInventoryTracker {
  private slots: (ItemInfo | null)[] = new Array(PLAYER_INVENTORY_SIZE).fill(null);
  private currentHotbarSlot: number = 0;
  private _requestId: number = 1;
  private pendingRequests: Map<number, PendingRequest> = new Map();

  constructor(private client: BedrockClient) {
    this.client.on('inventory_content', (packet: any) => {
      const items: RawSlot[] = packet.items || [];
      for (let i = 0; i < this.slots.length; i++) {
        this.slots[i] = i < items.length ? this.convertItem(items[i], i) : null;
      }
    });

    this.client.on('inventory_slot', (packet: any) => {
      const slot: number = packet.slot;
      if (slot >= 0 && slot < this.slots.length) {
        this.slots[slot] = this.convertItem(packet.item, slot);
      }
    });

    this.client.on('item_stack_response', (packet: any) => {
      const responses: any[] = packet.responses || [];
      for (const response of responses) {
        const pending = this.pendingRequests.get(response.request_id);
        if (!pending) continue;
        this.pendingRequests.delete(response.request_id);
        if (response.status === 'ok' || response.status === 0) {
          pending.resolve(true);
        } else {
          pending.reject(new Error(`Item stack request failed: status=${response.status}`));
        }
      }
    });
  }

  private convertItem(data: RawSlot | null | undefined, slot: number): ItemInfo | null {
    if (!data || !data.network_id) return null;
    return {
      type: data.network_id,
      name: data.name ?? `item:${data.network_id}`,
      count: data.count ?? 1,
      metadata: data.metadata ?? 0,
      nbt: data.nbt,
      slot,
    };
  }

  /** Returns current hotbar-selected item, or null if empty. */
  getHeldItem(): ItemInfo | null {
    return this.slots[this.currentHotbarSlot] ?? null;
  }

  /** Returns the currently selected hotbar slot index. */
  getCurrentHotbarSlot(): number {
    return this.currentHotbarSlot;
  }

  /** Called by BedrockAdapter.sendHotbarSelect to keep tracker in sync. */
  setHotbarSlot(slot: number): void {
    this.currentHotbarSlot = slot;
  }

  /** Returns a snapshot of the player inventory window. */
  getInventory(): WindowInfo {
    return {
      id: 0,
      type: 'inventory',
      slots: [...this.slots],
    };
  }

  /**
   * Returns a monotonically-incrementing request ID.
   * Each call consumes one ID — callers should store the returned value.
   */
  nextRequestId(): number {
    return this._requestId++;
  }

  /**
   * Returns a Promise that resolves/rejects when the server responds to
   * the given request ID via item_stack_response.
   */
  trackRequest(requestId: number): Promise<boolean> {
    return new Promise<boolean>((resolve, reject) => {
      this.pendingRequests.set(requestId, { resolve, reject });
    });
  }

  /**
   * Build an item_stack_request payload for moving items between slots.
   * Produces a Take action (lift from source) followed by a Place action (drop at dest).
   */
  buildMoveRequest(
    requestId: number,
    count: number,
    srcContainer: number,
    srcSlot: number,
    dstContainer: number,
    dstSlot: number,
  ): MoveRequest {
    return {
      request_id: requestId,
      actions: [
        {
          type: 'take',
          count,
          source: { container_id: srcContainer, slot: srcSlot },
          destination: { container_id: dstContainer, slot: dstSlot },
        },
        {
          type: 'place',
          count,
          source: { container_id: srcContainer, slot: srcSlot },
          destination: { container_id: dstContainer, slot: dstSlot },
        },
      ],
    };
  }

  /**
   * Build an item_stack_request payload for dropping items from a slot.
   */
  buildDropRequest(
    requestId: number,
    count: number,
    srcContainer: number,
    srcSlot: number,
    randomly: boolean = false,
  ): DropRequest {
    return {
      request_id: requestId,
      actions: [
        {
          type: 'drop',
          count,
          source: { container_id: srcContainer, slot: srcSlot },
          randomly,
        },
      ],
    };
  }
}
