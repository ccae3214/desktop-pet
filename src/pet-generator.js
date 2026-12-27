// 「給任何圖生成寵物」核心邏輯：自動去背、裁切邊界。
// 純函式、不碰 DOM，瀏覽器（window.PetGenerator）與 Node 測試共用。
(function (global) {
  'use strict';

  // 取圖片四角平均色當背景參考（每角取至多 5x5 區塊平均）
  function cornerColors(data, width, height) {
    const corners = [
      [0, 0],
      [width - 1, 0],
      [0, height - 1],
      [width - 1, height - 1],
    ];
    const size = Math.min(5, width, height);
    return corners.map(([cx, cy]) => {
      let r = 0; let g = 0; let b = 0; let count = 0;
      for (let dy = 0; dy < size; dy += 1) {
        for (let dx = 0; dx < size; dx += 1) {
          const x = cx === 0 ? dx : width - 1 - dx;
          const y = cy === 0 ? dy : height - 1 - dy;
          const i = (y * width + x) * 4;
          r += data[i]; g += data[i + 1]; b += data[i + 2]; count += 1;
        }
      }
      return [r / count, g / count, b / count];
    });
  }

  // 像素與任一背景參考色的最小色距（RGB 歐氏距離，0~441）
  function colorDistance(data, index, refs) {
    let min = Infinity;
    for (const [r, g, b] of refs) {
      const dr = data[index] - r;
      const dg = data[index + 1] - g;
      const db = data[index + 2] - b;
      const dist = Math.sqrt(dr * dr + dg * dg + db * db);
      if (dist < min) min = dist;
    }
    return min;
  }

  // 自動去背：從圖片邊界 flood fill，只移除與背景相連的區域，
  // 主體內部與背景同色的部分（例如白色肚皮）不會被挖空。
  // tolerance：色距容差（0~200，越大去得越多）；feather：邊緣羽化寬度（色距單位）。
  // 直接修改傳入的 data（RGBA），回傳 { removed, total } 統計。
  function removeBackground(image, options = {}) {
    const { data, width, height } = image;
    const tolerance = Math.max(0, Number(options.tolerance ?? 40));
    const feather = Math.max(0, Number(options.feather ?? 24));
    const refs = cornerColors(data, width, height);
    const limit = tolerance + feather;
    const visited = new Uint8Array(width * height);
    const stack = [];

    const tryPush = (x, y) => {
      if (x < 0 || y < 0 || x >= width || y >= height) return;
      const pos = y * width + x;
      if (visited[pos]) return;
      visited[pos] = 1;
      const i = pos * 4;
      if (data[i + 3] === 0) { stack.push(pos); return; }
      if (colorDistance(data, i, refs) <= limit) stack.push(pos);
    };

    for (let x = 0; x < width; x += 1) { tryPush(x, 0); tryPush(x, height - 1); }
    for (let y = 0; y < height; y += 1) { tryPush(0, y); tryPush(width - 1, y); }

    let removed = 0;
    while (stack.length) {
      const pos = stack.pop();
      const x = pos % width;
      const y = (pos - x) / width;
      const i = pos * 4;
      const dist = colorDistance(data, i, refs);
      if (dist <= tolerance) {
        data[i + 3] = 0;
        removed += 1;
      } else if (feather > 0 && dist <= limit) {
        // 羽化帶：越接近背景色越透明，邊緣不鋸齒
        const ratio = (dist - tolerance) / feather;
        data[i + 3] = Math.round(data[i + 3] * ratio);
        if (data[i + 3] === 0) removed += 1;
      }
      tryPush(x + 1, y);
      tryPush(x - 1, y);
      tryPush(x, y + 1);
      tryPush(x, y - 1);
    }
    return { removed, total: width * height };
  }

  // 找非透明像素的邊界框；全透明回傳 null
  function findBounds(image, alphaThreshold = 8) {
    const { data, width, height } = image;
    let minX = width; let minY = height; let maxX = -1; let maxY = -1;
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        if (data[(y * width + x) * 4 + 3] > alphaThreshold) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX < 0) return null;
    return { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
  }

  const api = { cornerColors, colorDistance, removeBackground, findBounds };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PetGenerator = api;
})(typeof window !== 'undefined' ? window : globalThis);
