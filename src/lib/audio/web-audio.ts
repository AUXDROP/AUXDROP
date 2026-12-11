/**
 * Web Audio lifecycle helpers shared by the stem mixer and the scene preview.
 *
 * Mobile Safari allows only a few live AudioContexts and keeps decoded audio
 * in memory until a context is closed, so:
 *   - at most ONE context is alive app-wide: creating one disposes every
 *     other registered engine (it reloads on its next play);
 *   - disposing stops every source, disconnects every node, and closes the
 *     context (also when a component unmounts mid-load);
 *   - an engine that pauses suspends its context so it stops using the audio
 *     hardware while idle.
 */

export interface DisposableEngine {
  ctx: AudioContext;
  /** Every node the engine created (sources, gains, master). */
  nodes: AudioNode[];
}

type Disposer = () => void;
const live = new Map<string, Disposer>();

/** Test helper: how many engines are registered right now. */
export const liveEngineCount = () => live.size;

/**
 * Creates the app's AudioContext for `owner`, first disposing every other
 * engine. `onDisposed` runs if another owner later takes over.
 */
export function acquireAudioContext(
  owner: string,
  onDisposed: () => void,
  factory: () => AudioContext = defaultFactory,
): AudioContext {
  for (const [id, dispose] of [...live]) {
    if (id !== owner) dispose();
  }
  live.get(owner)?.();
  const ctx = factory();
  live.set(owner, () => {
    live.delete(owner);
    onDisposed();
  });
  return ctx;
}

/** Drops `owner` from the registry without running its callback (it disposed itself). */
export function releaseAudioContext(owner: string): void {
  live.delete(owner);
}

function defaultFactory(): AudioContext {
  const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  return new Ctx();
}

/** Stops sources, disconnects every node, and closes the context. Safe to call twice. */
export function disposeEngine(e: DisposableEngine | null | undefined): void {
  if (!e) return;
  for (const n of e.nodes) {
    if ("stop" in n && typeof (n as AudioScheduledSourceNode).stop === "function") {
      const src = n as AudioScheduledSourceNode;
      src.onended = null;
      try {
        src.stop();
      } catch {
        /* never started or already stopped */
      }
    }
    try {
      n.disconnect();
    } catch {
      /* already disconnected */
    }
  }
  e.nodes.length = 0;
  if (e.ctx.state !== "closed") void e.ctx.close().catch(() => {});
}

/** Suspends an idle context (keeps decoded buffers, frees the audio device). */
export function suspendIdle(ctx: AudioContext | null | undefined): void {
  if (ctx && ctx.state === "running") void ctx.suspend().catch(() => {});
}
