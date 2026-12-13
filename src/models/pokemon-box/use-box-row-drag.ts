import { onBeforeUnmount, ref, shallowRef } from 'vue';

type Row = { index: number; top: number; bottom: number };

export function getBoxDropTarget(rows: Row[], y: number, source: number, direction: number) {
  // 進化先やミント後の行を含め、同じ個体の途中には挿入しない。
  for (let i = 0; i < rows.length; i++) {
    const { index, top } = rows[i];
    while (rows[i + 1]?.index === index) i++;
    const bottom = rows[i].bottom;
    if (y > bottom && i < rows.length - 1) continue;
    const before = y < (top + bottom) / 2;
    const slot = index + (before === direction < 0 ? 1 : 0);
    const target = slot > source ? slot - 1 : slot;
    if (target === source) return null;
    return { offset: target - source, line: before ? top : bottom };
  }
  return null;
}

export function useBoxRowDrag(move: (index: number, offset: number) => void) {
  const draggingIndex = ref<number | null>(null);
  const lineStyle = shallowRef<{ top: string; left: string; width: string } | null>(null);
  let cancel: (() => void) | undefined;
  onBeforeUnmount(() => cancel?.());

  function startDrag(event: PointerEvent, source: number, direction: number) {
    if (event.button !== 0 || !event.isPrimary || cancel) return;
    const table = (event.currentTarget as HTMLElement).closest<HTMLElement>('.sortable-table');
    const panel = table?.querySelector<HTMLElement>('.scroll');
    if (!table || !panel) return;

    // ページ切り替えで元の行が消えても、表本体でポインターを受け取り続ける。
    table.setPointerCapture(event.pointerId);
    const controller = new AbortController();
    const options = { signal: controller.signal };
    let frame = 0;
    let x = event.clientX;
    let y = event.clientY;

    function stop() {
      controller.abort();
      cancelAnimationFrame(frame);
      draggingIndex.value = null;
      lineStyle.value = null;
      cancel = undefined;
    }
    cancel = stop;

    const update = (scroll: boolean) => {
      const bounds = panel.getBoundingClientRect();
      const top = panel.querySelector('thead th')?.getBoundingClientRect().bottom ?? bounds.top;
      const bottom = bounds.top + panel.clientHeight;
      if (x < bounds.left || x > bounds.right || y < bounds.top || y > bottom) {
        lineStyle.value = null;
        return;
      }

      if (scroll) {
        const edge = Math.min(40, (bottom - top) / 3);
        const delta = Math.max(0, y - bottom + edge) - Math.max(0, top + edge - y);
        if (delta)
          panel.scrollTop += Math.sign(delta) * Math.min(16, Math.ceil(Math.abs(delta) / 3));
      }

      const rows: Row[] = [];
      panel.querySelectorAll<HTMLElement>('[data-box-index]').forEach((marker) => {
        const cell = marker.closest('td')!;
        const rect = cell.getBoundingClientRect();
        rows.push({ index: Number(marker.dataset.boxIndex), top: rect.top, bottom: rect.bottom });
      });
      const target = getBoxDropTarget(rows, Math.max(y, top), source, direction);
      lineStyle.value = target
        ? {
            top: `${Math.min(bottom, Math.max(top, target.line)) - 1}px`,
            left: `${bounds.left}px`,
            width: `${panel.clientWidth}px`,
          }
        : null;
      return target;
    };

    const schedule = () => {
      if (draggingIndex.value === null) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => update(true));
    };
    panel.addEventListener('scroll', schedule, options);
    table.addEventListener(
      'pointermove',
      (e) => {
        if (e.pointerId !== event.pointerId) return;
        x = e.clientX;
        y = e.clientY;
        if (draggingIndex.value === null && Math.hypot(x - event.clientX, y - event.clientY) < 4)
          return;
        draggingIndex.value = source;
        const page = document.elementFromPoint(x, y)?.closest<HTMLElement>('.pager .page');
        if (page && table.contains(page)) {
          lineStyle.value = null;
          if (!page.classList.contains('active')) {
            page.click();
            panel.scrollTop = 0;
          }
        }
        schedule();
      },
      options,
    );
    table.addEventListener(
      'pointerup',
      (e) => {
        if (e.pointerId !== event.pointerId) return;
        x = e.clientX;
        y = e.clientY;
        const target = draggingIndex.value !== null && update(false);
        stop();
        if (target) move(source, target.offset);
      },
      options,
    );
    table.addEventListener('lostpointercapture', stop, options);
    table.addEventListener('pointercancel', stop, options);
    window.addEventListener('blur', stop, options);
    window.addEventListener(
      'keydown',
      (e) => {
        if (e.key === 'Escape') stop();
      },
      options,
    );
  }

  return { draggingIndex, lineStyle, startDrag };
}
