import { DEFAULT_BASE_URL, normalizeBaseUrl } from './requestBuilders';
import type { FiveSocketConfigDef, FiveSocketConfigNode, NodeRedAPI } from './types';

function registerFiveSocketConfig(RED: NodeRedAPI): void {
  function FiveSocketConfig(this: FiveSocketConfigNode, config: FiveSocketConfigDef): void {
    RED.nodes.createNode(this, config);
    this.name = config.name;
    try {
      this.baseUrl = normalizeBaseUrl(config.baseUrl);
    } catch {
      this.baseUrl = DEFAULT_BASE_URL;
    }
  }

  RED.nodes.registerType('fivesocket-config', FiveSocketConfig, {
    credentials: {
      apiKey: { type: 'password' },
    },
  });
}

export = registerFiveSocketConfig;
