import * as THREE from 'three';

/**
 * Getting the graphics card ready while the loading bar is still up. Without this every shader
 * is compiled one after another on the first frame: about 12 s of frozen picture for a
 * first-time visitor on a basic laptop. Compiled together in the background it takes a
 * fraction of that, and nothing freezes.
 */
interface Program {
  isReady(): boolean;
}

/** never keep anyone waiting longer than this: whatever is left compiles when it's first drawn */
export const WARMUP_LIMIT_MS = 30000;

/** Resolves when every program is ready (true) or time is up (false). */
export async function whenReady(
  programs: () => readonly Program[],
  onProgress: (done: number) => void,
  limitMs = WARMUP_LIMIT_MS,
  now: () => number = () => performance.now(),
  wait: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
): Promise<boolean> {
  const start = now(), waiting = new Set(programs()), total = waiting.size || 1;
  for (;;) {
    for (const p of waiting) if (p.isReady()) waiting.delete(p);
    onProgress(1 - waiting.size / total);
    if (!waiting.size) return true;
    if (now() - start > limitMs) return false;
    await wait(40);
  }
}

const BATCH = 5;
/** share of the progress bar for handing the shaders over; the rest is waiting for them */
const HANDOVER = 0.7;

/** What about an object (besides its material) changes the shader it needs. */
export function shaderKind(o: THREE.Object3D): string {
  const m = o as THREE.InstancedMesh & { isSkinnedMesh?: boolean; isPoints?: boolean; isLine?: boolean; isSprite?: boolean };
  const a = m.geometry?.attributes ?? {};
  return [m.isInstancedMesh ? (m.instanceColor ? 2 : 1) : 0, +!!m.isSkinnedMesh, +!!m.isPoints, +!!m.isLine, +!!m.isSprite, a.color?.itemSize ?? 0, +!!a.uv, +!!a.uv1, +!!a.tangent, m.geometry?.morphAttributes ? Object.keys(m.geometry.morphAttributes).join() : ''].join();
}

/** One object for every different shader in the scene, hidden ones too (thousands share a few dozen). */
export function shaderSamples(scene: THREE.Object3D): THREE.Object3D[] {
  const seen = new Set<string>(), out: THREE.Object3D[] = [];
  scene.traverse((o) => {
    const mat = (o as THREE.Mesh).material;
    if (!mat) return;
    const key = `${(Array.isArray(mat) ? mat : [mat]).map((m) => m.id).join('+')}|${shaderKind(o)}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push(o);
  });
  return out;
}

/**
 * `target`: what the scene is really drawn into (post-processing changes the shaders).
 * `effects`: full-screen materials drawn into that same target.
 */
export async function warmShaders(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, target: THREE.WebGLRenderTarget | null, effects: THREE.Material[], onProgress: (done: number) => void): Promise<boolean> {
  const samples = shaderSamples(scene), quad = new THREE.Mesh(new THREE.PlaneGeometry());
  // stands in for the scene, a few objects at a time: the lights still come from the real one
  const few = new THREE.Object3D();
  let batch: THREE.Object3D[] = [];
  few.traverse = (f) => batch.forEach(f);
  few.traverseVisible = () => {};
  const programs = () => (renderer.info.programs ?? []) as unknown as Program[];
  const into = (f: () => void): void => {
    const before = renderer.getRenderTarget();
    renderer.setRenderTarget(target);
    try {
      f();
    } finally {
      renderer.setRenderTarget(before);
    }
  };
  // handing them over takes a while too: in small lots the loading bar keeps moving
  for (let i = 0; i < samples.length; i += BATCH) {
    batch = samples.slice(i, i + BATCH);
    const had = programs().length;
    into(() => renderer.compile(few, camera, scene));
    onProgress((HANDOVER * i) / samples.length);
    if (programs().length === had) continue;
    programs().at(-1)!.isReady(); // makes the driver take this lot before the next is sent
    await new Promise((r) => setTimeout(r, 0));
  }
  into(() => {
    for (const m of effects) {
      quad.material = m;
      renderer.compile(quad, camera);
    }
  });
  quad.geometry.dispose();
  return whenReady(programs, (done) => onProgress(HANDOVER + (1 - HANDOVER) * done));
}
