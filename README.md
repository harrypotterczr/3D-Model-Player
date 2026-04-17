# 3D 模型查看器 v1.0

基于 Three.js 的轻量级 3D 模型在线查看工具，支持 OBJ 格式加载与交互式展示。

## 快速开始

1. 双击 `start_server.bat` 启动本地 HTTP 服务器（端口 8000）
2. 浏览器自动打开 `http://localhost:8000/3D模型查看器.html`
3. 页面默认加载 `model1.obj`

> 也可手动执行：`python -m http.server 8000`

## 支持的文件格式

| 格式 | 说明 | 配套文件 |
|------|------|---------|
| **OBJ** | 3D 模型几何数据 | 可搭配 MTL（材质）+ BIP（KeyShot 着色器补充） |
| **STL** | 3D 模型几何数据 | 无材质支持，使用默认浅灰色 |
| **MTL** | OBJ 材质定义文件 | 解析 Kd/Ks/Ns/d/Tr 属性 |
| **BIP** | KeyShot 场景文件 | 从文本段提取着色器定义，作为 MTL 的补充 |

### 文件导入

- 点击「+ 导入模型」按钮，可多选 OBJ + MTL + BIP 文件
- 系统按文件基名自动匹配三件套（如 `机架.obj` + `机架.mtl` + `机架.bip`）

### MTL 解析属性

`Kd`（漫反射颜色）、`Ks`（高光颜色）、`Ns`（高光指数）、`d`（不透明度）、`Tr`（透明度）

### BIP 着色器类型

`lux_advanced`（通用高级）、`lux_metal`（金属）、`metallic_paint`（金属漆）及通用类型

## 功能一览

### 模型控制

| 功能 | 说明 |
|------|------|
| 鼠标左键拖拽 | 旋转模型 |
| 鼠标右键拖拽 | 平移视角 |
| 滚轮 | 缩放 |
| 自动旋转 | 三态循环：左转 → 右转 → 停止 |
| 旋转速度 | 滑条调节 1°/s ~ 60°/s（默认 10°/s） |
| 自动视角 | 重置旋转并调整相机到最佳位置 |
| 透视/正交 | 切换透视相机与正交相机 |

### 渲染模式

| 模式 | 说明 |
|------|------|
| 着色 | 默认实体渲染 |
| 线框 | 仅显示边缘线框（关灯模式下可调颜色） |
| 着色线框 | 实体 + 黑色边缘线框叠加 |

### 灯光系统

- **三点照明**：主光（默认 1.20）、补光（默认 0.50）、背光（默认 0.70）
- **半球光**：模拟天空/地面环境反射
- 每盏灯均可通过滑条调节亮度（0 ~ 3）

### 线框颜色

关灯 + 纯线框模式下，可通过光谱滑条选择线框颜色（HSL 色相 0°~360°，延伸至白色）

### 一键录制

- 自动旋转 720°（两圈）生成视频
- 优先使用 **WebCodecs** 离屏分帧录制（60fps，帧率稳定）
- 不支持时降级为 **MediaRecorder** 实时录制
- 输出格式：MP4（H.264，20Mbps）或 WebM
- 输出分辨率：1920×1080
- 录制时自动关灯（纯黑背景）、隐藏 UI

## 项目结构

```
3D模型展示/
├── 3D模型查看器.html          # 主程序（单文件，包含 HTML/CSS/JS）
├── start_server.bat           # Windows 一键启动脚本
├── model1.obj / model1.mtl    # 预置示例模型 1
├── model2.obj / model2.mtl    # 预置示例模型 2
├── 机架.obj / 机架.mtl / 机架.bip   # KeyShot 导出模型（含 BIP 着色器）
├── graphic-library/            # PTC Creo 图形库
│   ├── appearances/            # 基础材质（appearance/default/global.dmt）
│   ├── adv_materials/          # 高级材质
│   │   ├── Glass/              # 玻璃（Gemstone, Frosted, Tinted, Clear）
│   │   ├── Metals/             # 金属（Aluminium, Brass, Bronze, Chrome, Copper, Gold, Silver, Steel）
│   │   ├── Plastics/           # 塑料（Clear, Frosted, Gloss, Injected, Matte）
│   │   ├── Paint/              # 喷漆（Metallic, Spray）
│   │   ├── Wood/               # 木材（Ash, Beech, Birch, Cherry, Mahogany 等）
│   │   ├── Misc/               # 杂项（Composite, Fabric, Led, Liquid, Rubber）
│   │   ├── Legacy/             # 传统材质
│   │   └── Standard/           # 标准材质
│   ├── hdri/                   # HDRI 环境贴图（Studio, Desert, Mountain 等）
│   ├── textures/               # 纹理贴图（JPG / TX3 / TX4 格式）
│   ├── scenes/                 # 场景文件
│   └── ogl_shaders/            # OpenGL 着色器
└── 3D-Model-Player/            # 备份副本（含相同 graphic-library）
```

## 技术细节

- **渲染引擎**：Three.js r160（ES Module + importmap）
- **材质系统**：`MeshPhongMaterial`（双面渲染，反射率 0.3）
- **光照模型**：ACES Filmic 色调映射，曝光度 1.2
- **抗锯齿**：MSAA + 对数深度缓冲
- **资源管理**：模型切换时彻底释放几何体/材质/纹理，Blob URL 统一回收

### 材质加载流程

```
OBJ 文件
  ├── 有 MTL → 解析 MTL（Kd/Ks/Ns/d/Tr）
  │     └── 检测同名 BIP → 合并着色器属性（specular/shininess/alpha）
  │           → 创建 MeshPhongMaterial
  ├── 有 BIP 无 MTL → 从 BIP 着色器提取颜色/高光/透明度
  │     → 创建 MeshPhongMaterial
  └── 无 MTL 无 BIP → 使用默认浅灰色材质
```

### DMT 材质库

`graphic-library/` 目录包含 PTC Creo 格式库（PGL v7.0），DMT 文件定义了高级着色器（metal_shader、glass_shader、paint_shader、plastic_shader、wood_shader、ceramic_shader 等），当前版本未集成到渲染管线中，留作后续扩展。

## 浏览器要求

- Chrome 94+ 或 Edge 94+（WebCodecs 录制需要）
- Firefox / Safari 可正常查看，录制功能降级为 MediaRecorder

## 已知限制

- DMT 高级材质库未集成，玻璃/金属等高级材质效果有限
- MTL 材质仅支持 Phong 光照模型，无法呈现 PBR 效果（如 transmission 透射、clearcoat 清漆）
- TX3/TX4 纹理格式为 Creo 专有格式，Three.js 无法直接加载
