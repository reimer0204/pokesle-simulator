import Tesseract from 'tesseract.js';
import Pokemon from '@/data/pokemon';
import { createBagWorker, levenshteinDistance } from './food-bag-image-reader';

const names = new Set(Pokemon.list.map((pokemon) => pokemon.candyName));
// ゲーム内で進化後の名前が表示されるアメも、保存時は既存の管理名に揃える。
const aliases = new Map([['ソーナンス', 'ソーナノ']]);

function matchName(first: string, second: string) {
  for (const text of [first, second]) {
    if (names.has(text)) return text;
    if (aliases.has(text)) return aliases.get(text);
  }
  // 濁点・半濁点の欠落や同じ文字の重複に対し、候補が一意のときだけ補う。
  const normalize = (text: string) =>
    text
      .normalize('NFD')
      .replace(/ャ/g, 'ヤ').replace(/ョ/g, 'ヨ').replace(/ュ/g, 'ユ')
      .replace(/[\u3099\u309a]/g, '')
      .replace(/(.)\1{2,}/g, '$1');
  const normalized = [normalize(first), normalize(second)];
  const exact = [...names].filter((name) =>
    normalized.some((text) => text.replace(/(.)\1+/g, '$1') === normalize(name)),
  );
  if (exact.length === 1) return exact[0];
  const candidates = [...names].filter((name) =>
    [first, second].every((text) => {
      const source = normalize(text);
      const target = normalize(name);
      return (
        source === target ||
        (target.length >= 3 &&
          source.length >= 3 &&
          source[0] === target[0] &&
          levenshteinDistance(source, target) <= 1)
      );
    }),
  );
  return candidates.length === 1 ? candidates[0] : undefined;
}

const width = 1080;
const rowHeight = 120;

type Cell = { x: number; y: number; digits: number };

// 1080px幅に揃え、各列の「のアメ」の上に名前と茶色の個数がある枠だけを使う。
function findCells({ data, height }: ImageData) {
  const cells: Cell[] = [];
  for (const x of [160, 410, 659, 909]) {
    const dark = (y: number, left: number, right: number, brown = false) => {
      let count = 0;
      for (let i = x + left; i < x + right; i++) {
        const p = (y * width + i) * 4;
        if (
          data[p + 1] < 155 &&
          (brown ? data[p] - data[p + 1] > 35 : Math.abs(data[p] - data[p + 1]) < 15)
        )
          count++;
      }
      return count;
    };
    let start = 0;
    for (let y = 100; y < height; y++) {
      if (dark(y, -40, 40) >= 3) {
        if (!start) start = y;
        continue;
      }
      const size = y - start;
      start = 0;
      if (size < 15 || size > 24) continue;
      const center = y - Math.round(size / 2);
      if (center < 111 || dark(center, -80, -40) + dark(center, 40, 80) > 2) continue;
      if (dark(center - 32, -80, 80) < 6) continue;
      if (dark(center - 96, 4, 112, true) < 4) continue;
      // 個数は右下の白い枠で中央揃え。×の左端から桁落ちを検出し、つまみの重なりも除外する。
      let left = 112;
      let covered = false;
      for (let row = center - 109; row <= center - 83; row++) {
        for (let dx = 8; dx < 108; dx++) {
          const i = (row * width + x + dx) * 4;
          if (data[i] > 245 && data[i + 1] < 205 && data[i + 2] < 100) covered = true;
          if (data[i + 1] < 145 && data[i] - data[i + 1] > 35) left = Math.min(left, dx);
        }
      }
      const digits = left < 20 ? 4 : left < 28 ? 3 : left < 37 ? 2 : 1;
      cells.push({ x, y: center, digits: covered ? 0 : digits });
    }
  }
  return cells;
}

// 名前と個数を別々に拡大し、OCRで行が抜けても元のセルの位置で照合する。
async function recognizeRows(
  worker: Tesseract.Worker,
  source: HTMLCanvasElement,
  cells: Cell[],
  numbers: boolean,
  scale: number,
) {
  const sheet = document.createElement('canvas');
  sheet.width = 800;
  sheet.height = cells.length * rowHeight;
  const ctx = sheet.getContext('2d')!;
  ctx.fillStyle = 'white';
  ctx.fillRect(0, 0, sheet.width, sheet.height);
  cells.forEach(({ x, y }, index) => {
    const w = numbers ? 114 : 190;
    ctx.drawImage(
      source,
      x - (numbers ? 0 : 95),
      y - (numbers ? 109 : 45),
      w,
      26,
      (sheet.width - w * scale) / 2,
      index * rowHeight + 60 - 13 * scale,
      w * scale,
      26 * scale,
    );
  });
  const pixels = ctx.getImageData(0, 0, sheet.width, sheet.height);
  for (let i = 0; i < pixels.data.length; i += 4) {
    const v = (pixels.data[i + 1] - 123) * 2 + 80;
    pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = v;
  }
  ctx.putImageData(pixels, 0, 0);
  await worker.setParameters({
    tessedit_pageseg_mode: Tesseract.PSM.SINGLE_BLOCK,
    tessedit_char_whitelist: numbers ? '0123456789x,' : '',
  });
  const { data } = await worker.recognize(sheet, {}, { blocks: true });
  const results = cells.map(() => '');
  for (const block of data.blocks ?? [])
    for (const paragraph of block.paragraphs) {
      for (const line of paragraph.lines) {
        const index = Math.floor((line.bbox.y0 + line.bbox.y1) / (2 * rowHeight));
        results[index] += line.text.normalize('NFKC').replace(/\s/g, '');
      }
    }
  return results;
}

export default class CandyBagImageReader {
  async read(images: Blob[], signal: AbortSignal, status: (message: string) => void) {
    const worker = await createBagWorker();
    const counts = new Map<string, number>();
    const conflicts = new Set<string>();
    let total = 0;
    try {
      for (const image of images) {
        signal.throwIfAborted();
        const bitmap = await createImageBitmap(image);
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = Math.round((bitmap.height * width) / bitmap.width);
        const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
        ctx.drawImage(bitmap, 0, 0, width, canvas.height);
        bitmap.close();
        const cells = findCells(ctx.getImageData(0, 0, width, canvas.height));
        total += cells.length;
        for (let i = 0; i < cells.length; i += 24) {
          signal.throwIfAborted();
          const batch = cells.slice(i, i + 24);
          status(`アメを解析しています（${i + 1}〜${i + batch.length} / ${cells.length}）`);
          const labels = await recognizeRows(worker, canvas, batch, false, 3);
          const retry = batch.filter((_, j) => !names.has(labels[j]));
          const alt = retry.length ? await recognizeRows(worker, canvas, retry, false, 4) : [];
          const digits = await recognizeRows(worker, canvas, batch, true, 4);
          const valid = (cell: Cell, text: string) =>
            /^x+\d{1,3}(,\d{3})?$/.test(text) && text.replace(/\D/g, '').length === cell.digits;
          const missing = batch.filter((cell, j) => !valid(cell, digits[j]));
          const fallback = missing.length
            ? await recognizeRows(worker, canvas, missing, true, 3)
            : [];
          batch.forEach((cell, j) => {
            const number = valid(cell, digits[j]) ? digits[j] : (fallback.shift() ?? '');
            const name = names.has(labels[j]) ? labels[j] : matchName(labels[j], alt.shift() ?? '');
            if (!name || !valid(cell, number)) return;
            const value = Number(number.replace(/^x+/, '').replace(',', ''));
            if (counts.has(name) && counts.get(name) !== value) conflicts.add(name);
            counts.set(name, value);
          });
        }
      }
      for (const name of conflicts) counts.delete(name);
      return { counts, total };
    } finally {
      await worker.terminate();
    }
  }
}
