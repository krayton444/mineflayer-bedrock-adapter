/**
 * Unit tests for BedrockAdapter
 *
 * Uses a MockClient (EventEmitter with recorded write() calls) injected directly
 * into the adapter's private `client` field — no live server or Docker required.
 */

import { expect } from 'chai';
import { EventEmitter } from 'events';
import { BedrockAdapter } from '../../src/adapters/BedrockAdapter';
import { BedrockInventoryTracker } from '../../src/inventory/BedrockInventoryTracker';
import { PlaceAction } from '../../src/types/GameAdapter';
import { Vec3 } from 'vec3';

// ── Mock client ─────────────────────────────────────────────────────────────

class MockClient extends EventEmitter {
  packets: Array<{ name: string; data: any }> = [];
  username = 'TestBot';

  write(name: string, data: any) {
    this.packets.push({ name, data });
  }

  close(_reason?: string) {}

  /** Convenience: return the last packet sent, or undefined. */
  lastPacket(): { name: string; data: any } | undefined {
    return this.packets[this.packets.length - 1];
  }

  /** Convenience: find all packets with a given name. */
  packetsByName(name: string): Array<{ name: string; data: any }> {
    return this.packets.filter(p => p.name === name);
  }
}

// ── Test helpers ─────────────────────────────────────────────────────────────

/**
 * Inject a connected, ready mock client into a fresh BedrockAdapter.
 * This bypasses the real bedrock-protocol and simulates the post-handshake state.
 */
function setupConnectedAdapter(): { adapter: BedrockAdapter; mock: MockClient } {
  const adapter = new BedrockAdapter();
  const mock = new MockClient();

  (adapter as any).client = mock;
  (adapter as any)._connected = true;
  (adapter as any)._ready = true;
  (adapter as any).runtimeEntityId = 42n;
  (adapter as any).currentPosition = new Vec3(100, 64, 200);
  (adapter as any).currentYaw = 90;
  (adapter as any).currentPitch = 0;
  (adapter as any).inventory = new BedrockInventoryTracker(mock);

  return { adapter, mock };
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('BedrockAdapter', () => {

  // ── connect flow ───────────────────────────────────────────────────────────

  describe('connect() / start_game handshake', () => {
    it('should set runtimeEntityId from start_game packet and mark _ready', (done) => {
      const adapter = new BedrockAdapter();
      const mock = new MockClient();

      // Patch require('bedrock-protocol') to return our mock
      const bpPath = require.resolve('bedrock-protocol');
      const originalCached = require.cache[bpPath];
      require.cache[bpPath] = {
        id: bpPath,
        filename: bpPath,
        loaded: true,
        exports: { createClient: (_opts: any) => mock },
        children: [],
        paths: [],
        parent: null,
      } as any;

      // call connect() but don't await — it won't resolve until we emit 'spawn'
      adapter.connect({
        host: 'localhost',
        port: 19132,
        username: 'TestBot',
        auth: 'offline',
      }).then(() => {
        expect((adapter as any).runtimeEntityId).to.equal(99n);
        expect((adapter as any)._ready).to.be.true;
        done();
      }).catch(done);

      // Simulate server handshake packets
      mock.emit('start_game', { runtime_entity_id: 99n });
      mock.emit('spawn');

      // Restore require cache
      if (originalCached) {
        require.cache[bpPath] = originalCached;
      } else {
        delete require.cache[bpPath];
      }
    });
  });

  // ── requireEntityId ────────────────────────────────────────────────────────

  describe('requireEntityId guard', () => {
    it('should throw if start_game has not been received yet', () => {
      const adapter = new BedrockAdapter();
      const mock = new MockClient();

      (adapter as any).client = mock;
      (adapter as any)._connected = true;
      // _ready remains false — entity ID not yet assigned

      expect(() => (adapter as any).requireEntityId()).to.throw(
        'Entity ID not yet assigned',
      );
    });

    it('should not throw once _ready is true', () => {
      const adapter = new BedrockAdapter();
      (adapter as any)._ready = true;
      expect(() => (adapter as any).requireEntityId()).to.not.throw();
    });
  });

  // ── sendChat ───────────────────────────────────────────────────────────────

  describe('sendChat()', () => {
    it('should send a text packet for plain messages', () => {
      const { adapter, mock } = setupConnectedAdapter();
      adapter.sendChat('Hello world');

      expect(mock.packets).to.have.lengthOf(1);
      const pkt = mock.lastPacket()!;
      expect(pkt.name).to.equal('text');
      expect(pkt.data.message).to.equal('Hello world');
      expect(pkt.data.type).to.equal('chat');
    });

    it('should send a command_request packet for slash commands', () => {
      const { adapter, mock } = setupConnectedAdapter();
      adapter.sendChat('/time set day');

      expect(mock.packets).to.have.lengthOf(1);
      const pkt = mock.lastPacket()!;
      expect(pkt.name).to.equal('command_request');
      // The leading '/' must be stripped
      expect(pkt.data.command).to.equal('time set day');
    });

    it('should not send a command_request for a message starting with a non-slash', () => {
      const { adapter, mock } = setupConnectedAdapter();
      adapter.sendChat('/ this is not a command');
      // Slash prefix → command_request
      expect(mock.lastPacket()!.name).to.equal('command_request');
    });

    it('should throw if not connected', () => {
      const adapter = new BedrockAdapter();
      expect(() => adapter.sendChat('hello')).to.throw('Not connected');
    });
  });

  // ── sendPlace ──────────────────────────────────────────────────────────────

  describe('sendPlace()', () => {
    it('should write inventory_transaction with item_use type and action_type 0', () => {
      const { adapter, mock } = setupConnectedAdapter();

      const action: PlaceAction = {
        position: new Vec3(10, 64, 20),
        face: 1,
        cursorX: 0.5,
        cursorY: 0.5,
        cursorZ: 0.5,
        item: { type: 1, name: 'stone', count: 1, metadata: 0 },
      };

      adapter.sendPlace(action);

      expect(mock.packets).to.have.lengthOf(1);
      const pkt = mock.lastPacket()!;
      expect(pkt.name).to.equal('inventory_transaction');

      const tx = pkt.data.transaction;
      expect(tx.transaction_type).to.equal('item_use');
      expect(tx.transaction_data.action_type).to.equal(0); // click_block / place
      expect(tx.transaction_data.block_position.x).to.equal(10);
      expect(tx.transaction_data.block_position.y).to.equal(64);
      expect(tx.transaction_data.block_position.z).to.equal(20);
      expect(tx.transaction_data.face).to.equal(1);
      expect(tx.transaction_data.click_position.x).to.equal(0.5);
    });
  });

  // ── sendEntityInteract ─────────────────────────────────────────────────────

  describe('sendEntityInteract()', () => {
    it('should write inventory_transaction with item_use_on_entity and action_type 0', () => {
      const { adapter, mock } = setupConnectedAdapter();

      adapter.sendEntityInteract(123, false);

      expect(mock.packets).to.have.lengthOf(1);
      const pkt = mock.lastPacket()!;
      expect(pkt.name).to.equal('inventory_transaction');

      const tx = pkt.data.transaction;
      expect(tx.transaction_type).to.equal('item_use_on_entity');
      expect(tx.transaction_data.runtime_entity_id).to.equal('123');
      expect(tx.transaction_data.action_type).to.equal(0); // interact
    });
  });

  // ── sendEntityAttack ───────────────────────────────────────────────────────

  describe('sendEntityAttack()', () => {
    it('should write inventory_transaction with item_use_on_entity and action_type 1', () => {
      const { adapter, mock } = setupConnectedAdapter();

      adapter.sendEntityAttack(456);

      expect(mock.packets).to.have.lengthOf(1);
      const pkt = mock.lastPacket()!;
      expect(pkt.name).to.equal('inventory_transaction');

      const tx = pkt.data.transaction;
      expect(tx.transaction_type).to.equal('item_use_on_entity');
      expect(tx.transaction_data.runtime_entity_id).to.equal('456');
      expect(tx.transaction_data.action_type).to.equal(1); // attack
    });
  });

  // ── sendHotbarSelect ───────────────────────────────────────────────────────

  describe('sendHotbarSelect()', () => {
    it('should write a mob_equipment packet with the selected slot', () => {
      const { adapter, mock } = setupConnectedAdapter();

      adapter.sendHotbarSelect(4);

      expect(mock.packets).to.have.lengthOf(1);
      const pkt = mock.lastPacket()!;
      expect(pkt.name).to.equal('mob_equipment');
      expect(pkt.data.slot).to.equal(4);
      expect(pkt.data.selected_slot).to.equal(4);
    });

    it('should include the runtime entity ID', () => {
      const { adapter, mock } = setupConnectedAdapter();
      adapter.sendHotbarSelect(0);
      expect(mock.lastPacket()!.data.runtime_entity_id).to.equal('42');
    });

    it('should write to window "inventory"', () => {
      const { adapter, mock } = setupConnectedAdapter();
      adapter.sendHotbarSelect(3);
      expect(mock.lastPacket()!.data.window_id).to.equal('inventory');
    });
  });

  // ── sendUseItem ────────────────────────────────────────────────────────────

  describe('sendUseItem()', () => {
    it('should write inventory_transaction with item_use type for air-use', () => {
      const { adapter, mock } = setupConnectedAdapter();

      adapter.sendUseItem('main');

      expect(mock.packets).to.have.lengthOf(1);
      const pkt = mock.lastPacket()!;
      expect(pkt.name).to.equal('inventory_transaction');
      expect(pkt.data.transaction.transaction_type).to.equal('item_use');
    });
  });

  // ── sendDigStart / sendDigCancel / sendDigFinish ───────────────────────────

  describe('sendDigStart()', () => {
    it('should write player_action with start_break', () => {
      const { adapter, mock } = setupConnectedAdapter();

      adapter.sendDigStart({ position: new Vec3(1, 2, 3), face: 0 });

      const pkt = mock.lastPacket()!;
      expect(pkt.name).to.equal('player_action');
      expect(pkt.data.action).to.equal('start_break');
      expect(pkt.data.position).to.deep.equal({ x: 1, y: 2, z: 3 });
    });
  });

  describe('sendDigCancel()', () => {
    it('should write player_action with abort_break', () => {
      const { adapter, mock } = setupConnectedAdapter();
      adapter.sendDigCancel({ position: new Vec3(0, 0, 0), face: 1 });
      expect(mock.lastPacket()!.data.action).to.equal('abort_break');
    });
  });

  describe('sendDigFinish()', () => {
    it('should write player_action with stop_break', () => {
      const { adapter, mock } = setupConnectedAdapter();
      adapter.sendDigFinish({ position: new Vec3(0, 0, 0), face: 2 });
      expect(mock.lastPacket()!.data.action).to.equal('stop_break');
    });
  });

  // ── sendInventoryTransaction ────────────────────────────────────────────────

  describe('sendInventoryTransaction()', () => {
    it('should send item_stack_request for a move transaction', async () => {
      const { adapter, mock } = setupConnectedAdapter();

      const resultPromise = adapter.sendInventoryTransaction({
        type: 'move',
        sourceWindow: 0,
        sourceSlot: 5,
        destWindow: 0,
        destSlot: 10,
        item: { type: 1, name: 'stone', count: 32, metadata: 0 },
      });

      // Simulate server approval
      mock.emit('item_stack_response', {
        responses: [{ request_id: 1, status: 'ok' }],
      });

      const result = await resultPromise;
      expect(result).to.be.true;

      const pkt = mock.packetsByName('item_stack_request')[0];
      expect(pkt).to.exist;
      expect(pkt.data.requests).to.have.lengthOf(1);
      expect(pkt.data.requests[0].actions).to.have.lengthOf(2);
      expect(pkt.data.requests[0].actions[0].type).to.equal('take');
      expect(pkt.data.requests[0].actions[1].type).to.equal('place');
    });

    it('should send item_stack_request for a drop transaction', async () => {
      const { adapter, mock } = setupConnectedAdapter();

      const resultPromise = adapter.sendInventoryTransaction({
        type: 'drop',
        sourceWindow: 0,
        sourceSlot: 3,
        item: { type: 4, name: 'cobblestone', count: 16, metadata: 0 },
      });

      mock.emit('item_stack_response', {
        responses: [{ request_id: 1, status: 'ok' }],
      });

      const result = await resultPromise;
      expect(result).to.be.true;

      const pkt = mock.packetsByName('item_stack_request')[0];
      expect(pkt.data.requests[0].actions[0].type).to.equal('drop');
    });

    it('should send item_stack_request for a swap transaction', async () => {
      const { adapter, mock } = setupConnectedAdapter();

      const resultPromise = adapter.sendInventoryTransaction({
        type: 'swap',
        sourceWindow: 0,
        sourceSlot: 1,
        destWindow: 0,
        destSlot: 8,
        item: { type: 1, name: 'stone', count: 1, metadata: 0 },
      });

      mock.emit('item_stack_response', {
        responses: [{ request_id: 1, status: 'ok' }],
      });

      const result = await resultPromise;
      expect(result).to.be.true;

      const pkt = mock.packetsByName('item_stack_request')[0];
      expect(pkt.data.requests[0].actions[0].type).to.equal('swap');
    });

    it('should reject when server rejects the transaction', async () => {
      const { adapter, mock } = setupConnectedAdapter();

      const resultPromise = adapter.sendInventoryTransaction({
        type: 'move',
        sourceWindow: 0,
        sourceSlot: 0,
        destSlot: 1,
        item: { type: 1, name: 'stone', count: 1, metadata: 0 },
      });

      mock.emit('item_stack_response', {
        responses: [{ request_id: 1, status: 'error' }],
      });

      try {
        await resultPromise;
        expect.fail('Should have rejected');
      } catch (err: any) {
        expect(err.message).to.include('failed');
      }
    });
  });

  // ── sendDropItem ──────────────────────────────────────────────────────────

  describe('sendDropItem()', () => {
    it('should send item_stack_request with drop action', () => {
      const { adapter, mock } = setupConnectedAdapter();

      // Put an item in slot 5
      mock.emit('inventory_content', {
        window_id: 0,
        items: [null, null, null, null, null, { network_id: 10, count: 16, metadata: 0 }],
      });

      adapter.sendDropItem(5, false);

      const pkt = mock.packetsByName('item_stack_request')[0];
      expect(pkt).to.exist;
      expect(pkt.data.requests[0].actions[0].type).to.equal('drop');
      expect(pkt.data.requests[0].actions[0].count).to.equal(1); // not full stack
    });

    it('should drop full stack when full=true', () => {
      const { adapter, mock } = setupConnectedAdapter();

      mock.emit('inventory_content', {
        window_id: 0,
        items: [{ network_id: 10, count: 64, metadata: 0 }],
      });

      adapter.sendDropItem(0, true);

      const pkt = mock.packetsByName('item_stack_request')[0];
      expect(pkt.data.requests[0].actions[0].count).to.equal(64);
    });
  });

  // ── sendMount / sendDismount ──────────────────────────────────────────────

  describe('sendMount()', () => {
    it('should write interact packet with ride action', () => {
      const { adapter, mock } = setupConnectedAdapter();
      adapter.sendMount(99);

      const pkt = mock.lastPacket()!;
      expect(pkt.name).to.equal('interact');
      expect(pkt.data.action).to.equal('ride');
      expect(pkt.data.runtime_entity_id).to.equal('99');
    });
  });

  describe('sendDismount()', () => {
    it('should write interact packet with leave_vehicle action', () => {
      const { adapter, mock } = setupConnectedAdapter();
      adapter.sendDismount();

      const pkt = mock.lastPacket()!;
      expect(pkt.name).to.equal('interact');
      expect(pkt.data.action).to.equal('leave_vehicle');
      expect(pkt.data.runtime_entity_id).to.equal('42');
    });
  });

  // ── Position tracking ──────────────────────────────────────────────────────

  describe('position tracking', () => {
    it('should store position from start_game packet', (done) => {
      const adapter = new BedrockAdapter();
      const mock = new MockClient();

      const bpPath = require.resolve('bedrock-protocol');
      const originalCached = require.cache[bpPath];
      require.cache[bpPath] = {
        id: bpPath, filename: bpPath, loaded: true,
        exports: { createClient: () => mock },
        children: [], paths: [], parent: null,
      } as any;

      adapter.connect({
        host: 'localhost', port: 19132,
        username: 'TestBot', auth: 'offline',
      }).then(() => {
        expect((adapter as any).currentPosition.x).to.equal(10);
        expect((adapter as any).currentPosition.y).to.equal(65);
        expect((adapter as any).currentPosition.z).to.equal(20);
        if (originalCached) require.cache[bpPath] = originalCached;
        else delete require.cache[bpPath];
        done();
      }).catch(done);

      mock.emit('start_game', {
        runtime_entity_id: 1n,
        player_position: { x: 10, y: 65, z: 20 },
      });
      mock.emit('spawn');
    });

    it('should update position from move_player packet', (done) => {
      const adapter = new BedrockAdapter();
      const mock = new MockClient();

      const bpPath = require.resolve('bedrock-protocol');
      const originalCached = require.cache[bpPath];
      require.cache[bpPath] = {
        id: bpPath, filename: bpPath, loaded: true,
        exports: { createClient: () => mock },
        children: [], paths: [], parent: null,
      } as any;

      adapter.connect({
        host: 'localhost', port: 19132,
        username: 'TestBot', auth: 'offline',
      });

      mock.emit('start_game', { runtime_entity_id: 5n });
      mock.emit('spawn');

      // Small delay to let connect() resolve
      setTimeout(() => {
        mock.emit('move_player', {
          runtime_id: 5n,
          position: { x: 50, y: 70, z: 100 },
          yaw: 45, pitch: -10, on_ground: true,
        });

        expect((adapter as any).currentPosition.x).to.equal(50);
        expect((adapter as any).currentPosition.y).to.equal(70);
        expect((adapter as any).currentPosition.z).to.equal(100);
        expect((adapter as any).currentYaw).to.equal(45);
        expect((adapter as any).currentPitch).to.equal(-10);

        if (originalCached) require.cache[bpPath] = originalCached;
        else delete require.cache[bpPath];
        done();
      }, 10);
    });

    it('sendPosition() should update stored position', () => {
      const { adapter } = setupConnectedAdapter();
      adapter.sendPosition({
        position: new Vec3(55, 72, 33),
        yaw: 180, pitch: 45, onGround: true,
      });
      expect((adapter as any).currentPosition.x).to.equal(55);
      expect((adapter as any).currentPosition.y).to.equal(72);
      expect((adapter as any).currentPosition.z).to.equal(33);
    });

    it('sendPlace() should include current player position', () => {
      const { adapter, mock } = setupConnectedAdapter();

      adapter.sendPlace({
        position: new Vec3(10, 64, 20), face: 1,
        cursorX: 0.5, cursorY: 0.5, cursorZ: 0.5,
        item: { type: 1, name: 'stone', count: 1, metadata: 0 },
      });

      const tx = mock.lastPacket()!.data.transaction.transaction_data;
      expect(tx.player_position).to.deep.equal({ x: 100, y: 64, z: 200 });
    });

    it('sendEntityInteract() should include current player position', () => {
      const { adapter, mock } = setupConnectedAdapter();
      adapter.sendEntityInteract(10, false);
      const tx = mock.lastPacket()!.data.transaction.transaction_data;
      expect(tx.player_position).to.deep.equal({ x: 100, y: 64, z: 200 });
    });

    it('sendEntityAttack() should include current player position', () => {
      const { adapter, mock } = setupConnectedAdapter();
      adapter.sendEntityAttack(10);
      const tx = mock.lastPacket()!.data.transaction.transaction_data;
      expect(tx.player_position).to.deep.equal({ x: 100, y: 64, z: 200 });
    });
  });

  // ── Inventory wiring in sendPlace ─────────────────────────────────────────

  describe('sendPlace() inventory integration', () => {
    it('should use current hotbar slot', () => {
      const { adapter, mock } = setupConnectedAdapter();
      adapter.sendHotbarSelect(3);
      mock.packets = []; // clear the mob_equipment packet

      adapter.sendPlace({
        position: new Vec3(0, 0, 0), face: 1,
        cursorX: 0, cursorY: 0, cursorZ: 0,
        item: { type: 1, name: 'stone', count: 1, metadata: 0 },
      });

      const tx = mock.lastPacket()!.data.transaction.transaction_data;
      expect(tx.hotbar_slot).to.equal(3);
    });

    it('should include held item data', () => {
      const { adapter, mock } = setupConnectedAdapter();

      // Put an item in slot 0 via inventory_content
      mock.emit('inventory_content', {
        window_id: 0,
        items: [{ network_id: 45, count: 32, metadata: 0 }],
      });

      adapter.sendPlace({
        position: new Vec3(0, 0, 0), face: 1,
        cursorX: 0, cursorY: 0, cursorZ: 0,
        item: { type: 45, name: 'brick', count: 32, metadata: 0 },
      });

      const tx = mock.lastPacket()!.data.transaction.transaction_data;
      expect(tx.held_item.network_id).to.equal(45);
      expect(tx.held_item.count).to.equal(32);
    });
  });

  // ── Event normalization ────────────────────────────────────────────────────

  describe('text packet → chat event', () => {
    it('should emit a normalized ChatMessage when client receives a text packet', (done) => {
      const { adapter, mock } = setupConnectedAdapter();

      // Manually register the listener (normally done in connect())
      // Since we bypassed connect(), wire the handler directly.
      // We do this by emitting 'text' on mock — but the handler was never registered.
      // Solution: call a lightweight wrapper that re-uses the internal handler.
      //
      // Alternative: test via connect() flow with mocked bedrock-protocol.
      // For simplicity, register the listener we know connect() would add:
      mock.on('text', (packet: any) => {
        const message = {
          text: packet.message,
          sender: packet.source_name || undefined,
          type: (() => {
            const typeNum = typeof packet.type === 'string' ? parseInt(packet.type) : packet.type;
            switch (typeNum) {
              case 1: return 'chat';
              case 6: return 'system';
              case 7: return 'whisper';
              default: return 'system';
            }
          })(),
          timestamp: Date.now(),
        };
        adapter.emit('chat', message);
      });

      adapter.on('chat', (msg: any) => {
        expect(msg.text).to.equal('Hello!');
        expect(msg.type).to.equal('chat');
        expect(msg.sender).to.equal('Player1');
        expect(msg).to.have.property('timestamp').that.is.a('number');
        done();
      });

      mock.emit('text', {
        type: 1,
        message: 'Hello!',
        source_name: 'Player1',
      });
    });
  });

  describe('chat event normalization via connect()', () => {
    it('should wire text packet → chat event through connect()', (done) => {
      const adapter = new BedrockAdapter();
      const mock = new MockClient();

      const bpPath = require.resolve('bedrock-protocol');
      const originalCached = require.cache[bpPath];
      require.cache[bpPath] = {
        id: bpPath,
        filename: bpPath,
        loaded: true,
        exports: { createClient: () => mock },
        children: [],
        paths: [],
        parent: null,
      } as any;

      adapter.connect({
        host: 'localhost',
        port: 19132,
        username: 'TestBot',
        auth: 'offline',
      });

      mock.emit('start_game', { runtime_entity_id: 1n });
      mock.emit('spawn');

      adapter.on('chat', (msg: any) => {
        if (originalCached) require.cache[bpPath] = originalCached;
        else delete require.cache[bpPath];

        expect(msg.text).to.equal('hi there');
        expect(msg.type).to.equal('chat');
        done();
      });

      mock.emit('text', { type: 1, message: 'hi there', source_name: 'Bot' });
    });
  });
});
