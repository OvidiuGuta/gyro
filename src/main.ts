import './playground/styles.css';
import { createSpikeClient } from './engine/client';
import { createMockWorker } from './mock/worker';
import { createPlaygroundController, createRequestTracker } from './playground/controller';
import { mountPlayground } from './playground/render';

export interface PlaygroundInstance {
  dispose(): void;
}

export async function bootstrapPlayground(
  root: HTMLElement | null,
): Promise<PlaygroundInstance | null> {
  if (!root) {
    return null;
  }

  root.innerHTML = '<p class="pg-muted" style="padding:20px">Starting MSW browser worker…</p>';

  const tracker = createRequestTracker({ defaultDelayMs: 30 });
  const { worker, store, realtime } = createMockWorker(undefined, tracker.handlerOptions);

  await worker.start({
    quiet: true,
  });

  const client = createSpikeClient();
  const controller = createPlaygroundController({
    client,
    store,
    realtime,
    tracker,
  });

  const unmount = mountPlayground(root, controller);
  root.dataset.ready = 'true';

  return {
    dispose() {
      unmount();
      controller.dispose();
      realtime.reset();
      worker.stop();
    },
  };
}

if (typeof document !== 'undefined') {
  const root = document.getElementById('app');
  if (root) {
    void bootstrapPlayground(root).catch((err: unknown) => {
      const message = err instanceof Error ? err.message : String(err);
      root.innerHTML = `<p class="pg-error" style="padding:20px">Failed to start playground: ${message}</p>`;
    });
  }
}
