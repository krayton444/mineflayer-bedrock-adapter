/**
 * Unit tests for BedrockEntityTracker
 */

import { expect } from 'chai';
import { EventEmitter } from 'events';
import { BedrockEntityTracker } from '../../src/entities/BedrockEntityTracker';
import { EntityInfo } from '../../src/types/GameAdapter';

class MockClient extends EventEmitter {
  packets: Array<{ name: string; data: unknown }> = [];
  write(name: string, data: unknown) {
    this.packets.push({ name, data });
  }
}

describe('BedrockEntityTracker', () => {
  let client: MockClient;
  let emitter: EventEmitter;
  let tracker: BedrockEntityTracker;

  beforeEach(() => {
    client = new MockClient();
    emitter = new EventEmitter();
    tracker = new BedrockEntityTracker(client, emitter);
  });

  // ── add_entity ──────────────────────────────────────────────────────────

  describe('add_entity packet', () => {
    it('should track a new entity', () => {
      client.emit('add_entity', {
        runtime_id: 100n,
        entity_type: 'minecraft:skeleton',
        position: { x: 10, y: 64, z: 20 },
        velocity: { x: 0, y: 0, z: 0 },
        yaw: 90,
        pitch: 0,
        metadata: {},
      });

      const entity = tracker.getEntity(100);
      expect(entity).to.not.be.null;
      expect(entity!.id).to.equal(100);
      expect(entity!.type).to.equal('minecraft:skeleton');
      expect(entity!.position.x).to.equal(10);
      expect(entity!.position.y).to.equal(64);
      expect(entity!.position.z).to.equal(20);
      expect(entity!.yaw).to.equal(90);
    });

    it('should emit entitySpawned event', (done) => {
      emitter.once('entitySpawned', (entity: EntityInfo) => {
        expect(entity.type).to.equal('minecraft:creeper');
        expect(entity.id).to.equal(200);
        done();
      });

      client.emit('add_entity', {
        runtime_id: 200n,
        entity_type: 'minecraft:creeper',
        position: { x: 0, y: 0, z: 0 },
        velocity: { x: 0, y: 0, z: 0 },
        yaw: 0, pitch: 0,
        metadata: {},
      });
    });
  });

  // ── add_player ──────────────────────────────────────────────────────────

  describe('add_player packet', () => {
    it('should track a player entity with username in metadata', () => {
      client.emit('add_player', {
        runtime_id: 50n,
        username: 'Steve',
        uuid: 'abc-123',
        position: { x: 5, y: 65, z: 10 },
        velocity: { x: 0, y: 0, z: 0 },
        yaw: 45, pitch: -10,
        metadata: {},
      });

      const entity = tracker.getEntity(50);
      expect(entity).to.not.be.null;
      expect(entity!.type).to.equal('player');
      expect(entity!.metadata.username).to.equal('Steve');
      expect(entity!.metadata.uuid).to.equal('abc-123');
    });
  });

  // ── remove_entity ─────────────────────────────────────────────────────

  describe('remove_entity packet', () => {
    it('should remove a tracked entity', () => {
      client.emit('add_entity', {
        runtime_id: 300n,
        entity_type: 'minecraft:cow',
        position: { x: 0, y: 0, z: 0 },
        velocity: { x: 0, y: 0, z: 0 },
        yaw: 0, pitch: 0,
        metadata: {},
      });

      expect(tracker.getEntity(300)).to.not.be.null;

      client.emit('remove_entity', { entity_id_self: 300n });

      expect(tracker.getEntity(300)).to.be.null;
    });

    it('should emit entityDespawned event', (done) => {
      client.emit('add_entity', {
        runtime_id: 301n,
        entity_type: 'minecraft:pig',
        position: { x: 0, y: 0, z: 0 },
        velocity: { x: 0, y: 0, z: 0 },
        yaw: 0, pitch: 0,
        metadata: {},
      });

      emitter.once('entityDespawned', (entity: EntityInfo) => {
        expect(entity.type).to.equal('minecraft:pig');
        done();
      });

      client.emit('remove_entity', { entity_id_self: 301n });
    });

    it('should not crash on removing unknown entity', () => {
      expect(() => {
        client.emit('remove_entity', { entity_id_self: 999n });
      }).to.not.throw();
    });
  });

  // ── move_entity ───────────────────────────────────────────────────────

  describe('move_entity packet', () => {
    it('should update entity position', () => {
      client.emit('add_entity', {
        runtime_id: 400n,
        entity_type: 'minecraft:zombie',
        position: { x: 0, y: 64, z: 0 },
        velocity: { x: 0, y: 0, z: 0 },
        yaw: 0, pitch: 0,
        metadata: {},
      });

      client.emit('move_entity', {
        runtime_entity_id: 400n,
        position: { x: 10, y: 65, z: 20 },
        rotation: { x: 15, y: 90, z: 90 },
      });

      const entity = tracker.getEntity(400);
      expect(entity!.position.x).to.equal(10);
      expect(entity!.position.y).to.equal(65);
      expect(entity!.position.z).to.equal(20);
      expect(entity!.pitch).to.equal(15);
      expect(entity!.yaw).to.equal(90);
    });

    it('should emit entityMoved event', (done) => {
      client.emit('add_entity', {
        runtime_id: 401n,
        entity_type: 'minecraft:spider',
        position: { x: 0, y: 0, z: 0 },
        velocity: { x: 0, y: 0, z: 0 },
        yaw: 0, pitch: 0,
        metadata: {},
      });

      emitter.once('entityMoved', (entity: EntityInfo) => {
        expect(entity.position.x).to.equal(5);
        done();
      });

      client.emit('move_entity', {
        runtime_entity_id: 401n,
        position: { x: 5, y: 64, z: 0 },
        rotation: { x: 0, y: 0, z: 0 },
      });
    });
  });

  // ── getEntity / getAllEntities / getEntitiesByType ─────────────────────

  describe('lookups', () => {
    beforeEach(() => {
      client.emit('add_entity', {
        runtime_id: 1n, entity_type: 'minecraft:cow',
        position: { x: 0, y: 0, z: 0 }, velocity: { x: 0, y: 0, z: 0 },
        yaw: 0, pitch: 0, metadata: {},
      });
      client.emit('add_entity', {
        runtime_id: 2n, entity_type: 'minecraft:cow',
        position: { x: 0, y: 0, z: 0 }, velocity: { x: 0, y: 0, z: 0 },
        yaw: 0, pitch: 0, metadata: {},
      });
      client.emit('add_entity', {
        runtime_id: 3n, entity_type: 'minecraft:pig',
        position: { x: 0, y: 0, z: 0 }, velocity: { x: 0, y: 0, z: 0 },
        yaw: 0, pitch: 0, metadata: {},
      });
    });

    it('getEntity should return null for unknown IDs', () => {
      expect(tracker.getEntity(999)).to.be.null;
    });

    it('getAllEntities should return all tracked entities', () => {
      expect(tracker.getAllEntities()).to.have.lengthOf(3);
    });

    it('getEntitiesByType should filter by type', () => {
      const cows = tracker.getEntitiesByType('minecraft:cow');
      expect(cows).to.have.lengthOf(2);
      const pigs = tracker.getEntitiesByType('minecraft:pig');
      expect(pigs).to.have.lengthOf(1);
    });

    it('clear should remove all entities', () => {
      tracker.clear();
      expect(tracker.getAllEntities()).to.have.lengthOf(0);
    });
  });
});
