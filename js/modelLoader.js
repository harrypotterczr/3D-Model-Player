import * as THREE from 'three';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import {
  scene, modelGroup, renderer, controls,
  perspectiveCamera, orthographicCamera,
  getActiveCamera,
} from './scene.js';
import { showLoading, hideLoading, updateLoadingDetail, disposeModel, registerBlobUrl, updateModelButtonHighlight, getOriginalMaterials } from './resources.js';
import { clearAllWireframes, applyRenderMode, getCurrentRenderMode } from './renderMode.js';

// ========== 加载状态 ==========
let currentModelId = null;
let currentModelName = null;
let isLoadingModel = false;

export function getCurrentModelId() { return currentModelId; }
export function getCurrentModelName() { return currentModelName; }
export function getIsLoadingModel() { return isLoadingModel; }
export function setCurrentModelId(id) { currentModelId = id; }
export function setCurrentModelName(name) { currentModelName = name; }
export function setIsLoadingModel(val) { isLoadingModel = val; }

// 文件缓存
const fileCache = new Map();
export function getFileCache() { return fileCache; }

// 从URL中提取文件扩展名
function getFileExtension(url) {
  const pathParts = url.split('/').pop();
  const filenameParts = pathParts.split('.');
  if (filenameParts.length > 1) {
    return filenameParts.pop().toLowerCase();
  }
  return '';
}

// ========== MTL 文件解析 ==========
export function parseMtlFile(mtlText, mtlUrl) {
  let materialMap = {};
  const lines = mtlText.split('\n');
  let currentMaterial = null;

  console.log(`📊 解析MTL文件，行数: ${lines.length}`);

  for (let i = 0; i < lines.length; i++) {
    let line = lines[i].trim();

    if (line.length === 0 || line.startsWith('#')) continue;

    if (line.startsWith('newmtl')) {
      const materialName = line.substring(6).trim();
      currentMaterial = materialName;
      materialMap[materialName] = {
        color: new THREE.Color(0xdddddd),
        specular: new THREE.Color(0x111111),
        shininess: 30,
        opacity: 1.0,
        transparent: false
      };
      console.log(`🎨 发现材质: "${materialName}"`);
    } else if (currentMaterial) {
      const matDef = materialMap[currentMaterial];

      if (line.startsWith('Kd')) {
        const values = line.substring(2).trim().split(/\s+/);
        if (values.length >= 3) {
          const r = parseFloat(values[0]), g = parseFloat(values[1]), b = parseFloat(values[2]);
          if (!isNaN(r) && !isNaN(g) && !isNaN(b)) {
            matDef.color = new THREE.Color(r, g, b);
            console.log(`  Kd: RGB(${r}, ${g}, ${b})`);
          }
        }
      } else if (line.startsWith('Ks')) {
        const values = line.substring(2).trim().split(/\s+/);
        if (values.length >= 3) {
          const r = parseFloat(values[0]), g = parseFloat(values[1]), b = parseFloat(values[2]);
          if (!isNaN(r) && !isNaN(g) && !isNaN(b)) {
            matDef.specular = new THREE.Color(r, g, b);
            console.log(`  Ks: RGB(${r}, ${g}, ${b})`);
          }
        }
      } else if (line.startsWith('Ns')) {
        const value = parseFloat(line.substring(2).trim());
        if (!isNaN(value)) {
          matDef.shininess = Math.max(0, Math.min(200, value / 5));
          console.log(`  Ns: ${value} → shininess: ${matDef.shininess}`);
        }
      } else if (line.startsWith('d ')) {
        const value = parseFloat(line.substring(1).trim());
        if (!isNaN(value)) {
          matDef.opacity = value;
          matDef.transparent = value < 1.0;
          console.log(`  d: ${value} → opacity: ${matDef.opacity}`);
        }
      } else if (line.startsWith('Tr')) {
        const value = parseFloat(line.substring(2).trim());
        if (!isNaN(value)) {
          matDef.opacity = 1.0 - value;
          matDef.transparent = matDef.opacity < 1.0;
          console.log(`  Tr: ${value} → opacity: ${matDef.opacity}`);
        }
      } else if (line.startsWith('Ka')) {
        const values = line.substring(2).trim().split(/\s+/);
        if (values.length >= 3) console.log(`  Ka: RGB(${values[0]}, ${values[1]}, ${values[2]})`);
      } else if (line.startsWith('Ke')) {
        const values = line.substring(2).trim().split(/\s+/);
        if (values.length >= 3) console.log(`  Ke: RGB(${values[0]}, ${values[1]}, ${values[2]})`);
      } else if (line.startsWith('illum')) {
        console.log(`  illum: ${line.substring(5).trim()}`);
      }
    }
  }

  if (Object.keys(materialMap).length === 0) {
    console.warn('⚠️ MTL文件中未找到材质定义');
    materialMap['default'] = {
      color: new THREE.Color(0xdddddd),
      specular: new THREE.Color(0x111111),
      shininess: 30,
      opacity: 1.0,
      transparent: false
    };
  }

  console.log(`✅ MTL解析完成，找到 ${Object.keys(materialMap).length} 个材质`);
  return materialMap;
}

// ========== BIP 文件解析 ==========
export function parseBipFile(bipText) {
  const shaders = {};
  const materials = {};

  const nullIdx = bipText.indexOf('\0');
  const textSection = nullIdx >= 0 ? bipText.substring(0, nullIdx) : bipText;

  const shaderRegex = /#define\s+shader\s+(\d+)\s+(\w+)\s*\{([^}]+)\}/g;
  let match;
  while ((match = shaderRegex.exec(textSection)) !== null) {
    const shaderId = match[1];
    const shaderType = match[2];
    const propsText = match[3];
    const props = { type: shaderType };

    const propExtract = (name, text) => {
      const r = new RegExp(`"${name}"\\s+([\\d.]+)\\s+([\\d.]+)\\s+([\\d.]+)`);
      const m = text.match(r);
      return m ? { r: parseFloat(m[1]), g: parseFloat(m[2]), b: parseFloat(m[3]) } : null;
    };
    const propSingle = (name, text) => {
      const r = new RegExp(`"${name}"\\s+([\\d.]+)`);
      const m = text.match(r);
      return m ? parseFloat(m[1]) : null;
    };
    const propBool = (name, text) => {
      const r = new RegExp(`"${name}"\\s+(on|off)`);
      const m = text.match(r);
      return m ? m[1] === 'on' : null;
    };

    if (shaderType === 'lux_advanced') {
      const diffuse = propExtract('diffuse', propsText);
      const specular = propExtract('specular', propsText);
      const ambient = propExtract('ambient', propsText);
      const roughness = propSingle('roughness', propsText);
      const ior = propSingle('ior', propsText);
      const alpha = propSingle('alpha', propsText);
      const glossy = propBool('glossy', propsText);
      const fresnel = propBool('fresnel', propsText);
      if (diffuse) props.diffuse = diffuse;
      if (specular) props.specular = specular;
      if (ambient) props.ambient = ambient;
      if (roughness !== null) props.roughness = roughness;
      if (ior !== null) props.ior = ior;
      if (alpha !== null) props.alpha = alpha;
      if (glossy !== null) props.glossy = glossy;
      if (fresnel !== null) props.fresnel = fresnel;
    } else if (shaderType === 'lux_metal') {
      const color = propExtract('color', propsText);
      const roughness = propSingle('roughness', propsText);
      const alpha = propSingle('alpha', propsText);
      if (color) props.color = color;
      if (roughness !== null) props.roughness = roughness;
      if (alpha !== null) props.alpha = alpha;
    } else if (shaderType === 'metallic_paint') {
      const base = propExtract('base', propsText);
      const metal = propExtract('metal', propsText);
      const clearcoat = propExtract('clearcoat', propsText);
      const roughness = propSingle('roughness', propsText);
      const metalRoughness = propSingle('metal_roughness', propsText);
      const metalCoverage = propSingle('metal_coverage', propsText);
      const ior = propSingle('ior', propsText);
      const alpha = propSingle('alpha', propsText);
      if (base) props.base = base;
      if (metal) props.metal = metal;
      if (clearcoat) props.clearcoat = clearcoat;
      if (roughness !== null) props.roughness = roughness;
      if (metalRoughness !== null) props.metalRoughness = metalRoughness;
      if (metalCoverage !== null) props.metalCoverage = metalCoverage;
      if (ior !== null) props.ior = ior;
      if (alpha !== null) props.alpha = alpha;
    } else {
      const diffuse = propExtract('diffuse', propsText);
      const color = propExtract('color', propsText);
      const specular = propExtract('specular', propsText);
      const roughness = propSingle('roughness', propsText);
      const ior = propSingle('ior', propsText);
      const alpha = propSingle('alpha', propsText);
      const glossy = propBool('glossy', propsText);
      if (diffuse) props.diffuse = diffuse;
      if (color) props.color = color;
      if (specular) props.specular = specular;
      if (roughness !== null) props.roughness = roughness;
      if (ior !== null) props.ior = ior;
      if (alpha !== null) props.alpha = alpha;
      if (glossy !== null) props.glossy = glossy;
    }

    shaders[shaderId] = props;
    console.log(`📦 BIP着色器 #${shaderId} (${shaderType}):`, props);
  }

  const materialRegex = /#define\s+material\s+"([^"]+)"\s*\{[^}]*surface\s+(\d+)/g;
  while ((match = materialRegex.exec(textSection)) !== null) {
    const matName = match[1];
    const shaderId = match[2];
    materials[matName] = shaderId;
    console.log(`📦 BIP材质 "${matName}" -> 着色器 #${shaderId}`);
  }

  const materialProps = {};
  for (const [matName, shaderId] of Object.entries(materials)) {
    if (shaders[shaderId]) materialProps[matName] = shaders[shaderId];
  }

  const shaderList = Object.entries(shaders).map(([id, props]) => ({ id, ...props }));
  console.log(`✅ BIP解析完成，找到 ${shaderList.length} 个着色器，${Object.keys(materials).length} 个材质`);
  return { shaders, materials, materialProps, shaderList };
}

// 将BIP材质属性合并到MTL材质映射中
export function mergeBipIntoMtl(materialMap, bipData) {
  if (!bipData || !bipData.shaderList.length) return materialMap;

  const mtlNames = Object.keys(materialMap);
  const shaderList = bipData.shaderList;

  mtlNames.forEach((mtlName, index) => {
    if (index < shaderList.length) {
      const shader = shaderList[index];
      const matDef = materialMap[mtlName];

      if (shader.specular) {
        matDef.specular = new THREE.Color(shader.specular.r, shader.specular.g, shader.specular.b);
      }
      if (shader.type === 'lux_metal' && shader.color) {
        matDef.specular = new THREE.Color(shader.color.r, shader.color.g, shader.color.b);
        matDef.shininess = 150;
      }
      if (shader.type === 'metallic_paint' && shader.metal) {
        matDef.specular = new THREE.Color(shader.metal.r, shader.metal.g, shader.metal.b);
        matDef.shininess = 120;
      }
      if (shader.roughness !== null && shader.roughness !== undefined) {
        matDef.shininess = Math.max(5, Math.min(200, Math.round(200 * (1 - shader.roughness))));
      }
      if (shader.glossy === false) {
        matDef.shininess = Math.min(matDef.shininess, 10);
      }
      if (shader.alpha !== null && shader.alpha !== undefined && shader.alpha < 1.0) {
        matDef.opacity = shader.alpha;
        matDef.transparent = true;
      }
      if (shader.ior !== null && shader.ior !== undefined) {
        matDef.ior = shader.ior;
      }
      matDef.bipShaderType = shader.type;

      console.log(`🔗 BIP补充MTL材质 "${mtlName}": specular=(${matDef.specular.r.toFixed(2)},${matDef.specular.g.toFixed(2)},${matDef.specular.b.toFixed(2)}), shininess=${matDef.shininess}, type=${shader.type}`);
    }
  });

  return materialMap;
}

// ========== 自动旋转状态（由 app.js 管理，此处提供接口） ==========
let _isAutoRotating = false;
let _stopAutoRotateCallback = null;

export function setIsAutoRotating(val) { _isAutoRotating = val; }
export function getIsAutoRotating() { return _isAutoRotating; }
export function setStopAutoRotateCallback(cb) { _stopAutoRotateCallback = cb; }

function stopAutoRotateIfActive() {
  if (_isAutoRotating && _stopAutoRotateCallback) {
    _stopAutoRotateCallback();
  }
}

// ========== 加载 OBJ 文件 ==========
function loadObjFile(url, materialMap, ext) {
  console.log(`🔄 加载OBJ文件: ${url}`);
  updateLoadingDetail('正在加载OBJ文件...');

  const objLoader = new OBJLoader();
  objLoader.load(
    url,
    (object) => {
      console.log('✅ OBJ文件加载成功');
      processLoadedObject(object, url, materialMap, ext);
    },
    (progress) => {
      if (progress.lengthComputable) {
        const percent = Math.round((progress.loaded / progress.total) * 100);
        updateLoadingDetail(`OBJ加载进度: ${percent}%`);
        if (percent % 10 === 0) console.log(`📥 OBJ加载进度: ${percent}%`);
      }
    },
    (error) => {
      console.error('❌ OBJ加载失败:', error);
      hideLoading();
      isLoadingModel = false;
      alert(`OBJ加载失败：${url}\n${error.message}`);
    }
  );
}

function loadObjWithDefaultMaterial(url, ext) {
  updateLoadingDetail('使用默认材质加载...');
  const materialMap = { default: {
    color: new THREE.Color(0xdddddd),
    specular: new THREE.Color(0x111111),
    shininess: 30,
    opacity: 1.0,
    transparent: false
  }};
  console.log('⚠️ 使用默认浅灰色材质');
  loadObjFile(url, materialMap, ext);
}

// ========== 加载 STL 文件 ==========
function loadStlModel(url, ext) {
  console.log(`🔄 加载STL文件: ${url}`);
  updateLoadingDetail('正在加载STL文件...');

  const stlLoader = new STLLoader();
  stlLoader.load(
    url,
    (geometry) => {
      console.log('✅ STL文件加载成功');
      const material = new THREE.MeshPhongMaterial({
        color: 0xdddddd,
        specular: 0x111111,
        shininess: 30,
        side: THREE.DoubleSide,
        reflectivity: 0.3
      });
      const mesh = new THREE.Mesh(geometry, material);
      processLoadedObject(mesh, url, null, ext);
    },
    (progress) => {
      if (progress.lengthComputable) {
        const percent = Math.round((progress.loaded / progress.total) * 100);
        if (percent % 10 === 0) console.log(`📥 STL加载进度: ${percent}%`);
      }
    },
    (error) => {
      console.error('❌ STL加载失败:', error);
      hideLoading();
      isLoadingModel = false;
      alert(`STL加载失败：${url}\n${error.message}`);
    }
  );
}

// ========== 加载 MTL + OBJ ==========
function loadMtlAndObj(mtlUrl, objUrl, ext, bipTextFromUpload = null) {
  console.log(`📥 加载MTL文件: ${mtlUrl}`);
  updateLoadingDetail('正在加载材质文件...');

  const mtlPromise = fetch(mtlUrl).then(res => {
    if (res.ok) return res.text();
    throw new Error(`MTL文件加载失败: ${res.status} ${res.statusText}`);
  });

  let bipPromise;
  if (bipTextFromUpload) {
    bipPromise = Promise.resolve(bipTextFromUpload);
  } else {
    const bipUrl = mtlUrl.replace(/\.mtl$/i, '.bip');
    console.log(`🔍 尝试查找BIP文件: ${bipUrl}`);
    bipPromise = fetch(bipUrl).then(res => {
      if (res.ok) return res.text();
      return null;
    }).catch(() => null);
  }

  Promise.all([mtlPromise, bipPromise])
    .then(([mtlText, bipText]) => {
      updateLoadingDetail('正在解析材质...');
      const materialMap = parseMtlFile(mtlText, mtlUrl);

      if (bipText) {
        console.log('📦 发现BIP文件，解析KeyShot材质信息...');
        const bipData = parseBipFile(bipText);
        mergeBipIntoMtl(materialMap, bipData);
      }

      loadObjFile(objUrl, materialMap, ext);
    })
    .catch(e => {
      console.warn('⚠️ MTL加载失败，使用默认材质:', e);
      loadObjWithDefaultMaterial(objUrl, ext);
    });
}

// ========== 主加载函数 ==========
export function loadModel(url, forcedExt = null, mtlUrl = null, mtlFile = null, bipText = null, displayName = null) {
  const modelId = url;
  if (currentModelId === modelId && modelGroup.children.length > 0) {
    console.log('⏭️ 模型已加载，跳过重复加载');
    return;
  }

  if (isLoadingModel) {
    console.log('⏳ 正在加载中，请稍候...');
    return;
  }
  isLoadingModel = true;

  currentModelName = displayName || url.split('/').pop();

  stopAutoRotateIfActive();
  disposeModel();

  registerBlobUrl(url);
  if (mtlUrl) registerBlobUrl(mtlUrl);

  showLoading('准备加载模型...');

  let ext;
  if (forcedExt) {
    ext = forcedExt;
  } else if (url.startsWith('blob:')) {
    let fileObj = null;
    for (let [key, value] of fileCache) {
      if (url.includes(value.name)) {
        fileObj = value;
        break;
      }
    }
    if (fileObj) {
      ext = fileObj.ext;
    } else {
      hideLoading();
      isLoadingModel = false;
      alert('无法确定文件类型！');
      return;
    }
  } else {
    ext = getFileExtension(url);
  }

  if (ext === 'obj') {
    let finalMtlUrl = mtlUrl;
    if (!finalMtlUrl && !url.startsWith('blob:')) {
      finalMtlUrl = url.replace(/\.obj$/i, '.mtl');
    }

    console.log(`🔍 OBJ文件: ${url}`);
    console.log(`🔍 MTL文件: ${finalMtlUrl || '未提供'}`);
    console.log(`🔍 BIP数据: ${bipText ? '有' : '无'}`);

    if (finalMtlUrl) {
      loadMtlAndObj(finalMtlUrl, url, ext, bipText);
    } else if (bipText) {
      console.log('📦 无MTL，使用BIP文件创建材质');
      const bipData = parseBipFile(bipText);
      const materialMap = {};
      bipData.shaderList.forEach((shader, index) => {
        const matName = `MTL${index}`;
        const diffuse = shader.diffuse || shader.color || shader.base || { r: 0.87, g: 0.87, b: 0.87 };
        const specular = shader.specular || (shader.type === 'lux_metal' ? shader.color : null) || { r: 0.11, g: 0.11, b: 0.11 };
        const shininess = shader.roughness !== null && shader.roughness !== undefined
          ? Math.max(5, Math.min(200, Math.round(200 * (1 - shader.roughness))))
          : (shader.type === 'lux_metal' ? 150 : 30);
        materialMap[matName] = {
          color: new THREE.Color(diffuse.r, diffuse.g, diffuse.b),
          specular: new THREE.Color(specular.r, specular.g, specular.b),
          shininess: shininess,
          opacity: shader.alpha !== null && shader.alpha !== undefined ? shader.alpha : 1.0,
          transparent: shader.alpha !== null && shader.alpha !== undefined ? shader.alpha < 1.0 : false
        };
      });
      loadObjFile(url, materialMap, ext);
    } else {
      console.warn('⚠️ 未提供MTL文件，使用默认浅灰色材质');
      loadObjWithDefaultMaterial(url, ext);
    }
  } else if (ext === 'stl') {
    loadStlModel(url, ext);
  } else {
    hideLoading();
    isLoadingModel = false;
    alert('仅支持 .obj 或 .stl 格式！');
    return;
  }
}

// ========== 处理已加载对象 ==========
function processLoadedObject(object, url, materialMap, ext = null) {
  stopAutoRotateIfActive();
  updateLoadingDetail('正在处理模型数据...');

  // 清除残留的线框覆盖层
  scene.traverse(child => {
    if (child.userData && child.userData.isWireframeOverlay) {
      if (child.parent) child.parent.remove(child);
    }
  });

  // 居中处理
  const box = new THREE.Box3().setFromObject(object);
  const center = box.getCenter(new THREE.Vector3());
  object.position.x -= center.x;
  object.position.y -= center.y;
  object.position.z -= center.z;

  modelGroup.add(object);
  modelGroup.position.set(0, 0, 0);
  scene.add(modelGroup);

  object.userData = object.userData || {};
  object.userData.url = url;

  const fileExt = ext || getFileExtension(url);
  const originalMaterials = getOriginalMaterials();

  if (fileExt === 'obj' && materialMap) {
    object.traverse(child => {
      if (child.isMesh) {
        if (Array.isArray(child.material)) {
          const newMaterials = child.material.map((mat) => {
            const mtlName = mat.name || 'DEFAULT_MTL';
            const matDef = materialMap[mtlName] || materialMap['DEFAULT_MTL'] || {
              color: new THREE.Color(0xdddddd),
              specular: new THREE.Color(0x111111),
              shininess: 30,
              opacity: 1.0,
              transparent: false
            };
            return new THREE.MeshPhongMaterial({
              color: matDef.color,
              specular: matDef.specular,
              shininess: matDef.shininess,
              opacity: matDef.opacity,
              transparent: matDef.transparent,
              side: THREE.DoubleSide,
              reflectivity: 0.3
            });
          });
          child.material = newMaterials;
        } else {
          const mtlName = child.material.name || 'DEFAULT_MTL';
          const matDef = materialMap[mtlName] || materialMap['DEFAULT_MTL'] || {
            color: new THREE.Color(0xdddddd),
            specular: new THREE.Color(0x111111),
            shininess: 30,
            opacity: 1.0,
            transparent: false
          };
          child.material = new THREE.MeshPhongMaterial({
            color: matDef.color,
            specular: matDef.specular,
            shininess: matDef.shininess,
            opacity: matDef.opacity,
            transparent: matDef.transparent,
            side: THREE.DoubleSide,
            reflectivity: 0.3
          });
        }
        applyRenderMode(child, getCurrentRenderMode());
      }
    });
  } else if (fileExt === 'stl') {
    object.traverse(o => {
      if (o.isMesh) applyRenderMode(o, getCurrentRenderMode());
    });
  }

  adjustCameraToFitObject(object);

  if (fileExt === 'obj') {
    console.log(`✅ OBJ模型加载完成 | 材质数量: ${Object.keys(materialMap || {}).length}`);
  } else if (fileExt === 'stl') {
    console.log('✅ STL模型加载完成');
  }

  currentModelId = url;
  isLoadingModel = false;
  hideLoading();
  updateModelButtonHighlight(url);
}

// ========== 调整相机以适应对象 ==========
export function adjustCameraToFitObject(object) {
  const box = new THREE.Box3().setFromObject(object);
  const size = Math.max(
    box.max.x - box.min.x,
    box.max.y - box.min.y,
    box.max.z - box.min.z
  ) || 1;

  const activeCam = getActiveCamera();

  if (activeCam === perspectiveCamera) {
    const fov = perspectiveCamera.fov * (Math.PI / 180);
    let cameraZ = Math.abs(size / 2 / Math.tan(fov / 2)) * 1.8;
    perspectiveCamera.position.set(0, 0, cameraZ);
    perspectiveCamera.far = Math.max(cameraZ * 10, 10000);
    perspectiveCamera.updateProjectionMatrix();
  } else {
    const aspect = window.innerWidth / window.innerHeight;
    orthographicCamera.left = -size * aspect;
    orthographicCamera.right = size * aspect;
    orthographicCamera.top = size;
    orthographicCamera.bottom = -size;
    orthographicCamera.far = Math.max(size * 10, 10000);
    orthographicCamera.zoom = 1;
    orthographicCamera.updateProjectionMatrix();
    orthographicCamera.position.set(0, 0, size * 1.8);
    orthographicCamera.lookAt(0, 0, 0);
  }

  controls.target.set(0, 0, 0);
  controls.update();
}

// ========== 文件选择处理 ==========
export function handleFileSelect(event) {
  const files = event.target.files;
  if (files.length === 0) return;

  const modelFiles = [];
  const mtlFiles = new Map();
  const bipFiles = new Map();

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    const fileName = file.name;
    const fileExtension = fileName.split('.').pop().toLowerCase();
    const baseName = fileName.replace(/\.[^/.]+$/, "");

    if (fileExtension === 'obj' || fileExtension === 'stl') {
      modelFiles.push(file);
    } else if (fileExtension === 'mtl') {
      mtlFiles.set(baseName, file);
    } else if (fileExtension === 'bip') {
      bipFiles.set(baseName, file);
    }
  }

  if (modelFiles.length === 0) {
    alert('请至少选择一个 .obj 或 .stl 文件！');
    return;
  }

  modelFiles.forEach(modelFile => {
    const fileName = modelFile.name;
    const fileExtension = fileName.split('.').pop().toLowerCase();
    const baseName = fileName.replace(/\.[^/.]+$/, "");

    const fileId = 'file_' + Date.now() + '_' + fileName;
    const mtlFile = mtlFiles.get(baseName);
    const bipFile = bipFiles.get(baseName);
    const fileData = {
      file: modelFile,
      name: fileName,
      ext: fileExtension,
      mtlFile: mtlFile || null,
      bipFile: bipFile || null
    };

    fileCache.set(fileId, fileData);
    addModelButton(fileName, fileId, fileExtension);
    loadModelFromLocalFile(fileId);
  });

  event.target.value = '';
}

export function loadModelFromLocalFile(fileId) {
  const fileObj = fileCache.get(fileId);
  if (fileObj) {
    const tempUrl = URL.createObjectURL(fileObj.file);
    let mtlUrl = null;

    if (fileObj.mtlFile) {
      mtlUrl = URL.createObjectURL(fileObj.mtlFile);
      console.log(`✅ 找到对应的MTL文件: ${fileObj.mtlFile.name}`);
    } else {
      console.log(`⚠️ 未找到对应的MTL文件，将使用默认浅灰色材质`);
    }

    if (fileObj.bipFile) {
      console.log(`📦 找到对应的BIP文件: ${fileObj.bipFile.name}`);
      const bipReader = new FileReader();
      bipReader.onload = function(e) {
        loadModel(tempUrl, fileObj.ext, mtlUrl, fileObj.mtlFile, e.target.result, fileObj.name);
      };
      bipReader.readAsText(fileObj.bipFile);
    } else {
      loadModel(tempUrl, fileObj.ext, mtlUrl, fileObj.mtlFile, null, fileObj.name);
    }
  }
}

export function addModelButton(fileName, fileId, fileExt) {
  const modelList = document.getElementById('model-list');

  const existingButtons = modelList.querySelectorAll('.dynamic-model-btn');
  for (let i = 0; i < existingButtons.length; i++) {
    if (existingButtons[i].dataset.filename === fileName) return;
  }

  const newButton = document.createElement('button');
  newButton.textContent = fileName;
  newButton.className = 'dynamic-model-btn';
  newButton.dataset.filename = fileName;
  newButton.dataset.fileid = fileId;
  newButton.dataset.ext = fileExt;
  newButton.onclick = function() {
    loadModelFromLocalFile(fileId);
  };

  const importButton = Array.from(modelList.children).find(child =>
    child.tagName === 'BUTTON' && child.textContent === '+ 导入模型（可多选OBJ+MTL+BIP）'
  );

  if (importButton) {
    modelList.insertBefore(newButton, importButton);
  } else {
    modelList.appendChild(newButton);
  }
}
