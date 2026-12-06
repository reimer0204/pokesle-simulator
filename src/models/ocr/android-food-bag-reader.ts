import { findFoodViewport, foodScrollDistance, joinFoodFrames } from './food-bag-screenshot';

const port = 23721;
type Move =
  | { type: 'tap' | 'back'; x: number; y: number }
  | { type: 'scroll'; x: number; y: number; toY: number };

function nextScreenshot(socket: WebSocket, signal: AbortSignal, move?: Move | 'capture') {
  return new Promise<Blob>((resolve, reject) => {
    const finish = (error: Error | null, image?: Blob) => {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      socket.onmessage = null;
      socket.onclose = null;
      if (error) reject(error);
      else resolve(image!);
    };
    const abort = () => finish(new DOMException('取得を中断しました。', 'AbortError'));
    const timer = setTimeout(
      () => finish(new Error('専用アプリからの画像取得がタイムアウトしました。')),
      25_000,
    );
    signal.addEventListener('abort', abort, { once: true });
    socket.onclose = () => finish(new Error('専用アプリとの接続が切れました。'));
    socket.onmessage = ({ data }) => {
      if (data instanceof Blob) finish(null, data);
      else {
        try {
          const { message } = JSON.parse(data);
          finish(new Error(message || '専用アプリが画像を取得できませんでした。'));
        } catch {
          finish(new Error('専用アプリから不明な応答を受信しました。'));
        }
      }
    };
    if (signal.aborted) abort();
    else if (move) {
      if (socket.readyState === WebSocket.OPEN)
        socket.send(typeof move === 'string' ? move : JSON.stringify(move));
      else finish(new Error('専用アプリとの接続が切れました。'));
    }
  });
}

async function connect(session: string, signal: AbortSignal) {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    signal.throwIfAborted();
    const socket = new WebSocket(`ws://127.0.0.1:${port}/food-bag?session=${session}`);
    let opened = false;
    socket.onopen = () => {
      opened = true;
    };
    const first = nextScreenshot(socket, signal);
    try {
      return { socket, first: await first };
    } catch (error) {
      socket.close();
      signal.throwIfAborted();
      if (opened) throw error;
      await new Promise((resolve) => setTimeout(resolve, 750));
    }
  }
  throw new Error('専用アプリに接続できません。最新版のexeとプロトコル登録を確認してください。');
}

async function screenshotCanvas(image: Blob) {
  const bitmap = await createImageBitmap(image);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    if (canvas.width >= canvas.height) throw new Error('スマートフォンを縦向きにしてください。');
    canvas.getContext('2d', { willReadFrequently: true })!.drawImage(bitmap, 0, 0);
    return canvas;
  } finally {
    bitmap.close();
  }
}

export async function captureAndroidFoodBag(
  signal: AbortSignal,
  onStatus: (message: string) => void,
  onFailedFrame: (image: Blob) => void,
) {
  const session = Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
  window.location.href = `pokesle-adb-screenshot://capture?mode=food-bag&port=${port}&session=${session}`;
  onStatus(
    '専用アプリへの接続を待っています。起動・ローカルネットワークへのアクセスを許可してください。',
  );
  const { socket, first } = await connect(session, signal);
  const close = () => socket.close();
  signal.addEventListener('abort', close, { once: true });
  let releaseReader: (() => Promise<void>) | undefined;
  let latestImage = first;
  try {
    const { default: FoodBagImageReader } = await import('./food-bag-image-reader');
    const reader = new FoodBagImageReader();
    releaseReader = () => reader.terminate();
    const capture = async (move: Move | 'capture') => {
      latestImage = await nextScreenshot(socket, signal, move);
      return screenshotCanvas(latestImage);
    };
    let canvas = await screenshotCanvas(first);
    let frame: ReturnType<typeof findFoodViewport> = null;
    let loadingRetries = 0;
    let unknownScreenRetries = 0;
    for (let step = 0; step < 7; step++) {
      signal.throwIfAborted();
      onStatus('スマートフォンの画面を確認しています');
      const labels = await reader.readScreenLabels(canvas);
      // 通信を伴う画面遷移中は、端末に入力せず描画完了を待つ。
      if (labels.some((label) => /NowLoading/i.test(label.text.replace(/\s/g, '')))) {
        if (++loadingRetries > 15) {
          throw new Error('スマートフォンの画面読み込みが完了しませんでした。');
        }
        await new Promise((resolve) => setTimeout(resolve, 1000));
        canvas = await capture('capture');
        step--;
        continue;
      }
      loadingRetries = 0;
      const find = (
        pattern: RegExp,
        x0: number,
        x1: number,
        y0: number,
        y1: number,
        candidates = labels,
      ) => {
        for (const label of candidates) {
          const x = (label.x0 + label.x1) / (2 * canvas.width);
          const y = (label.y0 + label.y1) / (2 * canvas.height);
          if (
            x >= x0 &&
            x <= x1 &&
            y >= y0 &&
            y <= y1 &&
            pattern.test(label.text.replace(/\s/g, ''))
          ) {
            return { x, y };
          }
        }
      };
      const bagTitle = find(/^バッグ$/, 0.12, 0.55, 0.04, 0.24);
      const foodTab = find(/^食材$/, 0.06, 0.32, 0.1, 0.35);
      const toolTab = find(/どうぐ$/, 0.34, 0.63, 0.1, 0.35);
      const isBag = Boolean(bagTitle || (foodTab && toolTab));
      frame = isBag ? findFoodViewport(canvas) : null;
      if (frame) break;

      const menuTitle = find(/^(メイン)?メニュー$/, 0.12, 0.88, 0.03, 0.34);
      const readLabel = async (pattern: RegExp, x0: number, x1: number, y0: number, y1: number) =>
        find(
          pattern,
          x0,
          x1,
          y0,
          y1,
          await reader.readScreenLabels(canvas, {
            left: Math.round(canvas.width * x0),
            top: Math.round(canvas.height * y0),
            width: Math.round(canvas.width * (x1 - x0)),
            height: Math.round(canvas.height * (y1 - y0)),
          }),
        );
      // メインメニュー全体ではバッグの枠やアイコンに文字が混ざるため、確認済みの
      // メニュー画面からラベルだけを切り出して再認識する。
      const bagLabel = /^バッグ$/;
      const bagButton =
        menuTitle &&
        (find(bagLabel, 0.04, 0.48, 0.18, 0.83) ??
          (await readLabel(bagLabel, 0.25, 0.43, 0.73, 0.79)));
      if (isBag && foodTab) canvas = await capture({ type: 'tap', ...foodTab });
      else if (bagButton) canvas = await capture({ type: 'tap', ...bagButton });
      else {
        const menuLabel = /^メニュー$/;
        const menuButton =
          !menuTitle &&
          (find(menuLabel, 0.4, 0.72, 0.87, 0.96) ??
            (await readLabel(menuLabel, 0.44, 0.67, 0.9, 0.95)));
        if (menuButton) {
          canvas = await capture({ type: 'tap', ...menuButton });
          unknownScreenRetries = 0;
          continue;
        }
        const backLabel = /^(もどる|戻る)$/;
        const backButton =
          find(backLabel, 0.03, 0.3, 0.68, 0.96) ??
          (await readLabel(backLabel, 0.07, 0.23, 0.9, 0.95));
        if (!backButton) {
          if (++unknownScreenRetries <= 2) {
            canvas = await capture('capture');
            step--;
            continue;
          }
          throw new Error(
            '操作できる画面を確認できません。ホーム画面または食材バッグを表示してください。',
          );
        }
        canvas = await capture({ type: 'back', ...backButton });
      }
      unknownScreenRetries = 0;
    }
    if (!frame) throw new Error('食材バッグに移動できませんでした。');

    const swipe = async (
      previous: NonNullable<ReturnType<typeof findFoodViewport>>,
      down: boolean,
    ) => {
      const height = previous.canvas.height;
      const range = previous.bottom - previous.top;
      const upper = (previous.top + range * 0.38) / height;
      const lower = (previous.bottom - range * 0.38) / height;
      const next = findFoodViewport(
        await capture({
          type: 'scroll',
          x: 0.5,
          y: down ? lower : upper,
          toY: down ? upper : lower,
        }),
      );
      if (!next) throw new Error('食材バッグの表示を確認できなくなりました。');
      return next;
    };
    const isAtTop = async (current: NonNullable<ReturnType<typeof findFoodViewport>>) => {
      const { canvas, top } = current;
      // 先頭ではタブの下にバッグのイラストと「バッグ - 食材」見出しが並ぶ。
      // スクロール途中に見える同じ見出しは、先頭位置の範囲から外れる。
      const labels = await reader.readScreenLabels(canvas, {
        left: Math.round(canvas.width * 0.04),
        top: top + Math.round(canvas.width * 0.55),
        width: Math.round(canvas.width * 0.4),
        height: Math.round(canvas.width * 0.11),
      });
      return labels.some((label) => /^バッグ[-－ー]食材$/.test(label.text.replace(/\s/g, '')));
    };
    onStatus('食材バッグの先頭に移動しています');
    for (let step = 0; !(await isAtTop(frame)); step++) {
      if (step >= 12) throw new Error('食材バッグの先頭を確認できませんでした。');
      frame = await swipe(frame, false);
    }
    onStatus('食材バッグの末尾まで撮影しています');
    const frames = [{ frame, offset: 0 }];
    for (let step = 0; step < 12; step++) {
      const previous = frames[frames.length - 1];
      let next = await swipe(previous.frame, true);
      let distance: number;
      try {
        distance = foodScrollDistance(previous.frame, next);
      } catch {
        const settled = findFoodViewport(await capture('capture'));
        if (!settled) throw new Error('食材バッグの表示を確認できなくなりました。');
        next = settled;
        distance = foodScrollDistance(previous.frame, next);
      }
      if (distance === 0) return await joinFoodFrames(frames);
      frames.push({ frame: next, offset: previous.offset + distance });
    }
    throw new Error('食材バッグの末尾を確認できませんでした。');
  } catch (error) {
    if (!signal.aborted) onFailedFrame(latestImage);
    throw error;
  } finally {
    signal.removeEventListener('abort', close);
    close();
    await releaseReader?.();
  }
}
