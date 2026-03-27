/**
 * Unit tests for BedrockInventoryTracker
 *
 * Uses a mock EventEmitter as the client — no live server required.
 */

import { expect } from 'chai';
import { EventEmitter } from 'events';
import { BedrockInventoryTracker } from '../../src/inventory/BedrockInventoryTracker';

class MockClient extends EventEmitter {
  packets: Array<{ name: string; data: unknown }> = [];
  write(name: string, data: unknown) {
    this.packets.push({ name, data });
  }
}

describe('BedrockInventoryTracker', () => {
  let client: MockClient;
  let tracker: BedrockInventoryTracker;

  beforeEach(() => {
    client = new MockClient();
    tracker = new BedrockInventoryTracker(client);
  });

  // ── inventory_content ────────────────────────────────────────────────────

  describe('inventory_content packet', () => {
    it('should update all slots from the items array', () => {
      client.emit('inventory_content', {
        window_id: 0,
        items: [
          { network_id: 1, count: 64, metadata: 0 },   // stone × 64  → slot 0
          { network_id: 0 },                             // empty        → slot 1
          { network_id: 5, count: 10, metadata: 0 },   // oak_planks  → slot 2
        ],
      });

      const inv = tracker.getInventory();

      // Slot 0 — stone
      expect(inv.slots[0]).to.not.be.null;
      expect(inv.slots[0]!.type).to.equal(1);
      expect(inv.slots[0]!.count).to.equal(64);
      expect(inv.slots[0]!.slot).to.equal(0);

      // Slot 1 — empty (network_id 0 ⇒ null)
      expect(inv.slots[1]).to.be.null;

      // Slot 2 — oak_planks
      expect(inv.slots[2]).to.not.be.null;
      expect(inv.slots[2]!.type).to.equal(5);
      expect(inv.slots[2]!.count).to.equal(10);
      expect(inv.slots[2]!.slot).to.equal(2);

      // Slots beyond the items array should be null
      expect(inv.slots[3]).to.be.null;
    });

    it('should overwrite previous slot state on a new inventory_content', () => {
      client.emit('inventory_content', {
        window_id: 0,
        items: [{ network_id: 7, count: 1, metadata: 0 }],
      });

      // Second packet clears slot 0 (empty items array → all null)
      client.emit('inventory_content', { window_id: 0, items: [] });

      expect(tracker.getInventory().slots[0]).to.be.null;
    });
  });

  // ── inventory_slot ───────────────────────────────────────────────────────

  describe('inventory_slot packet', () => {
    it('should update a single slot without touching others', () => {
      client.emit('inventory_slot', {
        window_id: 0,
        slot: 5,
        item: { network_id: 3, count: 2, metadata: 0 },
      });

      const inv = tracker.getInventory();
      expect(inv.slots[0]).to.be.null;
      expect(inv.slots[4]).to.be.null;
      expect(inv.slots[5]).to.not.be.null;
      expect(inv.slots[5]!.type).to.equal(3);
      expect(inv.slots[5]!.count).to.equal(2);
      expect(inv.slots[5]!.slot).to.equal(5);
      expect(inv.slots[6]).to.be.null;
    });

    it('should clear a slot when item has network_id 0', () => {
      // First put something there
      client.emit('inventory_slot', {
        window_id: 0,
        slot: 3,
        item: { network_id: 9, count: 1, metadata: 0 },
      });
      expect(tracker.getInventory().slots[3]).to.not.be.null;

      // Now clear it
      client.emit('inventory_slot', { window_id: 0, slot: 3, item: { network_id: 0 } });
      expect(tracker.getInventory().slots[3]).to.be.null;
    });
  });

  // ── getHeldItem ──────────────────────────────────────────────────────────

  describe('getHeldItem()', () => {
    it('should return the item in the currently selected hotbar slot', () => {
      client.emit('inventory_slot', {
        window_id: 0,
        slot: 2,
        item: { network_id: 12, count: 32, metadata: 0 },
      });

      tracker.setHotbarSlot(2);

      const held = tracker.getHeldItem();
      expect(held).to.not.be.null;
      expect(held!.type).to.equal(12);
      expect(held!.count).to.equal(32);
    });

    it('should return null when the selected hotbar slot is empty', () => {
      tracker.setHotbarSlot(0);
      expect(tracker.getHeldItem()).to.be.null;
    });

    it('should update after setHotbarSlot changes the selected slot', () => {
      client.emit('inventory_content', {
        window_id: 0,
        items: [
          { network_id: 1, count: 1, metadata: 0 },  // slot 0
          { network_id: 2, count: 1, metadata: 0 },  // slot 1
        ],
      });

      tracker.setHotbarSlot(0);
      expect(tracker.getHeldItem()!.type).to.equal(1);

      tracker.setHotbarSlot(1);
      expect(tracker.getHeldItem()!.type).to.equal(2);
    });
  });

  // ── getInventory ─────────────────────────────────────────────────────────

  describe('getInventory()', () => {
    it('should return a WindowInfo with id 0 and type "inventory"', () => {
      const inv = tracker.getInventory();
      expect(inv).to.have.property('id', 0);
      expect(inv).to.have.property('type', 'inventory');
      expect(inv).to.have.property('slots').that.is.an('array');
    });

    it('should return a snapshot (mutations to the returned array do not affect tracker)', () => {
      const inv = tracker.getInventory();
      inv.slots[0] = { type: 999, name: 'fake', count: 1, metadata: 0 };

      // Tracker internal state should be unaffected
      expect(tracker.getInventory().slots[0]).to.be.null;
    });
  });

  // ── nextRequestId ────────────────────────────────────────────────────────

  describe('nextRequestId()', () => {
    it('should auto-increment on each call', () => {
      const id1 = tracker.nextRequestId();
      const id2 = tracker.nextRequestId();
      const id3 = tracker.nextRequestId();

      expect(id2).to.equal(id1 + 1);
      expect(id3).to.equal(id2 + 1);
    });

    it('should start from a positive integer', () => {
      expect(tracker.nextRequestId()).to.be.greaterThan(0);
    });
  });

  // ── trackRequest ─────────────────────────────────────────────────────────

  describe('trackRequest()', () => {
    it('should resolve with true on a successful item_stack_response', async () => {
      const id = tracker.nextRequestId();
      const promise = tracker.trackRequest(id);

      client.emit('item_stack_response', {
        responses: [{ request_id: id, status: 'ok' }],
      });

      const result = await promise;
      expect(result).to.be.true;
    });

    it('should also resolve when status is numeric 0 (ok)', async () => {
      const id = tracker.nextRequestId();
      const promise = tracker.trackRequest(id);

      client.emit('item_stack_response', {
        responses: [{ request_id: id, status: 0 }],
      });

      const result = await promise;
      expect(result).to.be.true;
    });

    it('should reject on a failed item_stack_response', async () => {
      const id = tracker.nextRequestId();
      const promise = tracker.trackRequest(id);

      client.emit('item_stack_response', {
        responses: [{ request_id: id, status: 'error' }],
      });

      try {
        await promise;
        expect.fail('Promise should have rejected');
      } catch (err: any) {
        expect(err).to.be.instanceOf(Error);
        expect(err.message).to.include('failed');
      }
    });

    it('should not resolve requests with non-matching IDs', async () => {
      const id = tracker.nextRequestId();
      const promise = tracker.trackRequest(id);

      let settled = false;
      promise.then(() => { settled = true; }).catch(() => { settled = true; });

      // Emit response for a different request ID
      client.emit('item_stack_response', {
        responses: [{ request_id: id + 999, status: 'ok' }],
      });

      // Give microtasks a chance to run
      await new Promise(resolve => setImmediate(resolve));
      expect(settled).to.be.false;
    });
  });

  // ── buildMoveRequest ──────────────────────────────────────────────────────

  describe('buildMoveRequest()', () => {
    it('should produce a request with exactly a Take and a Place action', () => {
      const req = tracker.buildMoveRequest(42, 16, 12, 3, 12, 7);

      expect(req.request_id).to.equal(42);
      expect(req.actions).to.have.lengthOf(2);
      expect(req.actions[0].type).to.equal('take');
      expect(req.actions[1].type).to.equal('place');
    });

    it('should embed correct source and destination in the actions', () => {
      const req = tracker.buildMoveRequest(1, 8, 12, 3, 12, 7);

      const take = req.actions[0];
      expect(take.count).to.equal(8);
      expect(take.source.container_id).to.equal(12);
      expect(take.source.slot).to.equal(3);

      const place = req.actions[1];
      expect(place.destination.container_id).to.equal(12);
      expect(place.destination.slot).to.equal(7);
    });
  });

  // ── buildDropRequest ──────────────────────────────────────────────────────

  describe('buildDropRequest()', () => {
    it('should produce a request with exactly a Drop action', () => {
      const req = tracker.buildDropRequest(7, 4, 12, 2);

      expect(req.request_id).to.equal(7);
      expect(req.actions).to.have.lengthOf(1);
      expect(req.actions[0].type).to.equal('drop');
    });

    it('should embed correct count and source slot', () => {
      const req = tracker.buildDropRequest(1, 10, 12, 5);

      const drop = req.actions[0];
      expect(drop.count).to.equal(10);
      expect(drop.source.container_id).to.equal(12);
      expect(drop.source.slot).to.equal(5);
    });

    it('should default randomly to false', () => {
      const req = tracker.buildDropRequest(1, 1, 12, 0);
      expect(req.actions[0].randomly).to.be.false;
    });

    it('should respect the randomly flag when set to true', () => {
      const req = tracker.buildDropRequest(1, 1, 12, 0, true);
      expect(req.actions[0].randomly).to.be.true;
    });
  });
});
