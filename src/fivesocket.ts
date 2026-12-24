import { executeFiveSocketRequest, formatStatusError } from './client';
import {
  buildRequestForOperation,
  DEFAULT_BASE_URL,
  resolveNodeInput,
} from './requestBuilders';
import type {
  FiveSocketConfigNode,
  FiveSocketNodeConfig,
  NodeRedAPI,
  NodeRedMessage,
  NodeRedNode,
} from './types';

function registerFiveSocketNode(RED: NodeRedAPI): void {
  function FiveSocketNode(this: NodeRedNode, config: FiveSocketNodeConfig): void {
    RED.nodes.createNode(this, config);
    const node = this;
    const activeControllers = new Set<AbortController>();

    const serverNode = config.server
      ? (RED.nodes.getNode(config.server) as FiveSocketConfigNode | null | undefined)
      : undefined;

    if (!serverNode) {
      node.status({ fill: 'red', shape: 'ring', text: 'missing config' });
    }

    node.on('input', (msg: NodeRedMessage, send, done) => {
      const emit = send ?? ((out: NodeRedMessage | NodeRedMessage[]) => node.send(out));
      const finish = done ?? ((err?: Error) => {
        if (err) {
          node.error(err, msg);
        }
      });

      const currentServer = config.server
        ? (RED.nodes.getNode(config.server) as FiveSocketConfigNode | null | undefined)
        : undefined;

      if (!currentServer) {
        const err = new Error('FiveSocket API config node is not selected');
        node.status({ fill: 'red', shape: 'ring', text: 'missing config' });
        finish(err);
        return;
      }

      const apiKey = currentServer.credentials?.apiKey?.trim() ?? '';
      if (!apiKey) {
        const err = new Error('FiveSocket API key is not configured');
        node.status({ fill: 'red', shape: 'ring', text: 'missing API key' });
        finish(err);
        return;
      }

      let request;
      let operation: string;
      try {
        const params = resolveNodeInput(config, msg);
        operation = params.operation;
        request = buildRequestForOperation(params);
      } catch (err) {
        const error = err instanceof Error ? err : new Error(String(err));
        node.status({ fill: 'red', shape: 'ring', text: formatStatusError(error) });
        finish(error);
        return;
      }

      const controller = new AbortController();
      activeControllers.add(controller);
      node.status({ fill: 'blue', shape: 'dot', text: operation });

      executeFiveSocketRequest({
        baseUrl: currentServer.baseUrl || DEFAULT_BASE_URL,
        apiKey,
        request,
        signal: controller.signal,
        onRetry: (info) => {
          const seconds = Math.max(1, Math.ceil(info.delayMs / 1000));
          node.status({
            fill: 'yellow',
            shape: 'ring',
            text: `retry ${info.attempt}/${info.maxRetries} (${seconds}s)`,
          });
        },
      })
        .then((result) => {
          activeControllers.delete(controller);
          msg.payload = result.data;
          node.status({ fill: 'green', shape: 'dot', text: `${operation}: ok` });
          emit(msg);
          finish();
        })
        .catch((err) => {
          activeControllers.delete(controller);
          const error = err instanceof Error ? err : new Error(String(err));
          node.status({ fill: 'red', shape: 'ring', text: formatStatusError(error) });
          finish(error);
        });
    });

    node.on('close', (done) => {
      for (const controller of activeControllers) {
        controller.abort();
      }
      activeControllers.clear();
      node.status({});
      done();
    });
  }

  RED.nodes.registerType('fivesocket', FiveSocketNode);
}

export = registerFiveSocketNode;
