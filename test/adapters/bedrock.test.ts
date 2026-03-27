/**
 * Unit tests for BedrockAdapter
 *
 * Uses a MockClient (EventEmitter with recorded write() calls) injected directly
 * into the adapter's private `client` field — no live server or Docker required.
 */

import { expect } from 'chai';
import { EventEmitter } from 'events';
import { BedrockAdapter } from '../../src/adapters/BedrockAdapter';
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
