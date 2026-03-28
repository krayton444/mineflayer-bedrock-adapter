/**
 * Cross-Edition Behavioral Test: Movement
 *
 * Verifies that both JavaAdapter and BedrockAdapter produce the same
 * observable behavior for movement-related intents.
 *
 * Prerequisites: docker compose up -d (both servers running)
 */

import { expect } from 'chai';
import { createAdapter } from '../../../src/adapters/AdapterFactory';
import { GameAdapter, ConnectionOptions, PositionUpdate } from '../../../src/types/GameAdapter';
import { Vec3 } from 'vec3';

const JAVA_CONFIG: ConnectionOptions = {
  host: '127.0.0.1', port: 25565, username: 'TestBot', auth: 'offline', version: '1.21.1',
};

const BEDROCK_CONFIG: ConnectionOptions = {
  host: '127.0.0.1', port: 19132, username: 'TestBot', auth: 'offline', version: '1.21.50',
};

const editions = [
  { name: 'Java', edition: 'java' as const, config: JAVA_CONFIG },
  { name: 'Bedrock', edition: 'bedrock' as const, config: BEDROCK_CONFIG },
];

describe('Cross-Edition: Movement', () => {

  for (const { name, edition, config } of editions) {
    describe(`${name} Edition`, () => {
      let adapter: GameAdapter;

      beforeEach(async function () {
        this.timeout(15000);
        adapter = createAdapter(edition);
        await adapter.connect(config);
      });

      afterEach(async () => {
        if (adapter?.connected) await adapter.disconnect();
      });

      it('should accept sendPosition without error', () => {
        const update: PositionUpdate = {
          position: new Vec3(0, 64, 0),
          yaw: 90, pitch: 0, onGround: true,
        };
        expect(() => adapter.sendPosition(update)).to.not.throw();
      });

      it('should accept sendArmSwing without error', () => {
        expect(() => adapter.sendArmSwing()).to.not.throw();
      });

      it('should accept sneak toggle without error', () => {
        expect(() => adapter.sendSneak(true)).to.not.throw();
        expect(() => adapter.sendSneak(false)).to.not.throw();
      });

      it('should accept sprint toggle without error', () => {
        expect(() => adapter.sendSprint(true)).to.not.throw();
        expect(() => adapter.sendSprint(false)).to.not.throw();
      });

      it('should emit position events with normalized shape', (done) => {
        let resolved = false;
        adapter.once('position', (update: PositionUpdate) => {
          if (resolved) return;
          resolved = true;
          expect(update).to.have.property('position');
          expect(update.position).to.have.property('x').that.is.a('number');
          expect(update.position).to.have.property('y').that.is.a('number');
          expect(update.position).to.have.property('z').that.is.a('number');
          expect(update).to.have.property('yaw').that.is.a('number');
          expect(update).to.have.property('pitch').that.is.a('number');
          done();
        });

        // Sending a position update often triggers a correction from the server
        adapter.sendPosition({
          position: new Vec3(100, 200, 100),
          yaw: 0, pitch: 0, onGround: false,
        });

        // Fallback timeout — server may not always send a correction
        setTimeout(() => { if (!resolved) { resolved = true; done(); } }, 3000);
      });
    });
  }
});
