import * as THREE from 'three';
import { scene } from './scene.js';
import { getOriginalMaterials } from './resources.js';

// ========== 渲染模式 ==========
let currentRenderMode = 'shaded';

// 线框颜色色相（HSL），默认绿色
let wireframeColorHue = 120;

export function getCurrentRenderMode() { return currentRenderMode; }
export function setCurrentRenderMode(mode) { currentRenderMode = mode; }
export function getWireframeColorHue() { return wireframeColorHue; }
export function setWireframeColorHue(hue) { wireframeColorHue = hue; }

// 获取当前线框颜色
export function getWireframeColor() {
  const color = new THREE.Color();
  if (wireframeColorHue > 360) {
    const t = (wireframeColorHue - 360) / 30;
    color.setHSL(0, 1.0 - t, 0.5 + 0.5 * t);
  } else {
    color.setHSL(wireframeColorHue / 360, 1.0, 0.5);
  }
  return color;
}

// 创建边缘线框
export function createEdgeWireframe(object, lineColor = null, opacity = 1.0) {
  if (lineColor === null) {
    lineColor = getWireframeColor();
  }
  object.traverse(child => {
    if (child.isMesh && child.geometry) {
      try {
        const edgesGeometry = new THREE.EdgesGeometry(child.geometry, 15);
        const edgeMaterial = new THREE.LineBasicMaterial({
          color: lineColor,
          linewidth: 1,
          transparent: opacity < 1.0,
          opacity: opacity
        });
        const wireframe = new THREE.LineSegments(edgesGeometry, edgeMaterial);
        wireframe.userData.isWireframeOverlay = true;

        wireframe.position.copy(child.position);
        wireframe.rotation.copy(child.rotation);
        wireframe.scale.copy(child.scale);

        child.add(wireframe);
      } catch (e) {
        console.warn('无法为Mesh创建边缘线框:', e);
      }
    }
  });
}

// 清除所有线框覆盖层
export function clearAllWireframes() {
  scene.traverse(child => {
    if (child.userData && child.userData.isWireframeOverlay) {
      if (child.parent) child.parent.remove(child);
    }
  });
}

// 更新所有线框的颜色
export function updateWireframeColor() {
  const color = getWireframeColor();
  scene.traverse(child => {
    if (child.userData && child.userData.isWireframeOverlay && child.material) {
      child.material.color.copy(color);
    }
  });
}

// 更新线框颜色选择器的显示/隐藏状态
export function updateWireframeColorVisibility(isLightOn) {
  const section = document.getElementById('wireframe-color-section');
  if (!isLightOn && currentRenderMode === 'wireframe') {
    section.classList.add('visible');
  } else {
    section.classList.remove('visible');
  }
}

// 应用渲染模式
export function applyRenderMode(object, mode) {
  const originalMaterials = getOriginalMaterials();

  // 清理线框子对象
  const childrenToRemove = [];
  object.children.forEach(child => {
    if (child.userData && child.userData.isWireframeOverlay) {
      childrenToRemove.push(child);
    }
  });
  childrenToRemove.forEach(child => object.remove(child));

  if (!originalMaterials.has(object)) {
    if (Array.isArray(object.material)) {
      originalMaterials.set(object, object.material.map(m => m.clone()));
    } else {
      originalMaterials.set(object, object.material.clone());
    }
  }

  const originalMaterial = originalMaterials.get(object);

  switch (mode) {
    case 'shaded':
      if (Array.isArray(originalMaterial)) {
        object.material = originalMaterial.map(m => m.clone());
      } else {
        object.material = originalMaterial.clone();
      }
      break;

    case 'wireframe':
      if (Array.isArray(originalMaterial)) {
        object.material = originalMaterial.map(m => {
          const mat = m.clone();
          mat.visible = false;
          return mat;
        });
      } else {
        const mat = originalMaterial.clone();
        mat.visible = false;
        object.material = mat;
      }
      createEdgeWireframe(object, null, 1.0);
      break;

    case 'shaded-wireframe':
      if (Array.isArray(originalMaterial)) {
        object.material = originalMaterial.map(m => m.clone());
      } else {
        object.material = originalMaterial.clone();
      }
      createEdgeWireframe(object, 0x000000, 1.0);
      break;
  }
}
