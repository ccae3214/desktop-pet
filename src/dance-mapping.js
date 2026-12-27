// 舞蹈跟跳映射：姿勢關鍵點 → 單張圖片寵物的整體律動變換。
// 純函式，瀏覽器（window.DanceMapping）與 Node 測試共用。
// 注意：這是整體位移/旋轉/縮放的律動跟跳，不是骨骼逐關節還原。
(function (global) {
  'use strict';

  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

  // MediaPipe Pose 關鍵點索引
  const IDX = { nose: 0, shoulderL: 11, shoulderR: 12, wristL: 15, wristR: 16, hipL: 23, hipR: 24, ankleL: 27, ankleR: 28 };

  // 從一幀關鍵點算出校準基準（髖中心、身體高度）
  function baselineFrom(landmarks) {
    const hip = mid(landmarks[IDX.hipL], landmarks[IDX.hipR]);
    const shoulder = mid(landmarks[IDX.shoulderL], landmarks[IDX.shoulderR]);
    const ankle = mid(landmarks[IDX.ankleL], landmarks[IDX.ankleR]);
    return {
      hipX: hip.x,
      hipY: hip.y,
      torso: Math.max(0.05, Math.abs(hip.y - shoulder.y)),
      height: Math.max(0.1, Math.abs(ankle.y - landmarks[IDX.nose].y)),
    };
  }

  // 關鍵點 → 寵物變換。intensity 0~2 控制幅度。
  // 回傳 { x, y } 像素位移、rotation 度、scaleX/scaleY、energy 0~1（手腕揮動強度）
  function poseToTransform(landmarks, baseline, intensity = 1) {
    const hip = mid(landmarks[IDX.hipL], landmarks[IDX.hipR]);
    const shoulderL = landmarks[IDX.shoulderL];
    const shoulderR = landmarks[IDX.shoulderR];
    const shoulder = mid(shoulderL, shoulderR);
    const ankle = mid(landmarks[IDX.ankleL], landmarks[IDX.ankleR]);
    const height = Math.max(0.05, Math.abs(ankle.y - landmarks[IDX.nose].y));
    const stretch = clamp(height / baseline.height, 0.7, 1.3); // 伸展>1、蹲下<1

    // 肩線傾斜角（度），寵物跟著歪頭歪身
    const shoulderAngle = Math.atan2(shoulderR.y - shoulderL.y, shoulderR.x - shoulderL.x) * 180 / Math.PI;
    const rotation = clamp(shoulderAngle, -28, 28) * intensity;

    // 手腕高舉：手腕高過肩膀越多 energy 越高，觸發額外彈跳感（y 上移＋放大）
    const wristRaise = Math.max(
      shoulder.y - landmarks[IDX.wristL].y,
      shoulder.y - landmarks[IDX.wristR].y,
    );
    const energy = clamp(wristRaise / baseline.torso, 0, 1);

    const x = clamp((hip.x - baseline.hipX) * 420, -110, 110) * intensity;
    const bounce = energy * 26 * intensity;
    const y = clamp((hip.y - baseline.hipY) * 340, -90, 90) * intensity - bounce;
    const scaleY = clamp(0.82 + stretch * 0.18 + energy * 0.06, 0.78, 1.22);
    const scaleX = clamp(2 - scaleY, 0.82, 1.18); // squash：壓扁時變寬

    return {
      x: Math.round(x * 10) / 10,
      y: Math.round(y * 10) / 10,
      rotation: Math.round(rotation * 10) / 10,
      scaleX: Math.round(scaleX * 1000) / 1000,
      scaleY: Math.round(scaleY * 1000) / 1000,
      energy: Math.round(energy * 100) / 100,
    };
  }

  // 光流/重心備援：畫面差分重心 → 變換（姿勢偵測不可用時）
  function centroidToTransform(centroid, baseline, intensity = 1) {
    if (!centroid || !baseline) return { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1, energy: 0 };
    const x = clamp((centroid.x - baseline.x) * 420, -110, 110) * intensity;
    const y = clamp((centroid.y - baseline.y) * 340, -90, 90) * intensity;
    const energy = clamp(centroid.motion || 0, 0, 1);
    return {
      x: Math.round(x * 10) / 10,
      y: Math.round(y * 10) / 10,
      rotation: clamp(x * 0.12, -18, 18),
      scaleX: 1,
      scaleY: 1 + energy * 0.05,
      energy,
    };
  }

  // 平滑化：往目標 lerp，避免抖動
  function smoothTransform(prev, target, alpha = 0.35) {
    if (!prev) return { ...target };
    const out = {};
    for (const key of ['x', 'y', 'rotation', 'scaleX', 'scaleY', 'energy']) {
      out[key] = prev[key] + (target[key] - prev[key]) * alpha;
    }
    return out;
  }

  const api = { IDX, baselineFrom, poseToTransform, centroidToTransform, smoothTransform, clamp };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.DanceMapping = api;
})(typeof window !== 'undefined' ? window : globalThis);
