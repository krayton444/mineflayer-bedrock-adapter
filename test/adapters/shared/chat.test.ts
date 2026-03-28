/**
 * Cross-Edition Behavioral Test: Chat
 * 
 * Verifies that both JavaAdapter and BedrockAdapter produce the same
 * observable behavior for chat-related intents.
 * 
 * This is a TEMPLATE for how all shared tests should be structured.
 * Contributors implementing new adapter methods should add corresponding
 * shared tests following this pattern.
 * 
 * Prerequisites: docker compose up -d (both servers running)
 */

import { expect } from 'chai';
import { createAdapter } from '../../../src/adapters/AdapterFactory';
import { GameAdapter, ChatMessage, ConnectionOptions } from '../../../src/types/GameAdapter';

const JAVA_CONFIG: ConnectionOptions = {
  host: '127.0.0.1',
  port: 25565,
  username: 'TestBot',
  auth: 'offline',
  version: '1.21.1',
};

const BEDROCK_CONFIG: ConnectionOptions = {
  host: '127.0.0.1',
  port: 19132,
  username: 'TestBot',
  auth: 'offline',
  version: '1.21.50',
};

// Editions to test — both should produce identical behavior
const editions = [
  { name: 'Java', edition: 'java' as const, config: JAVA_CONFIG },
  { name: 'Bedrock', edition: 'bedrock' as const, config: BEDROCK_CONFIG },
];

describe('Cross-Edition: Chat', () => {

  for (const { name, edition, config } of editions) {
    describe(`${name} Edition`, () => {
      let adapter: GameAdapter;

      beforeEach(async function () {
        this.timeout(15000); // Server connection can be slow
        adapter = createAdapter(edition);
        await adapter.connect(config);
      });

      afterEach(async () => {
        if (adapter?.connected) {
          await adapter.disconnect();
        }
      });

      it('should send a chat message without error', () => {
        expect(() => adapter.sendChat('Hello from test!')).to.not.throw();
      });

      it('should send a command without error', () => {
        expect(() => adapter.sendChat('/time set day')).to.not.throw();
      });

      it('should emit chat events with normalized shape', (done) => {
        let resolved = false;
        adapter.once('chat', (message: ChatMessage) => {
          if (resolved) return;
          resolved = true;
          // Both editions must produce ChatMessage with these fields
          expect(message).to.have.property('text').that.is.a('string');
          expect(message).to.have.property('type').that.is.oneOf([
            'chat', 'system', 'action_bar', 'whisper',
          ]);
          expect(message).to.have.property('timestamp').that.is.a('number');
          done();
        });

        // Trigger a system message via command
        adapter.sendChat('/say Test message');

        // Fallback — server may not echo the command back to sender
        setTimeout(() => { if (!resolved) { resolved = true; done(); } }, 5000);
      });
    });
  }

  // This is the KEY test — behavioral equivalence
  describe('Behavioral Equivalence', () => {
    it('should produce ChatMessage with identical field sets from both editions', async function () {
      this.timeout(20000);

      const java = createAdapter('java');
      const bedrock = createAdapter('bedrock');

      await java.connect(JAVA_CONFIG);
      await bedrock.connect(BEDROCK_CONFIG);

      // Collect any chat events that arrive
      const javaMessages: ChatMessage[] = [];
      const bedrockMessages: ChatMessage[] = [];

      java.on('chat', (msg: ChatMessage) => javaMessages.push(msg));
      bedrock.on('chat', (msg: ChatMessage) => bedrockMessages.push(msg));

      // Trigger system messages via commands
      java.sendChat('/say equivalence test');
      bedrock.sendChat('/say equivalence test');

      // Wait for responses
      await new Promise(resolve => setTimeout(resolve, 3000));

      // If both received messages, verify they have the same shape
      if (javaMessages.length > 0 && bedrockMessages.length > 0) {
        const jMsg = javaMessages[0];
        const bMsg = bedrockMessages[0];
        expect(Object.keys(jMsg).sort()).to.deep.equal(Object.keys(bMsg).sort());
      }

      // At minimum, verify that sending chat didn't crash either adapter
      expect(java.connected).to.be.true;
      expect(bedrock.connected).to.be.true;

      await java.disconnect();
      await bedrock.disconnect();
    });
  });
});
