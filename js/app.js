import { scene, renderer, modelGroup, clock, controls, getActiveCamera } from './scene.js';
import { getIsAutoRotating, loadModel } from './modelLoader.js';
import { getRecordingPaused, getRotationSpeed, getIsRecording, checkRecordingAngle } from './recording.js';
import { initUIControls } from './uiControls.js';

// ========== 初始化 UI 事件绑定 ==========
initUIControls();

// ========== 动画循环 ==========
function animate() {
  requestAnimationFrame(animate);

  if (getRecordingPaused()) {
    clock.getDelta();
    return;
  }

  if (getIsAutoRotating()) {
    const delta = clock.getDelta();
    const rotDelta = getRotationSpeed() * delta;
    modelGroup.rotation.y += rotDelta;

    if (getIsRecording()) {
      checkRecordingAngle(rotDelta);
    }
  } else {
    clock.getDelta();
  }

  controls.update();
  renderer.render(scene, getActiveCamera());
}

animate();

// ========== 读取配置并动态生成模型按钮 ==========
async function initFromConfig() {
  try {
    const resp = await fetch('config.json');
    const config = await resp.json();

    // 设置页面标题版本号
    document.title = `3D模型查看器 v${config.version}`;
    const versionEl = document.getElementById('app-version');
    if (versionEl) versionEl.textContent = `v${config.version}`;

    // 动态生成模型按钮
    const modelList = document.getElementById('model-list');
    const importBtn = modelList.querySelector('button:last-child');

    config.models.forEach(model => {
      const wrapper = document.createElement('div');
      wrapper.className = 'model-btn-wrapper';

      const btn = document.createElement('button');
      btn.className = 'static-model-btn';
      btn.textContent = model.name;
      const modelPath = `models/${model.file}`;
      btn.onclick = () => loadModel(modelPath);
      btn.dataset.modelPath = modelPath;

      const deleteBtn = document.createElement('span');
      deleteBtn.className = 'model-btn-delete';
      deleteBtn.textContent = '×';
      deleteBtn.title = '删除此模型';
      deleteBtn.onclick = function(e) {
        e.stopPropagation();
        wrapper.remove();
      };

      wrapper.appendChild(btn);
      wrapper.appendChild(deleteBtn);
      modelList.insertBefore(wrapper, importBtn);
    });

    // 加载第一个模型
    if (config.models.length > 0) {
      loadModel(`models/${config.models[0].file}`);
    }
  } catch (err) {
    console.error('读取配置文件失败:', err);
    // 降级：加载默认模型
    loadModel('models/model1.obj');
  }
}

initFromConfig();
