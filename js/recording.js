import {
  scene, renderer, perspectiveCamera, orthographicCamera,
  modelGroup, getActiveCamera, getIsLightOn,
  lightOnColor, lightOffColor, setIsLightOn,
} from './scene.js';
import { getCurrentModelName, getIsAutoRotating, setIsAutoRotating } from './modelLoader.js';
import { updateWireframeColorVisibility } from './renderMode.js';

// ========== 录制状态 ==========
let isRecording = false;
let mediaRecorder = null;
let recordedChunks = [];
let recordingStartRotation = 0;
const RECORDING_TOTAL_ANGLE = 4 * Math.PI;
let recordingAccumulatedAngle = 0;
let recordingPaused = false;

// 旋转速度（由 app.js 管理）
let rotationSpeed = 10 * Math.PI / 180;
const DEFAULT_ROTATION_SPEED_DEG = 10;

export function getRotationSpeed() { return rotationSpeed; }
export function setRotationSpeed(speed) { rotationSpeed = speed; }
export function getDefaultRotationSpeedDeg() { return DEFAULT_ROTATION_SPEED_DEG; }
export function getIsRecording() { return isRecording; }
export function getRecordingPaused() { return recordingPaused; }

export function toggleRecording() {
  if (isRecording) {
    stopRecording();
  } else {
    startRecording();
  }
}

function startRecording() {
  if (modelGroup.children.length === 0) {
    alert('请先加载模型！');
    return;
  }

  console.log('🎬 开始录制准备...');

  const savedIsLightOn = getIsLightOn();
  const savedWasAutoRotating = getIsAutoRotating();
  const savedRotationSpeed = rotationSpeed;
  const savedPixelRatio = renderer.getPixelRatio();

  // 自动关灯
  if (getIsLightOn()) {
    scene.background = lightOffColor;
    setIsLightOn(false);
  }

  // 确定录制旋转速度
  const currentSpeedDeg = parseFloat(document.getElementById('rotation-speed-slider').value);
  let recRotationSpeed = currentSpeedDeg * Math.PI / 180;
  if (!getIsAutoRotating()) {
    recRotationSpeed = -recRotationSpeed;
  } else {
    recRotationSpeed = rotationSpeed;
  }

  recordingStartRotation = modelGroup.rotation.y;
  recordingAccumulatedAngle = 0;

  // 隐藏UI
  document.getElementById('controls').style.display = 'none';
  document.getElementById('render-controls').style.display = 'none';

  // 调整渲染尺寸
  const recWidth = 1920;
  const recHeight = 1080;
  renderer.setPixelRatio(1);
  renderer.setSize(recWidth, recHeight, false);

  perspectiveCamera.aspect = recWidth / recHeight;
  perspectiveCamera.updateProjectionMatrix();

  const rotationDegreesPerSec = Math.abs(recRotationSpeed) * 180 / Math.PI;
  const recordingDurationSec = 720 / rotationDegreesPerSec;

  window._recordingState = {
    savedIsLightOn,
    savedWasAutoRotating,
    savedRotationSpeed,
    savedPixelRatio
  };

  isRecording = true;
  const btn = document.getElementById('record-btn');
  btn.setAttribute('data-state', 'recording');

  if (typeof VideoEncoder !== 'undefined') {
    console.log('🎬 使用 WebCodecs 离屏分帧录制模式');
    btn.textContent = '⏹️ 准备录制...';
    startWebCodecsRecording(recWidth, recHeight, recRotationSpeed, recordingDurationSec).catch(err => {
      console.error('🎬 WebCodecs 录制失败，降级为 MediaRecorder:', err);
      isRecording = false;
      recordingPaused = false;
      startMediaRecorderRecording(recWidth, recHeight, recRotationSpeed, recordingDurationSec);
    });
  } else {
    console.log('🎬 WebCodecs 不可用，降级为 MediaRecorder 实时录制');
    startMediaRecorderRecording(recWidth, recHeight, recRotationSpeed, recordingDurationSec);
  }
}

// ========== WebCodecs 离屏分帧录制 ==========
async function startWebCodecsRecording(width, height, recRotationSpeed, durationSec) {
  const targetFPS = 60;
  const totalFrames = Math.ceil(targetFPS * durationSec);
  const rotationPerFrame = recRotationSpeed / targetFPS;

  console.log(`🎬 录制参数: ${width}x${height} @ ${targetFPS}fps, 总帧数: ${totalFrames}, 时长: ${durationSec.toFixed(1)}s`);

  let Muxer, ArrayBufferTarget;
  try {
    const mp4Muxer = await import('https://cdn.jsdelivr.net/npm/mp4-muxer@5.2.2/+esm');
    Muxer = mp4Muxer.Muxer;
    ArrayBufferTarget = mp4Muxer.ArrayBufferTarget;
  } catch (e) {
    throw new Error('mp4-muxer 加载失败: ' + e.message);
  }

  recordingPaused = true;

  const btn = document.getElementById('record-btn');
  btn.textContent = `⏹️ 录制中 0%`;

  const muxer = new Muxer({
    target: new ArrayBufferTarget(),
    video: {
      codec: 'avc',
      width: width,
      height: height
    },
    fastStart: 'in-memory',
    firstTimestampBehavior: 'offset'
  });

  let encodedFrames = 0;
  const encoder = new VideoEncoder({
    output: (chunk, meta) => {
      muxer.addVideoChunk(chunk, meta);
      encodedFrames++;
    },
    error: (e) => {
      console.error('🎬 VideoEncoder 错误:', e);
    }
  });

  const codecCandidates = [
    'avc1.640034',
    'avc1.640029',
    'avc1.4D402A',
    'avc1.4D401F',
    'avc1.42001F',
  ];
  let selectedCodec = null;
  for (const codec of codecCandidates) {
    const support = await VideoEncoder.isConfigSupported({
      codec,
      width: width,
      height: height,
      bitrate: 20000000,
      framerate: targetFPS
    });
    if (support.supported) {
      selectedCodec = codec;
      console.log(`🎬 编码器支持: ${codec}`);
      break;
    }
    console.log(`🎬 编码器不支持: ${codec}`);
  }
  if (!selectedCodec) {
    throw new Error('浏览器不支持任何 H.264 编码配置');
  }

  encoder.configure({
    codec: selectedCodec,
    width: width,
    height: height,
    bitrate: 20000000,
    framerate: targetFPS
  });

  const frameDuration = Math.round(1000000 / targetFPS);

  for (let i = 0; i < totalFrames; i++) {
    if (!isRecording) break;

    modelGroup.rotation.y += rotationPerFrame;
    renderer.render(scene, getActiveCamera());

    const frame = new VideoFrame(renderer.domElement, {
      timestamp: i * frameDuration,
      duration: frameDuration
    });

    encoder.encode(frame, { keyFrame: i % (targetFPS * 2) === 0 });
    frame.close();

    if (i % 10 === 0) {
      const progress = Math.round((i / totalFrames) * 100);
      btn.textContent = `⏹️ 录制中 ${progress}%`;
      await new Promise(r => setTimeout(r, 0));
    }

    while (encoder.encodeQueueSize > 5) {
      await new Promise(r => setTimeout(r, 1));
    }
  }

  await encoder.flush();
  encoder.close();

  if (encodedFrames === 0) {
    console.log('🎬 没有帧被编码，跳过文件生成');
  } else {
    muxer.finalize();
    const buffer = muxer.target.buffer;
    const blob = new Blob([buffer], { type: 'video/mp4' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const modelName = getCurrentModelName() ? getCurrentModelName().replace(/\.[^/.]+$/, '') : 'model';
    a.download = `${modelName}_全息视频.mp4`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    console.log(`✅ WebCodecs 录制完成: ${encodedFrames}帧, ${(buffer.byteLength / 1024 / 1024).toFixed(1)}MB`);
  }

  isRecording = false;
  recordingPaused = false;
  restoreAfterRecording();
}

// ========== MediaRecorder 实时录制 ==========
function startMediaRecorderRecording(width, height, recRotationSpeed, durationSec) {
  if (!renderer.domElement.captureStream) {
    alert('您的浏览器不支持录制，请使用最新版 Chrome/Edge');
    restoreAfterRecording();
    return;
  }

  if (!getIsAutoRotating()) {
    setIsAutoRotating(true);
    rotationSpeed = recRotationSpeed;
  } else {
    rotationSpeed = recRotationSpeed;
  }

  console.log(`🎬 录制时长预估: ${durationSec.toFixed(1)}s`);

  const targetFPS = 60;
  const stream = renderer.domElement.captureStream(targetFPS);

  let mimeType = 'video/mp4';
  if (!MediaRecorder.isTypeSupported(mimeType)) {
    mimeType = 'video/webm;codecs=h264';
    if (!MediaRecorder.isTypeSupported(mimeType)) {
      mimeType = 'video/webm;codecs=vp9';
      if (!MediaRecorder.isTypeSupported(mimeType)) {
        mimeType = 'video/webm;codecs=vp8';
        if (!MediaRecorder.isTypeSupported(mimeType)) {
          mimeType = 'video/webm';
        }
      }
    }
  }
  console.log(`🎬 编码格式: ${mimeType}`);

  recordedChunks = [];
  mediaRecorder = new MediaRecorder(stream, {
    mimeType: mimeType,
    videoBitsPerSecond: 20000000
  });

  mediaRecorder.ondataavailable = (e) => {
    if (e.data.size > 0) recordedChunks.push(e.data);
  };

  mediaRecorder.onstop = () => {
    const isMP4 = mimeType.startsWith('video/mp4');
    const ext = isMP4 ? 'mp4' : 'webm';
    const blob = new Blob(recordedChunks, { type: isMP4 ? 'video/mp4' : 'video/webm' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const modelName = getCurrentModelName() ? getCurrentModelName().replace(/\.[^/.]+$/, '') : 'model';
    a.download = `${modelName}_全息视频.${ext}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    console.log('✅ MediaRecorder 录制完成，视频已下载');
  };

  mediaRecorder.start(100);
  isRecording = true;

  const btn = document.getElementById('record-btn');
  btn.textContent = `⏹️ 录制中 ~${durationSec.toFixed(1)}s`;
  btn.setAttribute('data-state', 'recording');
  console.log('🎬 MediaRecorder 录制已开始');
}

export function stopRecording() {
  if (!isRecording) return;

  if (mediaRecorder && mediaRecorder.state === 'recording') {
    console.log('🎬 停止 MediaRecorder 录制...');
    mediaRecorder.stop();
    isRecording = false;
    recordingPaused = false;
    restoreAfterRecording();
  } else {
    console.log('🎬 请求停止 WebCodecs 录制...');
    isRecording = false;
  }
}

function restoreAfterRecording() {
  const state = window._recordingState;
  if (state) {
    if (state.savedIsLightOn && !getIsLightOn()) {
      scene.background = lightOnColor;
      setIsLightOn(true);
      const lightBtn = document.getElementById('light-toggle');
      lightBtn.textContent = '💡 开灯';
      lightBtn.setAttribute('data-state', 'on');
      updateWireframeColorVisibility(true);
    }
    setIsAutoRotating(state.savedWasAutoRotating);
    rotationSpeed = state.savedRotationSpeed;
  }

  document.getElementById('controls').style.display = '';
  document.getElementById('render-controls').style.display = '';

  renderer.setPixelRatio(state ? state.savedPixelRatio : Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  perspectiveCamera.aspect = window.innerWidth / window.innerHeight;
  perspectiveCamera.updateProjectionMatrix();

  orthographicCamera.left = -window.innerWidth / 2;
  orthographicCamera.right = window.innerWidth / 2;
  orthographicCamera.top = window.innerHeight / 2;
  orthographicCamera.bottom = -window.innerHeight / 2;
  orthographicCamera.updateProjectionMatrix();

  if (state && !state.savedWasAutoRotating) {
    setIsAutoRotating(false);
    const autoRotateBtn = document.getElementById('auto-rotate');
    autoRotateBtn.textContent = '自动左转';
    autoRotateBtn.setAttribute('data-state', 'rotate');
  }

  const btn = document.getElementById('record-btn');
  btn.textContent = '🎬 一键录制';
  btn.setAttribute('data-state', 'idle');
}

// MediaRecorder 录制时累计角度检查
export function checkRecordingAngle(rotDelta) {
  if (isRecording && mediaRecorder && mediaRecorder.state === 'recording') {
    recordingAccumulatedAngle += Math.abs(rotDelta);
    if (recordingAccumulatedAngle >= RECORDING_TOTAL_ANGLE) {
      console.log('🎬 已旋转720°，自动停止录制');
      stopRecording();
    }
  }
}
