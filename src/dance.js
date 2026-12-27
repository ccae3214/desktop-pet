// 舞蹈影片跟跳（設定視窗）：MediaPipe Pose Landmarker 姿勢偵測，
// 失敗時自動退回畫面差分重心追蹤（精度較差，只跟整體移動與節奏）。
import { FilesetResolver, PoseLandmarker } from './vendor/vision_bundle.mjs';

const $ = (id) => document.getElementById(id);
const video = $('dance-video');
const status = $('dance-status');

let landmarker = null;
let landmarkerFailed = false;
let following = false;
let baseline = null;
let baselineSamples = [];
let smoothed = null;
let rafId = null;
let lastVideoTime = -1;
let recording = null; // { startedAt, frames: [] }
let settings = null;

// 光流備援狀態
const diffCanvas = document.createElement('canvas');
diffCanvas.width = 96;
diffCanvas.height = 54;
let prevFrame = null;
let centroidBaseline = null;

function setStatus(text) { status.textContent = text; }
function intensity() { return Number($('dance-intensity').value) / 100; }

async function initLandmarker() {
  if (landmarker || landmarkerFailed) return landmarker;
  try {
    setStatus('正在準備姿勢偵測（首次會下載模型約 5MB，之後快取離線可用）…');
    const wasmUrl = await window.petApi.mediapipeWasmUrl();
    const fileset = await FilesetResolver.forVisionTasks(wasmUrl);
    const modelBuffer = await window.petApi.poseModelBuffer();
    landmarker = await PoseLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetBuffer: new Uint8Array(modelBuffer), delegate: 'CPU' },
      runningMode: 'VIDEO',
      numPoses: 1,
    });
    setStatus('姿勢偵測就緒，播放影片即可跟跳');
  } catch (error) {
    landmarkerFailed = true;
    setStatus(`姿勢偵測不可用（${error.message || error}），改用畫面重心追蹤，精度較差`);
  }
  return landmarker;
}

// 畫面差分重心：回傳 { x, y, motion }（0~1 座標）
function diffCentroid() {
  const ctx = diffCanvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(video, 0, 0, diffCanvas.width, diffCanvas.height);
  const frame = ctx.getImageData(0, 0, diffCanvas.width, diffCanvas.height);
  if (!prevFrame) { prevFrame = frame; return null; }
  let sumX = 0; let sumY = 0; let weight = 0;
  for (let y = 0; y < diffCanvas.height; y += 1) {
    for (let x = 0; x < diffCanvas.width; x += 1) {
      const i = (y * diffCanvas.width + x) * 4;
      const diff = Math.abs(frame.data[i] - prevFrame.data[i])
        + Math.abs(frame.data[i + 1] - prevFrame.data[i + 1])
        + Math.abs(frame.data[i + 2] - prevFrame.data[i + 2]);
      if (diff > 60) { sumX += x * diff; sumY += y * diff; weight += diff; }
    }
  }
  prevFrame = frame;
  if (!weight) return null;
  return {
    x: sumX / weight / diffCanvas.width,
    y: sumY / weight / diffCanvas.height,
    motion: Math.min(1, weight / 400000),
  };
}

function emitTransform(transform) {
  smoothed = window.DanceMapping.smoothTransform(smoothed, transform, 0.45);
  window.petApi.sendDanceTransform(smoothed);
  if (recording) {
    const t = Math.round(video.currentTime * 1000);
    const last = recording.frames[recording.frames.length - 1];
    if (!last || t - last.t >= 100) {
      recording.frames.push({
        t,
        x: Math.round(smoothed.x * 10) / 10,
        y: Math.round(smoothed.y * 10) / 10,
        rotation: Math.round(smoothed.rotation * 10) / 10,
        scaleX: Math.round(smoothed.scaleX * 1000) / 1000,
        scaleY: Math.round(smoothed.scaleY * 1000) / 1000,
        energy: Math.round(smoothed.energy * 100) / 100,
      });
    }
  }
}

function followLoop() {
  if (!following) return;
  if (!video.paused && video.currentTime !== lastVideoTime && video.readyState >= 2) {
    lastVideoTime = video.currentTime;
    let transform = null;
    if (landmarker) {
      try {
        const result = landmarker.detectForVideo(video, performance.now());
        const landmarks = result.landmarks && result.landmarks[0];
        if (landmarks) {
          if (!baseline) {
            baselineSamples.push(window.DanceMapping.baselineFrom(landmarks));
            if (baselineSamples.length >= 12) {
              const avg = (key) => baselineSamples.reduce((s, b) => s + b[key], 0) / baselineSamples.length;
              baseline = { hipX: avg('hipX'), hipY: avg('hipY'), torso: avg('torso'), height: avg('height') };
            }
          } else {
            transform = window.DanceMapping.poseToTransform(landmarks, baseline, intensity());
          }
        }
      } catch { /* 單幀失敗忽略 */ }
    }
    if (!transform && landmarkerFailed) {
      const centroid = diffCentroid();
      if (centroid) {
        if (!centroidBaseline) centroidBaseline = centroid;
        transform = window.DanceMapping.centroidToTransform(centroid, centroidBaseline, intensity());
      }
    }
    if (transform) emitTransform(transform);
  }
  rafId = requestAnimationFrame(followLoop);
}

async function startFollowing() {
  if (!video.src) return;
  await initLandmarker();
  baseline = null;
  baselineSamples = [];
  centroidBaseline = null;
  prevFrame = null;
  smoothed = null;
  following = true;
  $('dance-start').disabled = true;
  $('dance-stop').disabled = false;
  $('dance-record').disabled = false;
  video.playbackRate = Number($('dance-speed').value) / 100;
  video.loop = $('dance-loop').checked;
  await video.play().catch(() => {});
  cancelAnimationFrame(rafId);
  followLoop();
  setStatus(landmarker ? '跟跳中（姿勢偵測）💃' : '跟跳中（重心追蹤備援）💃');
}

function stopFollowing() {
  following = false;
  cancelAnimationFrame(rafId);
  video.pause();
  window.petApi.danceEnd();
  $('dance-start').disabled = !video.src;
  $('dance-stop').disabled = true;
  setStatus('已停止跟跳');
}

// ---- 錄製清單 ----
function renderDanceList() {
  const container = $('dance-list');
  container.innerHTML = '';
  const dances = (settings && settings.recordedDances) || [];
  if (!dances.length) {
    container.innerHTML = '<p class="hint">還沒有錄製的舞蹈</p>';
    return;
  }
  dances.forEach((dance) => {
    const row = document.createElement('div');
    row.className = 'row';
    const label = document.createElement('div');
    label.textContent = `💃 ${dance.name}（${(dance.durationMs / 1000).toFixed(1)} 秒）`;
    const replay = document.createElement('button');
    replay.className = 'secondary';
    replay.textContent = '▶ 重播';
    replay.addEventListener('click', () => window.petApi.triggerAction(`dance-replay:${dance.id}`));
    const del = document.createElement('button');
    del.className = 'danger';
    del.textContent = '刪除';
    del.addEventListener('click', async () => {
      const next = dances.filter((item) => item.id !== dance.id);
      const state = await window.petApi.saveSettings({ recordedDances: next });
      settings = state.settings;
      renderDanceList();
    });
    row.append(label, replay, del);
    container.appendChild(row);
  });
}

// ---- 事件 ----
$('dance-choose').addEventListener('click', () => $('dance-file').click());
$('dance-file').addEventListener('change', (event) => {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;
  if (video.src) URL.revokeObjectURL(video.src);
  video.src = URL.createObjectURL(file);
  $('dance-start').disabled = false;
  setStatus(`已匯入「${file.name}」，按開始跟跳`);
  initLandmarker();
});
$('dance-intensity').addEventListener('input', () => {
  $('dance-intensity-value').textContent = $('dance-intensity').value;
});
$('dance-speed').addEventListener('input', () => {
  $('dance-speed-value').textContent = (Number($('dance-speed').value) / 100).toFixed(1);
  video.playbackRate = Number($('dance-speed').value) / 100;
});
$('dance-loop').addEventListener('change', () => { video.loop = $('dance-loop').checked; });
$('dance-start').addEventListener('click', startFollowing);
$('dance-stop').addEventListener('click', stopFollowing);
video.addEventListener('ended', () => { if (!video.loop) stopFollowing(); });

$('dance-record').addEventListener('click', () => {
  recording = { frames: [] };
  $('dance-record').disabled = true;
  $('dance-record').textContent = '● 錄製中…';
  $('dance-record-save').disabled = false;
  setStatus('錄製中，跳完按「儲存錄製」');
});
$('dance-record-save').addEventListener('click', async () => {
  if (!recording || !recording.frames.length) return;
  const name = $('dance-record-name').value.trim() || `舞蹈 ${new Date().toLocaleTimeString()}`;
  const frames = recording.frames;
  const t0 = frames[0].t;
  const normalized = frames.map((frame) => ({ ...frame, t: frame.t - t0 }));
  const dance = {
    id: `dance-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name,
    durationMs: normalized[normalized.length - 1].t,
    frames: normalized,
  };
  const state = await window.petApi.saveSettings({
    recordedDances: [...((settings && settings.recordedDances) || []), dance],
  });
  settings = state.settings;
  recording = null;
  $('dance-record').disabled = false;
  $('dance-record').textContent = '● 開始錄製';
  $('dance-record-save').disabled = true;
  renderDanceList();
  setStatus(`已儲存「${name}」，右鍵寵物「💃 錄製舞蹈」可重播`);
});

window.petApi.getState().then((state) => {
  settings = state.settings;
  renderDanceList();
});
window.petApi.onStateUpdated((state) => {
  settings = state.settings;
  renderDanceList();
});
