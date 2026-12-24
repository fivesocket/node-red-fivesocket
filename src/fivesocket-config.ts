import { normalizeBaseUrl } from './requestBuilders';
import type { FiveSocketConfigDef, FiveSocketConfigNode, NodeRedAPI } from './types';

function registerFiveSocketConfig(RED: NodeRedAPI): void {
  function FiveSocketConfig(this: FiveSocketConfigNode, config: FiveSocketConfigDef): void {
    RED.nodes.createNode(this, config);
    this.name = config.name;
    try {
      this.baseUrl = normalizeBaseUrl(config.baseUrl);
      this.baseUrlError = undefined;
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.baseUrl = '';
      this.baseUrlError = error;
      this.error(error);
    }
  }

  RED.nodes.registerType<FiveSocketConfigNode, FiveSocketConfigDef>(
    'fivesocket-config',
    FiveSocketConfig,
    {
      credentials: {
        apiKey: { type: 'password' },
      },
    },
  );
}

export = registerFiveSocketConfig;
