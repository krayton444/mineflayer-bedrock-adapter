/**
 * Cross-Edition Behavioral Test: Digging
 *
 * Verifies that both JavaAdapter and BedrockAdapter produce the same
 * observable behavior for block-digging intents.
 *
 * Prerequisites: docker compose up -d (both servers running)
 */

import { expect } from 'chai';
import { createAdapter } from '../../../src/adapters/AdapterFactory';
import { GameAdapter, ConnectionOptions } from '../../../src/types/GameAdapter';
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

describe('Cross-Edition: Digging', () => {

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

      it('should accept sendDigStart without error', () => {
        expect(() => adapter.sendDigStart({
          position: new Vec3(0, 63, 0), face: 1,
        })).to.not.throw();
      });

      it('should accept sendDigCancel without error', () => {
        adapter.sendDigStart({ position: new Vec3(0, 63, 0), face: 1 });
        expect(() => adapter.sendDigCancel({
          position: new Vec3(0, 63, 0), face: 1,
        })).to.not.throw();
      });

      it('should accept sendDigFinish without error', () => {
        adapter.sendDigStart({ position: new Vec3(0, 63, 0), face: 1 });
        expect(() => adapter.sendDigFinish({
          position: new Vec3(0, 63, 0), face: 1,
        })).to.not.throw();
      });

      it('should accept the full dig lifecycle (start → finish)', () => {
        const action = { position: new Vec3(5, 62, 5), face: 0 };
        expect(() => {
          adapter.sendDigStart(action);
          adapter.sendDigFinish(action);
        }).to.not.throw();
      });

      it('should accept the dig-cancel lifecycle (start → cancel)', () => {
        const action = { position: new Vec3(5, 62, 5), face: 0 };
        expect(() => {
          adapter.sendDigStart(action);
          adapter.sendDigCancel(action);
        }).to.not.throw();
      });
    });
  }
});
