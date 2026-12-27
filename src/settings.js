// 設定視窗：外觀行為、換圖片、台詞、自訂動作編輯器
const $ = (id) => document.getElementById(id);

let settings = null;
let actionsDraft = [];

const STEP_TYPES = [
  ['say', '說話'],
  ['wait', '等待'],
  ['jump', '跳躍'],
  ['spin', '旋轉'],
  ['scale', '放大縮小'],
  ['tilt', '傾斜定格'],
  ['whip', '甩髮'],
  ['wave', '身體波浪'],
  ['moveX', '左右移動'],
  ['moveY', '上下移動'],
];

function flashSaved(id) {
  const el = $(id);
  el.textContent = '已儲存 ✓';
  setTimeout(() => { el.textContent = ''; }, 2000);
}

function applyState(state) {
  settings = state.settings;
  $('preview').src = `file://${state.imagePath.replace(/\\/g, '/')}?t=${Date.now()}`;
  $('size').value = settings.size;
  $('size-value').textContent = settings.size;
  $('opacity').value = Math.round(settings.opacity * 100);
  $('opacity-value').textContent = Math.round(settings.opacity * 100);
  $('auto-walk').checked = settings.autoWalk;
  $('walk-interval').value = settings.walkIntervalSec;
  $('phrases').value = (settings.phrases || []).join('\n');
  actionsDraft = JSON.parse(JSON.stringify(settings.customActions || []));
  renderActions();
}

// ---- 自訂動作編輯器 ----
function renderActions() {
  const container = $('actions');
  container.innerHTML = '';
  actionsDraft.forEach((action, actionIndex) => {
    const card = document.createElement('div');
    card.className = 'action-card';

    const nameRow = document.createElement('div');
    nameRow.className = 'row';
    const nameInput = document.createElement('input');
    nameInput.type = 'text';
    nameInput.value = action.name;
    nameInput.placeholder = '動作名稱';
    nameInput.addEventListener('input', () => { action.name = nameInput.value; });
    const previewBtn = document.createElement('button');
    previewBtn.className = 'secondary';
    previewBtn.textContent = '▶ 預覽';
    previewBtn.addEventListener('click', async () => {
      // 先儲存再預覽，寵物端才讀得到最新步驟
      await saveActions(false);
      window.petApi.triggerAction(`custom:${action.id}`);
    });
    const deleteBtn = document.createElement('button');
    deleteBtn.className = 'danger';
    deleteBtn.textContent = '刪除動作';
    deleteBtn.addEventListener('click', () => {
      actionsDraft.splice(actionIndex, 1);
      renderActions();
    });
    nameRow.append(nameInput, previewBtn, deleteBtn);
    card.appendChild(nameRow);

    const head = document.createElement('div');
    head.className = 'step-row step-head';
    head.innerHTML = '<span>步驟類型</span><span>文字（說話用）</span><span>次數</span><span>幅度</span><span>毫秒</span><span></span>';
    card.appendChild(head);

    (action.steps || []).forEach((step, stepIndex) => {
      const row = document.createElement('div');
      row.className = 'step-row';

      const typeSelect = document.createElement('select');
      for (const [value, label] of STEP_TYPES) {
        const option = document.createElement('option');
        option.value = value;
        option.textContent = label;
        typeSelect.appendChild(option);
      }
      typeSelect.value = step.type;
      typeSelect.addEventListener('change', () => { step.type = typeSelect.value; });

      const textInput = document.createElement('input');
      textInput.type = 'text';
      textInput.value = step.text || '';
      textInput.placeholder = '台詞';
      textInput.addEventListener('input', () => { step.text = textInput.value; });

      const numberField = (key, placeholder) => {
        const input = document.createElement('input');
        input.type = 'number';
        input.value = step[key] ?? '';
        input.placeholder = placeholder;
        input.addEventListener('input', () => {
          step[key] = input.value === '' ? undefined : Number(input.value);
        });
        return input;
      };

      const removeBtn = document.createElement('button');
      removeBtn.className = 'secondary';
      removeBtn.textContent = '✕';
      removeBtn.title = '刪除這一步';
      removeBtn.addEventListener('click', () => {
        action.steps.splice(stepIndex, 1);
        renderActions();
      });

      row.append(typeSelect, textInput, numberField('times', '次數'), numberField('amount', '幅度'), numberField('duration', '毫秒'), removeBtn);
      card.appendChild(row);
    });

    const addStepBtn = document.createElement('button');
    addStepBtn.className = 'secondary';
    addStepBtn.textContent = '＋ 新增步驟';
    addStepBtn.addEventListener('click', () => {
      action.steps = action.steps || [];
      action.steps.push({ type: 'say', text: '新台詞', duration: 1500 });
      renderActions();
    });
    card.appendChild(addStepBtn);
    container.appendChild(card);
  });
}

async function saveActions(notify = true) {
  const cleaned = actionsDraft
    .filter((action) => action.name && action.name.trim())
    .map((action) => ({
      id: action.id || `action-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      name: action.name.trim(),
      steps: (action.steps || []).map((step) => {
        const out = { type: step.type };
        if (step.text) out.text = step.text;
        if (step.times !== undefined) out.times = step.times;
        if (step.amount !== undefined) out.amount = step.amount;
        if (step.duration !== undefined) out.duration = step.duration;
        return out;
      }),
    }));
  const state = await window.petApi.saveSettings({ customActions: cleaned });
  settings = state.settings;
  if (notify) flashSaved('saved-actions');
  return state;
}

// ---- 事件綁定 ----
$('size').addEventListener('input', () => { $('size-value').textContent = $('size').value; });
$('opacity').addEventListener('input', () => { $('opacity-value').textContent = $('opacity').value; });

$('save-basic').addEventListener('click', async () => {
  await window.petApi.saveSettings({
    size: Number($('size').value),
    opacity: Number($('opacity').value) / 100,
    autoWalk: $('auto-walk').checked,
    walkIntervalSec: Math.max(5, Number($('walk-interval').value) || 20),
    phrases: $('phrases').value.split('\n').map((line) => line.trim()).filter(Boolean),
  });
  flashSaved('saved');
});

$('reset-image').addEventListener('click', async () => {
  applyState(await window.petApi.resetImage());
  flashSaved('gen-saved');
});

// ---- 給任何圖生成寵物：本機 canvas 去背 → 裁切置中 → 描邊/陰影 ----
let genSource = null; // { dataUrl, name, type }
let genResultDataUrl = null;
const GEN_MAX = 1024; // 處理時長邊上限，避免超大圖卡住
const GEN_CANVAS = 640; // 生成寵物畫布（正方形，置中）

function loadImage(dataUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = dataUrl;
  });
}

async function generatePet() {
  if (!genSource) return;
  const img = await loadImage(genSource.dataUrl);
  const scale = Math.min(1, GEN_MAX / Math.max(img.naturalWidth, img.naturalHeight));
  const work = document.createElement('canvas');
  work.width = Math.max(1, Math.round(img.naturalWidth * scale));
  work.height = Math.max(1, Math.round(img.naturalHeight * scale));
  const wctx = work.getContext('2d', { willReadFrequently: true });
  wctx.drawImage(img, 0, 0, work.width, work.height);

  if ($('gen-remove-bg').checked) {
    const imageData = wctx.getImageData(0, 0, work.width, work.height);
    window.PetGenerator.removeBackground(imageData, {
      tolerance: Number($('gen-tolerance').value),
      feather: 24,
    });
    wctx.putImageData(imageData, 0, 0);
  }

  // 裁切透明邊界
  const after = wctx.getImageData(0, 0, work.width, work.height);
  const bounds = window.PetGenerator.findBounds(after)
    || { x: 0, y: 0, width: work.width, height: work.height };

  // 置中縮放進正方形畫布，四周留邊給描邊/陰影
  const pad = 36;
  const out = document.createElement('canvas');
  out.width = GEN_CANVAS;
  out.height = GEN_CANVAS;
  const octx = out.getContext('2d');
  const fit = Math.min((GEN_CANVAS - pad * 2) / bounds.width, (GEN_CANVAS - pad * 2) / bounds.height);
  const dw = bounds.width * fit;
  const dh = bounds.height * fit;
  const dx = (GEN_CANVAS - dw) / 2;
  const dy = (GEN_CANVAS - dh) / 2;

  if ($('gen-outline').checked) {
    // 白色描邊：把主體剪影往八個方向各畫一次
    const silhouette = document.createElement('canvas');
    silhouette.width = work.width;
    silhouette.height = work.height;
    const sctx = silhouette.getContext('2d');
    sctx.drawImage(work, 0, 0);
    sctx.globalCompositeOperation = 'source-in';
    sctx.fillStyle = '#ffffff';
    sctx.fillRect(0, 0, work.width, work.height);
    const r = Math.max(3, Math.round(6 / fit));
    for (let a = 0; a < Math.PI * 2; a += Math.PI / 8) {
      octx.drawImage(silhouette, bounds.x, bounds.y, bounds.width, bounds.height,
        dx + Math.cos(a) * r * fit, dy + Math.sin(a) * r * fit, dw, dh);
    }
  }
  if ($('gen-shadow').checked) {
    octx.shadowColor = 'rgba(0,0,0,0.35)';
    octx.shadowBlur = 18;
    octx.shadowOffsetY = 10;
  }
  octx.drawImage(work, bounds.x, bounds.y, bounds.width, bounds.height, dx, dy, dw, dh);

  genResultDataUrl = out.toDataURL('image/png');
  $('gen-result').src = genResultDataUrl;
  $('gen-apply').disabled = false;
  $('gen-apply-original').disabled = false;
}

async function acceptGenImage(fileOrData, name, type) {
  const dataUrl = typeof fileOrData === 'string'
    ? fileOrData
    : await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(fileOrData);
    });
  genSource = { dataUrl, name: name || '圖片', type: type || '' };
  $('gen-original').src = dataUrl;
  $('gen-note').textContent = genSource.type === 'image/gif'
    ? '這是 GIF：生成會取第一幀變成靜態寵物；想保留動畫請按「用原圖當寵物」。'
    : '調整容差或開關會即時重新生成，滿意了按「套用為寵物」。複雜背景去背效果有限，可調容差試試。';
  await generatePet();
}

const dropZone = $('drop-zone');
dropZone.addEventListener('click', () => $('gen-file').click());
$('gen-file').addEventListener('change', (event) => {
  const file = event.target.files[0];
  if (file) acceptGenImage(file, file.name, file.type);
  event.target.value = '';
});
for (const eventName of ['dragenter', 'dragover']) {
  window.addEventListener(eventName, (event) => {
    event.preventDefault();
    dropZone.classList.add('drag-over');
  });
}
window.addEventListener('dragleave', () => dropZone.classList.remove('drag-over'));
window.addEventListener('drop', (event) => {
  event.preventDefault();
  dropZone.classList.remove('drag-over');
  const file = event.dataTransfer.files && event.dataTransfer.files[0];
  if (file && file.type.startsWith('image/')) acceptGenImage(file, file.name, file.type);
});

let genTimer = null;
function scheduleGenerate() {
  $('gen-tolerance-value').textContent = $('gen-tolerance').value;
  clearTimeout(genTimer);
  genTimer = setTimeout(() => generatePet().catch(() => {}), 120);
}
$('gen-tolerance').addEventListener('input', scheduleGenerate);
for (const id of ['gen-remove-bg', 'gen-outline', 'gen-shadow']) {
  $(id).addEventListener('change', scheduleGenerate);
}

$('gen-apply').addEventListener('click', async () => {
  if (!genResultDataUrl) return;
  applyState(await window.petApi.saveGeneratedPet(genResultDataUrl));
  flashSaved('gen-saved');
});
$('gen-apply-original').addEventListener('click', async () => {
  if (!genSource) return;
  applyState(await window.petApi.saveOriginalPet(genSource.dataUrl, genSource.type));
  flashSaved('gen-saved');
});

// 從寵物身上拖放圖片過來時，主程序會把圖片送到這裡自動生成
if (window.petApi.onGeneratorImage) {
  window.petApi.onGeneratorImage(({ dataUrl, name, type }) => {
    acceptGenImage(dataUrl, name, type).catch(() => {});
  });
}

document.querySelectorAll('[data-builtin]').forEach((button) => {
  button.addEventListener('click', () => window.petApi.triggerAction(button.dataset.builtin));
});

$('add-action').addEventListener('click', () => {
  actionsDraft.push({
    id: `action-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name: '我的新動作',
    steps: [
      { type: 'say', text: '看我的！', duration: 1500 },
      { type: 'jump', times: 2, amount: 45 },
    ],
  });
  renderActions();
});
$('save-actions').addEventListener('click', () => saveActions(true));

window.petApi.getState().then(applyState);
