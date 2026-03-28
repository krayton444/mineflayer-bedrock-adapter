/**
 * BedrockEntityTracker
 *
 * Listens to Bedrock entity packets and maintains a local entity registry.
 * Provides lookups by runtime ID for use by BedrockAdapter methods.
 *
 * Bedrock entity model:
 *   - add_entity: non-player entities (mobs, items, projectiles)
 *   - add_player: player entities
 *   - remove_entity: despawn by unique_id
 *   - move_entity / move_entity_delta: position updates
 *   - set_entity_data: metadata updates
 */

import { EventEmitter } from 'events';
import { Vec3 } from 'vec3';
import { EntityInfo } from '../types/GameAdapter';

type BedrockClient = EventEmitter & {
  write(name: string, data: unknown): void;
};

export class BedrockEntityTracker {
  private entities: Map<number, EntityInfo> = new Map();
  private emitter: EventEmitter;

  constructor(private client: BedrockClient, emitter: EventEmitter) {
    this.emitter = emitter;

    this.client.on('add_entity', (packet: any) => {
      const runtimeId = Number(BigInt(packet.runtime_id));
      const entity: EntityInfo = {
        id: runtimeId,
        type: packet.entity_type || 'unknown',
        position: new Vec3(
          packet.position?.x ?? 0,
          packet.position?.y ?? 0,
          packet.position?.z ?? 0,
        ),
        velocity: new Vec3(
          packet.velocity?.x ?? 0,
          packet.velocity?.y ?? 0,
          packet.velocity?.z ?? 0,
        ),
        yaw: packet.yaw ?? 0,
        pitch: packet.pitch ?? 0,
        metadata: packet.metadata ?? {},
      };
      this.entities.set(runtimeId, entity);
      this.emitter.emit('entitySpawned', entity);
    });

    this.client.on('add_player', (packet: any) => {
      const runtimeId = Number(BigInt(packet.runtime_id));
      const entity: EntityInfo = {
        id: runtimeId,
        type: 'player',
        position: new Vec3(
          packet.position?.x ?? 0,
          packet.position?.y ?? 0,
          packet.position?.z ?? 0,
        ),
        velocity: new Vec3(
          packet.velocity?.x ?? 0,
          packet.velocity?.y ?? 0,
          packet.velocity?.z ?? 0,
        ),
        yaw: packet.yaw ?? 0,
        pitch: packet.pitch ?? 0,
        metadata: {
          username: packet.username,
          uuid: packet.uuid,
          ...(packet.metadata ?? {}),
        },
      };
      this.entities.set(runtimeId, entity);
      this.emitter.emit('entitySpawned', entity);
    });

    this.client.on('remove_entity', (packet: any) => {
      // remove_entity uses entity_id_self which is the unique_id (zigzag64)
      // We need to find by unique_id, but we store by runtime_id.
      // In practice, many servers use the same value for both.
      const uniqueId = Number(BigInt(packet.entity_id_self));
      // Try direct lookup first (works when unique_id == runtime_id)
      let entity = this.entities.get(uniqueId);
      if (!entity) {
        // Fallback: scan all entities
        for (const [rid, e] of this.entities) {
          if (rid === uniqueId || (e.metadata as any)?.unique_id === uniqueId) {
            entity = e;
            break;
          }
        }
      }
      if (entity) {
        this.entities.delete(entity.id);
        this.emitter.emit('entityDespawned', entity);
      }
    });

    this.client.on('move_entity', (packet: any) => {
      const runtimeId = Number(BigInt(packet.runtime_entity_id));
      const entity = this.entities.get(runtimeId);
      if (entity) {
        entity.position = new Vec3(
          packet.position?.x ?? entity.position.x,
          packet.position?.y ?? entity.position.y,
          packet.position?.z ?? entity.position.z,
        );
        // rotation is packed as { x: pitch, y: yaw, z: headYaw }
        if (packet.rotation) {
          entity.pitch = packet.rotation.x ?? entity.pitch;
          entity.yaw = packet.rotation.y ?? entity.yaw;
        }
        this.emitter.emit('entityMoved', entity);
      }
    });

    this.client.on('move_entity_delta', (packet: any) => {
      const runtimeId = Number(BigInt(packet.runtime_entity_id));
      const entity = this.entities.get(runtimeId);
      if (entity) {
        if (packet.x !== undefined) entity.position = new Vec3(packet.x, packet.y ?? entity.position.y, packet.z ?? entity.position.z);
        else if (packet.position) entity.position = new Vec3(packet.position.x, packet.position.y, packet.position.z);
        if (packet.rot_x !== undefined) entity.pitch = packet.rot_x;
        if (packet.rot_y !== undefined) entity.yaw = packet.rot_y;
        this.emitter.emit('entityMoved', entity);
      }
    });

    this.client.on('set_entity_data', (packet: any) => {
      const runtimeId = Number(BigInt(packet.runtime_entity_id));
      const entity = this.entities.get(runtimeId);
      if (entity && packet.metadata) {
        entity.metadata = { ...entity.metadata, ...packet.metadata };
      }
    });
  }

  getEntity(entityId: number): EntityInfo | null {
    return this.entities.get(entityId) ?? null;
  }

  getAllEntities(): EntityInfo[] {
    return Array.from(this.entities.values());
  }

  getEntitiesByType(type: string): EntityInfo[] {
    return this.getAllEntities().filter(e => e.type === type);
  }

  clear(): void {
    this.entities.clear();
  }
}
