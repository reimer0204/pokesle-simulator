type BagFrame = {
  canvas: HTMLCanvasElement;
  top: number;
  bottom: number;
};

// タブの選択線と固定フッターの間だけがスクロールする。
export function findFoodViewport(canvas: HTMLCanvasElement): BagFrame | null {
  const { width, height } = canvas;
  const context = canvas.getContext('2d')!;
  const { data } = context.getImageData(0, 0, width, height);
  const orange = (x: number, y: number, minRed: number, maxBlue: number) => {
    const index = 4 * (y * width + Math.floor(width * x));
    return data[index] >= minRed && data[index + 1] >= 130 && data[index + 2] <= maxBlue;
  };

  let top = 0;
  for (let y = Math.floor(height * 0.13); y < height * 0.46; y++) {
    if ([0.05, 0.12, 0.22, 0.32].every((x) => orange(x, y, 245, 40))) top = y + 1;
  }
  if (!top) return null;

  for (let y = Math.floor(height * 0.73); y < height * 0.95; y++) {
    if ([0.08, 0.2, 0.4, 0.6, 0.8, 0.92].every((x) => orange(x, y, 225, 135))) {
      return { canvas, top, bottom: y };
    }
  }
  return null;
}

export function foodScrollDistance(previous: BagFrame, next: BagFrame) {
  const { width, height } = previous.canvas;
  if (
    next.canvas.width !== width ||
    next.canvas.height !== height ||
    Math.abs(previous.top - next.top) > 3 ||
    Math.abs(previous.bottom - next.bottom) > 3
  )
    throw new Error('食材バッグの表示位置が変わりました。');

  const top = Math.max(previous.top, next.top);
  const rows = Math.min(previous.bottom, next.bottom) - top;
  const columns = 28;
  const strip = document.createElement('canvas');
  strip.width = columns;
  strip.height = rows;
  const context = strip.getContext('2d', { willReadFrequently: true })!;
  function sample(frame: BagFrame) {
    context.drawImage(frame.canvas, 0, top, width, rows, 0, 0, columns, rows);
    return context.getImageData(0, 0, columns, rows).data;
  }
  const a = sample(previous);
  const b = sample(next);
  const stride = columns * 4;
  const margin = Math.ceil(rows * 0.06);
  if (a.every((channel, index) => Math.abs(channel - b[index]) <= 2)) return 0;

  function score(shift: number) {
    let difference = 0;
    let count = 0;
    const begin = margin + Math.max(0, -shift);
    const end = rows - margin - Math.max(0, shift);
    for (let y = begin; y < end; y += 7) {
      for (let x = 4; x < stride - 4; x += 4) {
        const i = (y + shift) * stride + x;
        const j = y * stride + x;
        const weight = Math.min(a[i + 2], b[j + 2]) < 225 ? 1 : 0;
        difference +=
          weight *
          (Math.abs(a[i] - b[j]) + Math.abs(a[i + 1] - b[j + 1]) + Math.abs(a[i + 2] - b[j + 2]));
        count += weight;
      }
    }
    return count > 15 ? difference / count : Infinity;
  }

  if (score(0) < 2.5) return 0;
  let bestShift = 0;
  let bestScore = Infinity;
  const limit = Math.floor(rows * 0.68);
  for (let shift = 1; shift <= limit; shift++) {
    const current = score(shift);
    if (current < bestScore) {
      bestShift = shift;
      bestScore = current;
    }
  }
  if (bestScore > 12 || bestShift === 0) {
    throw new Error(
      'スクロール前後の重なりを確認できませんでした。画面に触れずに再試行してください。',
    );
  }
  return bestShift;
}

export async function joinFoodFrames(frames: { frame: BagFrame; offset: number }[]) {
  const { width, height } = frames[0].frame.canvas;
  const last = frames[frames.length - 1];
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height + last.offset;
  const context = canvas.getContext('2d')!;
  let start = 0;
  frames.forEach(({ frame, offset }, index) => {
    const next = frames[index + 1];
    // 重複範囲の中央で切り替え、端のフェードを合成画像の途中に残さない。
    const end = next
      ? Math.floor((next.frame.top + next.offset + frame.bottom + offset) / 2)
      : canvas.height;
    const size = end - start;
    context.drawImage(frame.canvas, 0, start - offset, width, size, 0, start, width, size);
    start = end;
  });
  return await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) =>
      blob ? resolve(blob) : reject(new Error('食材バッグの画像を合成できませんでした。')),
    );
  });
}
