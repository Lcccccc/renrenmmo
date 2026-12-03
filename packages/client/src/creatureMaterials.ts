import type { MeshStandardMaterial, Texture } from 'three';
import type { WorldReflections } from './daylight';

// 小于几十像素时毛纹凹凸已难以分辨；两个阈值避免镜头缩放时反复编译切换。
const DETAIL_ON_PIXELS = 64;
const DETAIL_OFF_PIXELS = 48;

/** OPAQUE 颜色图的 alpha 保存粗糙度，复用 Three.js 已经读取的颜色像素。 */
export function packedCreatureShader(fragment: string): string {
  return fragment.replace('#include <roughnessmap_fragment>',
    'float roughnessFactor = roughness;\n#ifdef USE_MAP\nroughnessFactor *= sampledDiffuseColor.a;\n#endif');
}

interface Surface {
  normal: Texture | null;
  roughness: Texture | null;
  packed: boolean;
}

/** 纹理归素材缓存所有；这里只管理实体自己的材质副本与细节开关。 */
export class CreatureMaterials {
  private reduced = false;
  private distant = false;
  private readonly surfaces = new Map<MeshStandardMaterial, Surface>();

  clone(source: MeshStandardMaterial, reflections?: WorldReflections): MeshStandardMaterial {
    const material = source.clone();
    if (source.userData.creatureSkin === 1) {
      // 所有动物表面的金属度恒为零，不必重复采样同一张粗糙度图的金属通道。
      material.metalnessMap = null;
      const surface = { normal: source.normalMap, roughness: source.roughnessMap, packed: source.userData.creaturePackedSurface === 2 && source.map !== null };
      this.surfaces.set(material, surface);
      if (surface.packed) {
        material.onBeforeCompile = shader => {
          shader.fragmentShader = packedCreatureShader(shader.fragmentShader);
        };
        material.customProgramCacheKey = () => 'creature-packed-color-1';
      }
      this.apply(material, surface);
    } else {
      material.roughness = Math.min(material.roughness, .68);
    }
    reflections?.light(material);
    return material;
  }

  setReducedDetail(reduced: boolean): void {
    if (this.reduced === reduced) return;
    this.reduced = reduced;
    for (const [material, surface] of this.surfaces) this.apply(material, surface);
  }

  setScreenHeight(pixels: number): void {
    if (!Number.isFinite(pixels) || pixels < 0) return;
    const distant = this.distant ? pixels < DETAIL_ON_PIXELS : pixels < DETAIL_OFF_PIXELS;
    if (this.distant === distant) return;
    this.distant = distant;
    for (const [material, surface] of this.surfaces) this.apply(material, surface);
  }

  private apply(material: MeshStandardMaterial, surface: Surface): void {
    const normal = this.reduced || this.distant ? null : surface.normal;
    const roughness = surface.packed ? null : surface.roughness;
    if (material.normalMap === normal && material.roughnessMap === roughness) return;
    material.normalMap = normal;
    material.roughnessMap = roughness;
    // 两种画质各编译一次；新入场的实例直接使用当前组合，共享同种着色程序。
    material.needsUpdate = true;
  }

  clear(): void {
    this.surfaces.clear();
  }
}
