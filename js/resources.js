import { scene, modelGroup } from './scene.js';

// 存储原始材质
const originalMaterials = new Map();

// ========== 加载状态指示器 ==========
export function showLoading(detail = '') {
  const overlay = document.getElementById('loading-overlay');
  const detailEl = document.getElementById('loading-detail');
  detailEl.textContent = detail;
  overlay.classList.add('visible');
}

export function hideLoading() {
  const overlay = document.getElementById('loading-overlay');
  overlay.classList.remove('visible');
}

export function updateLoadingDetail(detail) {
  document.getElementById('loading-detail').textContent = detail;
}

// ========== 模型资源释放函数 ==========
export function disposeModel() {
  if (modelGroup.children.length === 0) return;

  console.log('🗑️ 卸载旧模型，释放资源...');
  const removedCount = modelGroup.children.length;

  while (modelGroup.children.length > 0) {
    const obj = modelGroup.children[0];
    disposeObject(obj);
    modelGroup.remove(obj);
  }

  originalMaterials.clear();
  console.log(`✅ 已释放 ${removedCount} 个模型对象的资源`);
}

// 递归释放单个对象及其子对象的资源
function disposeObject(obj) {
  if (obj.children && obj.children.length > 0) {
    [...obj.children].forEach(child => {
      disposeObject(child);
      obj.remove(child);
    });
  }

  if (obj.geometry) {
    obj.geometry.dispose();
  }

  if (obj.material) {
    if (Array.isArray(obj.material)) {
      obj.material.forEach(m => disposeMaterial(m));
    } else {
      disposeMaterial(obj.material);
    }
  }
}

// 释放材质及其纹理
function disposeMaterial(mat) {
  if (!mat) return;
  const textureProps = ['map', 'lightMap', 'bumpMap', 'normalMap',
    'specularMap', 'envMap', 'alphaMap', 'aoMap', 'displacementMap',
    'emissiveMap', 'gradientMap', 'roughnessMap', 'metalnessMap',
    'sheenColorMap', 'sheenRoughnessMap', 'clearcoatMap',
    'clearcoatNormalMap', 'clearcoatRoughnessMap', 'iridescenceMap',
    'iridescenceThicknessMap', 'specularColorMap', 'specularIntensityMap',
    'transmissionMap', 'thicknessMap', 'anisotropyMap'];
  textureProps.forEach(prop => {
    if (mat[prop] && mat[prop].isTexture) {
      mat[prop].dispose();
    }
  });
  mat.dispose();
}

// ========== Blob URL 回收 ==========
const blobUrlRegistry = new Map();

export function registerBlobUrl(url) {
  if (url && url.startsWith('blob:')) {
    blobUrlRegistry.set(url, true);
  }
}

export function revokeAllBlobUrls() {
  for (const [url] of blobUrlRegistry) {
    URL.revokeObjectURL(url);
  }
  blobUrlRegistry.clear();
  console.log('🗑️ 已回收所有 Blob URL');
}

// ========== 原始材质管理 ==========
export function getOriginalMaterials() {
  return originalMaterials;
}

export function updateModelButtonHighlight(modelId) {
  const allBtns = document.querySelectorAll('#model-list button');
  allBtns.forEach(btn => btn.classList.remove('current-model'));

  if (modelId) {
    const staticBtns = document.querySelectorAll('.static-model-btn');
    staticBtns.forEach(btn => {
      const modelPath = btn.dataset.modelPath;
      if (modelPath && modelPath === modelId) {
        btn.classList.add('current-model');
      }
    });

    const dynamicBtns = document.querySelectorAll('.dynamic-model-btn');
    dynamicBtns.forEach(btn => {
      if (btn.dataset.fileid === modelId || btn.dataset.filename === modelId) {
        btn.classList.add('current-model');
      }
    });
  }
}
