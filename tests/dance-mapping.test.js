// 舞蹈映射測試：合成關鍵點驗證位移/旋轉/squash 方向
const { test } = require('node:test');
const assert = require('node:assert');
const { baselineFrom, poseToTransform, smoothTransform } = require('../src/dance-mapping');

function pose(overrides = {}) {
  const lm = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5 }));
  const set = (i, x, y) => { lm[i] = { x, y }; };
  set(0, 0.5, 0.1); // 鼻
  set(11, 0.4, 0.25); set(12, 0.6, 0.25); // 肩
  set(15, 0.35, 0.45); set(16, 0.65, 0.45); // 腕
  set(23, 0.45, 0.55); set(24, 0.55, 0.55); // 髖
  set(27, 0.45, 0.95); set(28, 0.55, 0.95); // 踝
  for (const [i, [x, y]] of Object.entries(overrides)) set(Number(i), x, y);
  return lm;
}

test('基準姿勢變換接近零', () => {
  const base = baselineFrom(pose());
  const t = poseToTransform(pose(), base, 1);
  assert.ok(Math.abs(t.x) < 1 && Math.abs(t.y) < 1);
  assert.ok(Math.abs(t.rotation) < 1);
});

test('髖部右移＋肩線傾斜＋手腕高舉', () => {
  const base = baselineFrom(pose());
  const moved = pose({ 23: [0.6, 0.5], 24: [0.7, 0.5], 11: [0.5, 0.2], 12: [0.7, 0.3], 15: [0.45, 0.05] });
  const t = poseToTransform(moved, base, 1);
  assert.ok(t.x > 30, `x 應右移，實際 ${t.x}`);
  assert.ok(t.rotation > 5, `應旋轉，實際 ${t.rotation}`);
  assert.ok(t.energy > 0.5, `手腕高舉 energy 應高，實際 ${t.energy}`);
  assert.ok(t.y < 0, '彈跳應上移');
});

test('蹲下 squash：scaleY 變小、scaleX 變大', () => {
  const base = baselineFrom(pose());
  const crouch = pose({ 0: [0.5, 0.35], 11: [0.4, 0.45], 12: [0.6, 0.45], 23: [0.45, 0.65], 24: [0.55, 0.65] });
  const t = poseToTransform(crouch, base, 1);
  assert.ok(t.scaleY < 1 && t.scaleX > 1, `squash 錯誤 ${t.scaleX}/${t.scaleY}`);
});

test('平滑化往目標靠近不 overshoot', () => {
  const prev = { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1, energy: 0 };
  const target = { x: 100, y: -50, rotation: 20, scaleX: 1.1, scaleY: 0.9, energy: 1 };
  const out = smoothTransform(prev, target, 0.35);
  assert.ok(out.x > 0 && out.x < 100);
});
