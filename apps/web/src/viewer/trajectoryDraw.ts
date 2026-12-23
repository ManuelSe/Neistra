import type { PluginUIContext } from "molstar/lib/mol-plugin-ui/context";
import { Time, type Frame } from "molstar/lib/mol-model/structure/coordinates/coordinates";

export function trajectoryFrame(xyz: Float32Array): Frame {
  const elementCount = xyz.length / 3;
  const x = new Float32Array(elementCount);
  const y = new Float32Array(elementCount);
  const z = new Float32Array(elementCount);
  for (let i = 0; i < elementCount; i++) {
    x[i] = xyz[i * 3]; y[i] = xyz[i * 3 + 1]; z[i] = xyz[i * 3 + 2];
  }
  return { elementCount, x, y, z, time: Time(0, "step"), xyzOrdering: { isIdentity: true } };
}

/** A scene commit alone doesn't mean the coordinates have been drawn. */
export function trajectoryDraw(plugin: PluginUIContext, signal: AbortSignal) {
  const canvas = plugin.canvas3d;
  if (!canvas || signal.aborted) return Promise.reject(new Error("Viewer unavailable."));
  return new Promise<void>((resolve, reject) => {
    const before = canvas.didDraw.value;
    const cleanup = () => {
      clearTimeout(timer);
      subscription.unsubscribe();
      signal.removeEventListener("abort", abort);
    };
    const abort = () => {
      cleanup();
      reject(new Error("Frame was not drawn. Check the viewport and retry."));
    };
    const timer = window.setTimeout(abort, 5000);
    const subscription = canvas.didDraw.subscribe(stamp => {
      if (stamp !== before) {
        cleanup();
        resolve();
      }
    });
    signal.addEventListener("abort", abort, { once: true });
    canvas.requestDraw();
  });
}
