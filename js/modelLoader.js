import * as THREE from 'three';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import {
  scene, modelGroup, renderer, controls,
  perspectiveCamera, orthographicCamera,
  getActiveCamera, getEnvMap,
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

// ========== 加载 GLTF/GLB 文件 ==========
function loadGltfModel(url, ext, bipTextFromUpload = null) {
  console.log(`🔄 加载GLTF文件: ${url}`);
  updateLoadingDetail('正在加载GLTF文件...');

  // 尝试自动查找 BIP 文件
  let bipPromise;
  if (bipTextFromUpload) {
    bipPromise = Promise.resolve(bipTextFromUpload);
  } else if (!url.startsWith('blob:')) {
    const bipUrl = url.replace(/\.(gltf|glb)$/i, '.bip');
    console.log(`🔍 尝试查找BIP文件: ${bipUrl}`);
    bipPromise = fetch(bipUrl).then(res => {
      if (res.ok) return res.text();
      return null;
    }).catch(() => null);
  } else {
    bipPromise = Promise.resolve(null);
  }

  bipPromise.then(bipText => {
    let bipData = null;
    if (bipText) {
      console.log('📦 发现BIP文件，解析KeyShot材质信息...');
      bipData = parseBipFile(bipText);
    }

    const gltfLoader = new GLTFLoader();
    gltfLoader.load(
      url,
      (gltf) => {
        console.log('✅ GLTF文件加载成功');
        const object = gltf.scene;
        processLoadedObject(object, url, bipData, ext);
      },
      (progress) => {
        if (progress.lengthComputable) {
          const percent = Math.round((progress.loaded / progress.total) * 100);
          updateLoadingDetail(`GLTF加载进度: ${percent}%`);
          if (percent % 10 === 0) console.log(`📥 GLTF加载进度: ${percent}%`);
        }
      },
      (error) => {
        console.error('❌ GLTF加载失败:', error);
        hideLoading();
        isLoadingModel = false;
        alert(`GLTF加载失败：${url}\n${error.message || error}`);
      }
    );
  });
}

// 将 BIP shader 数据转换为 MeshStandardMaterial (PBR)
function createPbrMaterialFromBipShader(shader) {
  const diffuse = shader.diffuse || shader.color || shader.base || { r: 0.87, g: 0.87, b: 0.87 };
  const specular = shader.specular || { r: 0.04, g: 0.04, b: 0.04 };
  const roughness = shader.roughness !== null && shader.roughness !== undefined ? shader.roughness : 0.5;
  const alpha = shader.alpha !== null && shader.alpha !== undefined ? shader.alpha : 1.0;

  // 根据 BIP shader 类型推导 PBR 参数
  let metalness = 0.0;
  let pbrRoughness = roughness;
  let baseColor = new THREE.Color(diffuse.r, diffuse.g, diffuse.b);
  let clearcoat = 0.0;
  let clearcoatRoughness = 0.1;

  if (shader.type === 'lux_metal') {
    // 金属材质：高金属度，颜色来自金属色
    metalness = 1.0;
    const metalColor = shader.color || specular;
    baseColor = new THREE.Color(metalColor.r, metalColor.g, metalColor.b);
    pbrRoughness = Math.max(0.05, roughness);
  } else if (shader.type === 'metallic_paint') {
    // 金属漆：中等金属度，有 clearcoat
    metalness = shader.metalCoverage !== null && shader.metalCoverage !== undefined ? shader.metalCoverage : 0.5;
    if (shader.base) baseColor = new THREE.Color(shader.base.r, shader.base.g, shader.base.b);
    clearcoat = 1.0;
    clearcoatRoughness = shader.metalRoughness !== null && shader.metalRoughness !== undefined
      ? shader.metalRoughness : 0.1;
    pbrRoughness = Math.max(0.1, roughness);
  } else if (shader.type === 'lux_advanced') {
    // 高级材质：使用 diffuse 作为基础色
    if (shader.fresnel) {
      metalness = 0.3;
    }
    pbrRoughness = Math.max(0.05, roughness);
  } else {
    // 默认/塑料类：非金属
    metalness = 0.0;
    pbrRoughness = Math.max(0.1, roughness);
  }

  if (shader.glossy === false) {
    pbrRoughness = Math.max(pbrRoughness, 0.8);
  }

  // 优先使用 MeshPhysicalMaterial（支持 clearcoat），否则 Standard
  let material;
  const envMap = getEnvMap();

  if (clearcoat > 0) {
    material = new THREE.MeshPhysicalMaterial({
      color: baseColor,
      metalness: metalness,
      roughness: pbrRoughness,
      clearcoat: clearcoat,
      clearcoatRoughness: clearcoatRoughness,
      opacity: alpha,
      transparent: alpha < 1.0,
      side: THREE.DoubleSide,
      envMap: envMap,
      envMapIntensity: 1.0,
    });
  } else {
    material = new THREE.MeshStandardMaterial({
      color: baseColor,
      metalness: metalness,
      roughness: pbrRoughness,
      opacity: alpha,
      transparent: alpha < 1.0,
      side: THREE.DoubleSide,
      envMap: envMap,
      envMapIntensity: 1.0,
    });
  }

  return material;
}

// GLTF 模型性能优化：合并同材质网格
function optimizeGltfModel(object) {
  const meshGroups = new Map(); // 按 material 分组
  let totalMeshes = 0;
  let totalVertices = 0;

  // 收集所有 Mesh
  object.traverse(child => {
    if (child.isMesh) {
      totalMeshes++;
      const geo = child.geometry;
      if (geo.index) totalVertices += geo.index.count / 3;
      else if (geo.attributes.position) totalVertices += geo.attributes.position.count / 3;

      // 按材质 UUID 分组合并
      const matKey = Array.isArray(child.material)
        ? child.material.map(m => m.uuid).join('|')
        : child.material.uuid;

      if (!meshGroups.has(matKey)) {
        meshGroups.set(matKey, { material: child.material, meshes: [] });
      }
      meshGroups.get(matKey).meshes.push(child);
    }
  });

  console.log(`📊 GLTF优化前: ${totalMeshes} 个Mesh, ${meshGroups.size} 种材质`);

  // 对每种材质合并几何体
  const mergedObjects = [];
  for (const [matKey, group] of meshGroups) {
    if (group.meshes.length <= 1) {
      // 单个 mesh 不需要合并，直接保留
      mergedObjects.push(group.meshes[0]);
      continue;
    }

    const geometries = [];
    let hasAnyTransform = false;

    for (const mesh of group.meshes) {
      // 考虑 mesh 的世界变换
      mesh.updateMatrixWorld(true);
      const geo = mesh.geometry.clone();
      if (!geo.attributes.normal) {
        geo.computeVertexNormals();
      }
      geo.applyMatrix4(mesh.matrixWorld);
      geometries.push(geo);
      if (!mesh.matrixWorld.equals(new THREE.Matrix4())) {
        hasAnyTransform = true;
      }
    }

    try {
      const mergedGeo = THREE.BufferGeometryUtils
        ? THREE.BufferGeometryUtils.mergeGeometries(geometries)
        : mergeBufferGeometries(geometries);

      if (mergedGeo) {
        const mergedMesh = new THREE.Mesh(mergedGeo, group.material);
        mergedMesh.userData.isMerged = true;
        mergedObjects.push(mergedMesh);

        // 清理原始几何体
        geometries.forEach(g => g.dispose());
      } else {
        // 合并失败，保留原始 mesh
        mergedObjects.push(...group.meshes);
      }
    } catch (e) {
      console.warn('⚠️ 几何体合并失败，保留原始Mesh:', e);
      mergedObjects.push(...group.meshes);
    }
  }

  // 如果有合并操作，重建对象层级
  if (mergedObjects.length < totalMeshes) {
    // 保留原始对象的 userData 和 name
    const newGroup = new THREE.Group();
    newGroup.name = object.name;
    newGroup.userData = object.userData;

    for (const mesh of mergedObjects) {
      // 如果 mesh 已有 parent，先移除
      if (mesh.parent) mesh.parent.remove(mesh);
      newGroup.add(mesh);
    }

    console.log(`✅ GLTF优化后: ${mergedObjects.length} 个Mesh (原${totalMeshes})`);
    return newGroup;
  }

  return object;
}

// 简易几何体合并（不依赖 BufferGeometryUtils）
function mergeBufferGeometries(geometries) {
  if (geometries.length === 0) return null;

  // 计算总顶点数和索引数
  let totalVertices = 0;
  let totalIndices = 0;
  let hasIndex = false;

  for (const geo of geometries) {
    const posAttr = geo.attributes.position;
    if (!posAttr) continue;
    totalVertices += posAttr.count;
    if (geo.index) {
      hasIndex = true;
      totalIndices += geo.index.count;
    }
  }

  if (totalVertices === 0) return null;

  // 合并 position
  const positions = new Float32Array(totalVertices * 3);
  const normals = geometries[0].attributes.normal ? new Float32Array(totalVertices * 3) : null;
  let vertexOffset = 0;

  for (const geo of geometries) {
    const posAttr = geo.attributes.position;
    if (!posAttr) continue;

    positions.set(new Float32Array(posAttr.array), vertexOffset * 3);

    if (normals && geo.attributes.normal) {
      normals.set(new Float32Array(geo.attributes.normal.array), vertexOffset * 3);
    }

    vertexOffset += posAttr.count;
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  if (normals) merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));

  // 合并索引
  if (hasIndex) {
    const indices = new Uint32Array(totalIndices > 0 ? totalIndices : totalVertices);
    let idxOffset = 0;
    let vOffset = 0;

    for (const geo of geometries) {
      const posAttr = geo.attributes.position;
      if (!posAttr) continue;

      if (geo.index) {
        const srcIndices = geo.index.array;
        for (let i = 0; i < srcIndices.length; i++) {
          indices[idxOffset++] = srcIndices[i] + vOffset;
        }
      } else {
        for (let i = 0; i < posAttr.count; i++) {
          indices[idxOffset++] = vOffset + i;
        }
      }
      vOffset += posAttr.count;
    }

    merged.setIndex(new THREE.BufferAttribute(indices.slice(0, idxOffset), 1));
  }

  return merged;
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
  } else if (ext === 'gltf' || ext === 'glb') {
    loadGltfModel(url, ext, bipText);
  } else {
    hideLoading();
    isLoadingModel = false;
    alert('仅支持 .obj、.stl、.gltf 或 .glb 格式！');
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
  } else if (fileExt === 'gltf' || fileExt === 'glb') {
    const envMap = getEnvMap();

    // 如果有 BIP 数据，用 BIP 材质替换 GLTF 默认材质
    if (materialMap && materialMap.shaderList && materialMap.shaderList.length > 0) {
      console.log(`🎨 使用BIP材质替换GLTF默认材质 (${materialMap.shaderList.length} 个着色器)`);

      // 收集所有 mesh，按顺序分配 BIP shader
      const meshList = [];
      object.traverse(child => { if (child.isMesh) meshList.push(child); });

      meshList.forEach((child, meshIndex) => {
        // 尝试按材质名称匹配 BIP shader，否则按索引
        let shader = null;

        if (child.material && child.material.name && materialMap.materialProps) {
          shader = materialMap.materialProps[child.material.name];
        }

        if (!shader) {
          // 按索引匹配
          const shaderIndex = meshIndex % materialMap.shaderList.length;
          shader = materialMap.shaderList[shaderIndex];
        }

        if (shader) {
          const newMat = createPbrMaterialFromBipShader(shader);
          child.material = newMat;
        } else {
          // 无 BIP 匹配，为默认材质添加环境贴图
          if (Array.isArray(child.material)) {
            child.material.forEach(m => {
              m.side = THREE.DoubleSide;
              if (!m.envMap) m.envMap = envMap;
            });
          } else if (child.material) {
            child.material.side = THREE.DoubleSide;
            if (!child.material.envMap) child.material.envMap = envMap;
          }
        }
        applyRenderMode(child, getCurrentRenderMode());
      });
    } else {
      // 无 BIP 数据，保留 GLTF 原始 PBR 材质，补充环境贴图
      object.traverse(child => {
        if (child.isMesh) {
          if (Array.isArray(child.material)) {
            child.material.forEach(m => {
              m.side = THREE.DoubleSide;
              if (!m.envMap) m.envMap = envMap;
              m.envMapIntensity = 0.8;
            });
          } else if (child.material) {
            child.material.side = THREE.DoubleSide;
            if (!child.material.envMap) child.material.envMap = envMap;
            child.material.envMapIntensity = 0.8;
          }
          applyRenderMode(child, getCurrentRenderMode());
        }
      });
    }

    // 性能优化：合并同材质网格
    updateLoadingDetail('正在优化模型几何体...');
    const optimizedObject = optimizeGltfModel(object);
    if (optimizedObject !== object) {
      modelGroup.remove(object);
      // 重新居中
      const optBox = new THREE.Box3().setFromObject(optimizedObject);
      const optCenter = optBox.getCenter(new THREE.Vector3());
      optimizedObject.position.x -= optCenter.x;
      optimizedObject.position.y -= optCenter.y;
      optimizedObject.position.z -= optCenter.z;
      modelGroup.add(optimizedObject);
    }
  }

  adjustCameraToFitObject(object);

  if (fileExt === 'obj') {
    console.log(`✅ OBJ模型加载完成 | 材质数量: ${Object.keys(materialMap || {}).length}`);
  } else if (fileExt === 'stl') {
    console.log('✅ STL模型加载完成');
  } else if (fileExt === 'gltf' || fileExt === 'glb') {
    console.log('✅ GLTF模型加载完成');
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

    if (fileExtension === 'obj' || fileExtension === 'stl' || fileExtension === 'gltf' || fileExtension === 'glb') {
      modelFiles.push(file);
    } else if (fileExtension === 'mtl') {
      mtlFiles.set(baseName, file);
    } else if (fileExtension === 'bip') {
      bipFiles.set(baseName, file);
    }
  }

  if (modelFiles.length === 0) {
    alert('请至少选择一个 .obj、.stl、.gltf 或 .glb 文件！');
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
      console.log(`⚠️ 未找到对应的MTL文件，将使用默认材质`);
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

  const wrapper = document.createElement('div');
  wrapper.className = 'model-btn-wrapper';
  wrapper.dataset.fileid = fileId;

  const newButton = document.createElement('button');
  newButton.textContent = fileName;
  newButton.className = 'dynamic-model-btn';
  newButton.dataset.filename = fileName;
  newButton.dataset.fileid = fileId;
  newButton.dataset.ext = fileExt;
  newButton.onclick = function() {
    loadModelFromLocalFile(fileId);
  };

  const deleteBtn = document.createElement('span');
  deleteBtn.className = 'model-btn-delete';
  deleteBtn.textContent = '×';
  deleteBtn.title = '删除此模型';
  deleteBtn.onclick = function(e) {
    e.stopPropagation();
    removeModelButton(fileId, fileName);
  };

  wrapper.appendChild(newButton);
  wrapper.appendChild(deleteBtn);

  const importButton = Array.from(modelList.children).find(child =>
    child.tagName === 'BUTTON' && child.textContent === '+ 导入模型（OBJ/STL/GLTF+MTL+BIP）'
  );

  if (importButton) {
    modelList.insertBefore(wrapper, importButton);
  } else {
    modelList.appendChild(wrapper);
  }
}

export function removeModelButton(fileId, fileName) {
  const modelList = document.getElementById('model-list');
  const wrapper = modelList.querySelector(`.model-btn-wrapper[data-fileid="${fileId}"]`);
  if (wrapper) {
    wrapper.remove();
  }
  // 清理 fileCache
  if (fileCache.has(fileId)) {
    fileCache.delete(fileId);
    console.log(`🗑️ 已从列表移除: ${fileName}`);
  }
}
