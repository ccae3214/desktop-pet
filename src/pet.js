// 寵物渲染程序：拖曳、點擊互動、內建動作、自訂動作步驟播放、自動走動
const petImg = document.getElementById('pet');
const petWrap = document.getElementById('pet-wrap');
const bubble = document.getElementById('bubble');
const zzz = document.getElementById('zzz');

let settings = null;
let facing = 1; // 1 朝右、-1 朝左（圖片翻面）
let sleeping = false;
let busy = false; // 正在播放動作時不重疊觸發
let bubbleTimer = null;
let walkTimer = null;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function say(text, duration = 2000) {
  bubble.textContent = text;
  bubble.classList.add('show');
  clearTimeout(bubbleTimer);
  bubbleTimer = setTimeout(() => bubble.classList.remove('show'), duration);
}

function applyState(state) {
  settings = state.settings;
  // 加時間戳避免換圖後快取舊圖
  petImg.src = `file://${state.imagePath.replace(/\\/g, '/')}?t=${Date.now()}`;
  petImg.style.width = `${settings.size}px`;
  petImg.style.opacity = settings.opacity;
  scheduleWalk();
}

function animatePet(keyframes, options) {
  return petImg.animate(keyframes, { fill: 'none', ...options }).finished.catch(() => {});
}

// ---- 動作步驟 ----
async function runStep(step) {
  const times = Math.max(1, Number(step.times) || 1);
  const amount = Number(step.amount) || 0;
  const duration = Math.max(50, Number(step.duration) || 600);
  switch (step.type) {
    case 'say':
      say(step.text || '…', duration);
      await sleep(Math.min(duration, 2500));
      break;
    case 'wait':
      await sleep(duration);
      break;
    case 'jump':
      for (let i = 0; i < times; i += 1) {
        await animatePet(
          [{ transform: 'translateY(0)' }, { transform: `translateY(-${amount || 50}px) scale(1.05,.95)`, offset: 0.45 }, { transform: 'translateY(0)' }],
          { duration: 420, easing: 'ease-out' },
        );
      }
      break;
    case 'spin':
      await animatePet(
        [{ transform: 'rotate(0deg)' }, { transform: `rotate(${360 * times}deg)` }],
        { duration: 700 * times, easing: 'ease-in-out' },
      );
      break;
    case 'scale': {
      const target = amount ? amount / 100 : 1.3;
      await animatePet(
        [{ transform: 'scale(1)' }, { transform: `scale(${target})`, offset: 0.5 }, { transform: 'scale(1)' }],
        { duration, easing: 'ease-in-out' },
      );
      break;
    }
    case 'tilt':
      // 快速傾斜定格再回正（甩頭感）：amount=角度（正右傾負左傾）
      await animatePet(
        [
          { transform: 'rotate(0deg)' },
          { transform: `rotate(${amount || 18}deg)`, offset: 0.35 },
          { transform: `rotate(${amount || 18}deg)`, offset: 0.75 },
          { transform: 'rotate(0deg)' },
        ],
        { duration, easing: 'cubic-bezier(.2,1.6,.4,1)' },
      );
      break;
    case 'whip':
      // 甩髮：快速左右傾斜連甩 times 次
      for (let i = 0; i < times; i += 1) {
        await animatePet(
          [
            { transform: 'rotate(0deg)' },
            { transform: `rotate(${-(amount || 22)}deg) translateX(-8px)`, offset: 0.3 },
            { transform: `rotate(${amount || 22}deg) translateX(8px)`, offset: 0.65 },
            { transform: 'rotate(0deg)' },
          ],
          { duration: Math.max(200, duration), easing: 'ease-in-out' },
        );
      }
      break;
    case 'wave':
      // 身體波浪：連續 squash 律動
      for (let i = 0; i < times; i += 1) {
        await animatePet(
          [
            { transform: 'scale(1,1)' },
            { transform: 'scale(1.12,.86) translateY(6px)', offset: 0.35 },
            { transform: 'scale(.94,1.1) translateY(-8px)', offset: 0.7 },
            { transform: 'scale(1,1)' },
          ],
          { duration: Math.max(240, duration), easing: 'ease-in-out' },
        );
      }
      break;
    case 'moveX':
      await moveWindowAnimated(amount, 0, duration);
      break;
    case 'moveY':
      await moveWindowAnimated(0, amount, duration);
      break;
    default:
      break;
  }
}

async function runSteps(steps) {
  if (busy) return;
  busy = true;
  petImg.classList.remove('breathing');
  try {
    for (const step of steps) await runStep(step);
  } finally {
    busy = false;
    if (!sleeping) petImg.classList.add('breathing');
  }
}

// 平滑移動整個視窗；主程序負責夾在螢幕工作區內
function moveWindowAnimated(dx, dy, duration = 800) {
  return new Promise((resolve) => {
    if (dx !== 0) {
      facing = dx > 0 ? 1 : -1;
      petImg.style.transform = `scaleX(${facing})`;
    }
    const start = performance.now();
    let sentX = 0;
    let sentY = 0;
    function frame(now) {
      const progress = Math.min(1, (now - start) / duration);
      const targetX = Math.round(dx * progress);
      const targetY = Math.round(dy * progress);
      const stepX = targetX - sentX;
      const stepY = targetY - sentY;
      if (stepX || stepY) window.petApi.moveWindow(stepX, stepY);
      sentX = targetX;
      sentY = targetY;
      // 走路時上下小跳
      petWrap.style.transform = `translateY(${Math.abs(Math.sin(progress * Math.PI * 6)) * -6}px)`;
      if (progress < 1) requestAnimationFrame(frame);
      else { petWrap.style.transform = ''; resolve(); }
    }
    requestAnimationFrame(frame);
  });
}

// ---- 內建動作 ----
const BUILTIN_ACTIONS = {
  jump: () => runSteps([{ type: 'jump', times: 1, amount: 60 }]),
  spin: () => runSteps([{ type: 'spin', times: 1 }]),
  dance: () => runSteps([
    { type: 'say', text: '♪ 一起跳舞吧 ♪', duration: 1600 },
    { type: 'jump', times: 2, amount: 35 },
    { type: 'spin', times: 1 },
    { type: 'scale', amount: 120, duration: 500 },
    { type: 'jump', times: 2, amount: 35 },
  ]),
  // Whiplash 風格原創編排（約 120 BPM，八拍循環 ×2）：甩髮、銳利定點、身體波浪、手勢定格
  whiplash: () => {
    const beat = 500;
    const eightBeats = [
      { type: 'whip', times: 1, amount: 24, duration: beat }, // 1 甩髮
      { type: 'tilt', amount: -20, duration: beat }, // 2 左傾定格
      { type: 'moveX', amount: 90, duration: beat / 2 }, // 3 銳利右移
      { type: 'wait', duration: beat / 2 }, // 定點停頓
      { type: 'wave', times: 1, duration: beat }, // 4 身體波浪
      { type: 'jump', times: 1, amount: 55 }, // 5 手勢定格彈跳
      { type: 'tilt', amount: 20, duration: beat }, // 6 右傾定格
      { type: 'moveX', amount: -90, duration: beat / 2 }, // 7 銳利左移回位
      { type: 'wait', duration: beat / 2 },
      { type: 'whip', times: 2, amount: 26, duration: beat / 1.4 }, // 8 連甩收尾
    ];
    return runSteps([
      { type: 'say', text: '💃 Whiplash!', duration: 1200 },
      ...eightBeats,
      ...eightBeats,
      { type: 'tilt', amount: -24, duration: 700 },
      { type: 'say', text: '✨ 定格！', duration: 1400 },
    ]);
  },
  walk: async () => {
    if (busy || sleeping) return;
    busy = true;
    const distance = (120 + Math.random() * 160) * (Math.random() < 0.5 ? -1 : 1);
    await moveWindowAnimated(distance, 0, Math.abs(distance) * 9);
    busy = false;
  },
  sleep: () => {
    sleeping = !sleeping;
    petImg.classList.toggle('sleeping', sleeping);
    petImg.classList.toggle('breathing', !sleeping);
    zzz.classList.toggle('show', sleeping);
    say(sleeping ? '晚安…💤' : '早安！睡飽了', 1800);
  },
};

// ---- 舞蹈跟跳：套用變換（lerp 平滑）＋錄製重播 ----
let danceTarget = null;
let danceCurrent = null;
let danceRaf = null;
let replayTimers = [];

function applyDanceFrame() {
  if (!danceTarget) { danceRaf = null; return; }
  danceCurrent = window.DanceMapping.smoothTransform(danceCurrent, danceTarget, 0.4);
  const t = danceCurrent;
  petImg.classList.remove('breathing');
  petImg.style.transform = `translate(${t.x * 0.45}px, ${t.y}px) rotate(${t.rotation}deg) scale(${t.scaleX * facing}, ${t.scaleY})`;
  // 大位移交給視窗移動（主程序以錨點夾在工作區）
  window.petApi.danceWindowOffset(t.x * 0.55, Math.min(0, t.y * 0.4));
  danceRaf = requestAnimationFrame(applyDanceFrame);
}

function startDanceTransform(target) {
  danceTarget = target;
  if (!danceRaf) danceRaf = requestAnimationFrame(applyDanceFrame);
}

function endDance() {
  danceTarget = null;
  danceCurrent = null;
  replayTimers.forEach(clearTimeout);
  replayTimers = [];
  petImg.style.transform = `scaleX(${facing})`;
  if (!sleeping) petImg.classList.add('breathing');
  window.petApi.danceEnd();
}

function replayRecordedDance(dance) {
  endDance();
  say(`💃 ${dance.name}`, 1800);
  const frames = dance.frames || [];
  frames.forEach((frame) => {
    replayTimers.push(setTimeout(() => startDanceTransform(frame), frame.t));
  });
  const endAt = frames.length ? frames[frames.length - 1].t + 400 : 0;
  replayTimers.push(setTimeout(endDance, endAt));
}

function triggerAction(actionId) {
  if (actionId.startsWith('dance-replay:')) {
    const id = actionId.slice('dance-replay:'.length);
    const dance = (settings.recordedDances || []).find((item) => item.id === id);
    if (dance) replayRecordedDance(dance);
    return;
  }
  if (actionId.startsWith('custom:')) {
    const id = actionId.slice('custom:'.length);
    const action = (settings.customActions || []).find((item) => item.id === id);
    if (action) runSteps(action.steps || []);
    return;
  }
  if (BUILTIN_ACTIONS[actionId]) BUILTIN_ACTIONS[actionId]();
}

// ---- 自動走動 ----
function scheduleWalk() {
  clearInterval(walkTimer);
  if (!settings || !settings.autoWalk || settings.paused) return;
  const intervalMs = Math.max(5, Number(settings.walkIntervalSec) || 20) * 1000;
  walkTimer = setInterval(() => {
    if (!busy && !sleeping && Math.random() < 0.8) BUILTIN_ACTIONS.walk();
  }, intervalMs);
}

// ---- 拖曳與點擊 ----
let dragStart = null;
let dragged = false;
petWrap.addEventListener('mousedown', (event) => {
  if (event.button !== 0) return;
  dragStart = { x: event.screenX, y: event.screenY };
  dragged = false;
});
window.addEventListener('mousemove', (event) => {
  if (!dragStart) return;
  const dx = event.screenX - dragStart.x;
  const dy = event.screenY - dragStart.y;
  if (Math.abs(dx) + Math.abs(dy) > 4) dragged = true;
  if (dragged) {
    window.petApi.moveWindow(dx, dy);
    dragStart = { x: event.screenX, y: event.screenY };
  }
});
window.addEventListener('mouseup', () => {
  if (dragStart && !dragged) {
    // 點擊反應：彈跳＋隨機台詞
    const phrases = settings.phrases && settings.phrases.length ? settings.phrases : ['你好！'];
    say(phrases[Math.floor(Math.random() * phrases.length)]);
    runSteps([{ type: 'jump', times: 1, amount: 45 }]);
  }
  dragStart = null;
});
window.addEventListener('contextmenu', (event) => {
  event.preventDefault();
  window.petApi.showContextMenu();
});

// 把任何圖片拖到寵物身上：開啟設定視窗並自動生成新寵物
window.addEventListener('dragover', (event) => {
  event.preventDefault();
  say('放開就可以把這張圖變成我喔！', 1200);
});
window.addEventListener('drop', (event) => {
  event.preventDefault();
  const file = event.dataTransfer.files && event.dataTransfer.files[0];
  if (!file || !file.type.startsWith('image/')) return;
  const reader = new FileReader();
  reader.onload = () => window.petApi.openGenerator({
    dataUrl: reader.result,
    name: file.name,
    type: file.type,
  });
  reader.readAsDataURL(file);
});

// ---- 初始化 ----
window.petApi.onStateUpdated(applyState);
window.petApi.onTriggerAction(triggerAction);
window.petApi.onDanceTransform(startDanceTransform);
window.petApi.onDanceEnd(() => { danceTarget = null; danceCurrent = null; petImg.style.transform = `scaleX(${facing})`; if (!sleeping) petImg.classList.add('breathing'); });
window.petApi.getState().then(applyState);
