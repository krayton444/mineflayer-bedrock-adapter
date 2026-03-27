/**
 * AdapterFactory — creates the right GameAdapter for the target edition.
 * 
 * Usage:
 *   const adapter = createAdapter('bedrock');
 *   await adapter.connect({ host: 'localhost', port: 19132, ... });
 */

import { GameAdapter, Edition, ConnectionOptions } from '../types/GameAdapter';
import { JavaAdapter } from './JavaAdapter';
import { BedrockAdapter } from './BedrockAdapter';

export function createAdapter(edition: Edition): GameAdapter {
  switch (edition) {
    case 'java':
      return new JavaAdapter();
    case 'bedrock':
      return new BedrockAdapter();
    default:
      throw new Error(`Unknown edition: ${edition}`);
  }
}

/**
 * Auto-detect edition from port number (convenience).
 * Java default: 25565, Bedrock default: 19132.
 */
export function createAdapterFromOptions(options: ConnectionOptions & { edition?: Edition }): GameAdapter {
  const edition = options.edition || (options.port === 19132 ? 'bedrock' : 'java');
  return createAdapter(edition);
}
