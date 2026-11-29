import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";

// Drawing a frame: straight to the screen, or, while the lamp is on and the device is not weak,
// with the lamp's glow (a bloom over what is brighter than white), made the first time it is
// needed.

export type Post = {
  // `glow`: how much the lamp glows (0: drawn plain)
  readonly draw: (glow: number) => void;
  readonly resize: (w: number, h: number) => void;
  readonly dispose: () => void;
};

export function createPost(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  size: () => { readonly w: number; readonly h: number },
): Post {
  const made: {
    now: {
      composer: EffectComposer;
      bloom: UnrealBloomPass;
      target: THREE.WebGLRenderTarget;
    } | null;
  } = { now: null };
  const composed = () => {
    if (made.now) return made.now;
    const px = renderer.getDrawingBufferSize(new THREE.Vector2());
    const target = new THREE.WebGLRenderTarget(px.x, px.y, {
      type: THREE.HalfFloatType,
      samples: 4,
    });
    const composer = new EffectComposer(renderer, target);
    composer.setPixelRatio(renderer.getPixelRatio());
    const { w, h } = size();
    composer.setSize(w, h);
    composer.addPass(new RenderPass(scene, camera));
    const bloom = new UnrealBloomPass(new THREE.Vector2(px.x, px.y), 0.5, 0.35, 1.6);
    composer.addPass(bloom);
    composer.addPass(new OutputPass());
    made.now = { composer, bloom, target };
    return made.now;
  };
  return {
    draw: (glow) => {
      if (glow <= 0) {
        renderer.render(scene, camera);
        return;
      }
      const p = composed();
      p.bloom.strength = 0.6 * Math.max(glow, 0.3);
      p.composer.render();
    },
    resize: (w, h) => made.now?.composer.setSize(w, h),
    dispose: () => {
      made.now?.composer.dispose();
      made.now?.target.dispose();
    },
  };
}
