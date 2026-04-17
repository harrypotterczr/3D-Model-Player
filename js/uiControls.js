import {
  scene, renderer, perspectiveCamera, orthographicCamera,
  controls, getActiveCamera, getIsLightOn,
  lightOnColor, lightOffColor, setActiveCamera, setIsLightOn,
  keyLight, fillLight, rimLight, modelGroup,
} from './scene.js';
import { loadModel, handleFileSelect, setIsAutoRotating, getIsAutoRotating, setStopAutoRotateCallback, adjustCameraToFitObject } from './modelLoader.js';
import { setCurrentRenderMode, updateWireframeColorVisibility, clearAllWireframes, applyRenderMode, setWireframeColorHue, updateWireframeColor } from './renderMode.js';
import { toggleRecording, getRotationSpeed, setRotationSpeed, getDefaultRotationSpeedDeg } from './recording.js';
import { disposeModel, revokeAllBlobUrls } from './resources.js';

// ========== 开关灯 ==========
window.toggleLight = function() {
  const lightBtn = document.getElementById('light-toggle');
  const isOn = getIsLightOn();
  setIsLightOn(!isOn);
  if (!isOn) {
    scene.background = lightOnColor;
    lightBtn.textContent = '💡 开灯';
    lightBtn.setAttribute('data-state', 'on');
  } else {
    scene.background = lightOffColor;
    lightBtn.textContent = '🌙 关灯';
    lightBtn.setAttribute('data-state', 'off');
  }
  updateWireframeColorVisibility(!isOn);
};

// ========== 透视切换 ==========
window.togglePerspective = function() {
  const perspectiveBtn = document.getElementById('perspective-toggle');
  const activeCam = getActiveCamera();

  if (activeCam === perspectiveCamera) {
    const pos = perspectiveCamera.position.clone();
    const target = controls.target.clone();

    setActiveCamera(orthographicCamera);
    perspectiveBtn.textContent = '开启透视';

    const frustumHeight = perspectiveCamera.aspect * perspectiveCamera.getEffectiveFOV() * Math.PI / 180;
    orthographicCamera.top = frustumHeight / 2;
    orthographicCamera.bottom = -frustumHeight / 2;
    orthographicCamera.left = -frustumHeight * perspectiveCamera.aspect / 2;
    orthographicCamera.right = frustumHeight * perspectiveCamera.aspect / 2;
    orthographicCamera.updateProjectionMatrix();

    orthographicCamera.position.copy(pos);
    orthographicCamera.lookAt(target);
  } else {
    const pos = orthographicCamera.position.clone();
    const target = controls.target.clone();

    setActiveCamera(perspectiveCamera);
    perspectiveBtn.textContent = '关闭透视';

    perspectiveCamera.position.copy(pos);
    perspectiveCamera.lookAt(target);
  }

  if (modelGroup.children.length > 0) {
    adjustCameraToFitObject(modelGroup.children[0]);
  }
};

// ========== 渲染模式 ==========
window.setRenderMode = function(mode) {
  setCurrentRenderMode(mode);

  document.getElementById('shading-mode-shaded').classList.toggle('active', mode === 'shaded');
  document.getElementById('shading-mode-wireframe').classList.toggle('active', mode === 'wireframe');
  document.getElementById('shading-mode-shaded-wireframe').classList.toggle('active', mode === 'shaded-wireframe');

  clearAllWireframes();

  scene.traverse(function(object) {
    if (object.isMesh) {
      applyRenderMode(object, mode);
    }
  });

  updateWireframeColorVisibility(getIsLightOn());
};

// ========== 自动视角 ==========
window.autoAdjustView = function() {
  modelGroup.rotation.y = 0;
  if (modelGroup.children.length > 0) {
    adjustCameraToFitObject(modelGroup.children[0]);
  }
};

// ========== 自动旋转 ==========
function toggleAutoRotate() {
  const autoRotateBtn = document.getElementById('auto-rotate');
  const speedDeg = parseFloat(document.getElementById('rotation-speed-slider').value);
  const speedRad = speedDeg * Math.PI / 180;

  if (autoRotateBtn.textContent === '自动左转') {
    setIsAutoRotating(true);
    setRotationSpeed(-speedRad);
    autoRotateBtn.textContent = '自动右转';
    autoRotateBtn.setAttribute('data-state', 'rotate');
  } else if (autoRotateBtn.textContent === '自动右转') {
    setIsAutoRotating(true);
    setRotationSpeed(speedRad);
    autoRotateBtn.textContent = '停止旋转';
    autoRotateBtn.setAttribute('data-state', 'stop');
  } else {
    setIsAutoRotating(false);
    setRotationSpeed(0);
    autoRotateBtn.textContent = '自动左转';
    autoRotateBtn.setAttribute('data-state', 'rotate');
  }
}
window.toggleAutoRotate = toggleAutoRotate;

// 注册停止自动旋转回调
setStopAutoRotateCallback(() => {
  const autoRotateBtn = document.getElementById('auto-rotate');
  setIsAutoRotating(false);
  setRotationSpeed(0);
  autoRotateBtn.textContent = '自动左转';
  autoRotateBtn.setAttribute('data-state', 'rotate');
});

// ========== 录制 ==========
window.toggleRecording = toggleRecording;

// ========== 加载模型 ==========
window.loadModel = loadModel;

// ========== 文件导入 ==========
window.handleFileSelect = handleFileSelect;

// ========== 事件绑定 ==========
export function initUIControls() {
  // 文件输入
  const fileInput = document.getElementById('model-file-input');
  if (fileInput) {
    fileInput.addEventListener('change', function(event) {
      handleFileSelect(event);
    });
  }

  // 灯光亮度滑条
  document.getElementById('key-light-slider').addEventListener('input', function() {
    keyLight.intensity = parseFloat(this.value);
    document.getElementById('key-light-value').textContent = parseFloat(this.value).toFixed(2);
  });

  document.getElementById('fill-light-slider').addEventListener('input', function() {
    fillLight.intensity = parseFloat(this.value);
    document.getElementById('fill-light-value').textContent = parseFloat(this.value).toFixed(2);
  });

  document.getElementById('rim-light-slider').addEventListener('input', function() {
    rimLight.intensity = parseFloat(this.value);
    document.getElementById('rim-light-value').textContent = parseFloat(this.value).toFixed(2);
  });

  // 旋转调速滑条
  document.getElementById('rotation-speed-slider').addEventListener('input', function() {
    const speedDeg = parseFloat(this.value);
    document.getElementById('rotation-speed-value').textContent = `${speedDeg}°/s`;
    if (getIsAutoRotating()) {
      const speedRad = speedDeg * Math.PI / 180;
      const currentSpeed = getRotationSpeed();
      setRotationSpeed(currentSpeed > 0 ? speedRad : -speedRad);
    }
  });

  // 点击数值恢复默认
  document.getElementById('rotation-speed-value').addEventListener('click', function() {
    const slider = document.getElementById('rotation-speed-slider');
    slider.value = getDefaultRotationSpeedDeg();
    slider.dispatchEvent(new Event('input'));
  });

  // 线框颜色光谱滑条
  document.getElementById('wireframe-color-slider').addEventListener('input', function() {
    const hue = parseInt(this.value);
    setWireframeColorHue(hue);
    const preview = document.getElementById('wireframe-color-preview');
    if (hue > 360) {
      const t = (hue - 360) / 30;
      preview.style.background = `hsl(0, ${Math.round(100 * (1 - t))}%, ${Math.round(50 + 50 * t)}%)`;
    } else {
      preview.style.background = `hsl(${hue}, 100%, 50%)`;
    }
    updateWireframeColor();
  });

  // 窗口大小变化
  window.addEventListener('resize', () => {
    perspectiveCamera.aspect = window.innerWidth / window.innerHeight;
    perspectiveCamera.updateProjectionMatrix();

    orthographicCamera.left = -window.innerWidth / 2;
    orthographicCamera.right = window.innerWidth / 2;
    orthographicCamera.top = window.innerHeight / 2;
    orthographicCamera.bottom = -window.innerHeight / 2;
    orthographicCamera.updateProjectionMatrix();

    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  // 页面关闭时清理资源
  window.addEventListener('beforeunload', () => {
    disposeModel();
    revokeAllBlobUrls();
    renderer.dispose();
  });
}
