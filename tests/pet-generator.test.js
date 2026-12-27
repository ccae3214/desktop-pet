// 去背核心測試：node --test tests/
const { test } = require('node:test');
const assert = require('node:assert');
const { removeBackground, findBounds } = require('../src/pet-generator');

// 合成測試圖：白底，中央紅色方塊，方塊內有一塊白色（與背景同色但不相連）
function syntheticImage() {
  const width = 40;
  const height = 40;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4;
      let rgb = [255, 255, 255];
      if (x >= 10 && x < 30 && y >= 10 && y < 30) rgb = [220, 40, 40];
      if (x >= 17 && x < 23 && y >= 17 && y < 23) rgb = [255, 255, 255];
      [data[i], data[i + 1], data[i + 2], data[i + 3]] = [...rgb, 255];
    }
  }
  return { data, width, height };
}

const alphaAt = (img, x, y) => img.data[(y * img.width + x) * 4 + 3];

test('去背：背景變透明、主體保留、主體內同色不被挖空', () => {
  const img = syntheticImage();
  const { removed, total } = removeBackground(img, { tolerance: 40 });
  assert.strictEqual(alphaAt(img, 0, 0), 0, '左上角背景應透明');
  assert.strictEqual(alphaAt(img, 39, 39), 0, '右下角背景應透明');
  assert.strictEqual(alphaAt(img, 12, 12), 255, '紅色主體應保留');
  assert.strictEqual(alphaAt(img, 20, 20), 255, '主體內白色不應被挖空');
  assert.ok(removed > 0 && removed < total, '應只移除一部分像素');
});

test('裁切邊界：去背後邊界框貼合主體', () => {
  const img = syntheticImage();
  removeBackground(img, { tolerance: 40 });
  const bounds = findBounds(img);
  assert.deepStrictEqual(bounds, { x: 10, y: 10, width: 20, height: 20 });
});

test('容差為 0 時只去完全同色背景', () => {
  const img = syntheticImage();
  removeBackground(img, { tolerance: 0, feather: 0 });
  assert.strictEqual(alphaAt(img, 0, 0), 0);
  assert.strictEqual(alphaAt(img, 12, 12), 255);
});
