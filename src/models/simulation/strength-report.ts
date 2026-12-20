import { mean, type Row } from './strength';
import Pokemon from '../../data/pokemon';
import type { PokemonBoxType } from '@/type';

export function stats(rows: Row[]) {
  const scores = rows.map((r) => r.score).sort((a, b) => a - b);
  return {
    average: mean(scores),
    low: mean(scores.slice(0, Math.ceil(scores.length / 5))),
    min: scores[0],
    max: scores[scores.length - 1],
    energy: mean(rows.map((r) => r.energy)),
    berry: mean(rows.map((r) => r.berry)),
    cooking: mean(rows.map((r) => r.cooking)),
    skill: mean(rows.map((r) => r.skill)),
    count: rows.length,
  };
}

export function memberStats(rows: Row[], box: PokemonBoxType[], types: string[]) {
  const entries = box.map((p) => ({
    index: p.index,
    name: p.name,
    lv: p.lv,
    berry: Pokemon.map[p.name].berry.name,
    wins: 0,
    near: 0,
    match: 0,
    weak: 0,
    meals: types.map(() => 0),
  }));
  const chances: Record<string, number> = {};
  const lowCount = Math.ceil(rows.length / 5);
  rows.forEach((r, i) => {
    for (const berry of r.berries) chances[berry] = (chances[berry] ?? 0) + 1;
    for (const index of r.candidates) entries[index].near++;
    for (const index of r.members) {
      const p = entries[index];
      p.wins++;
      if (r.berries.includes(p.berry)) p.match++;
      if (i < lowCount) p.weak++;
      p.meals[types.indexOf(r.meal)]++;
    }
  });
  return entries.map((p) => ({ ...p, chances: chances[p.berry] ?? 0, lowCount }));
}

// 端末に直近の1件だけ保持。ボックスと計算条件の一致を確認してから表示する。
export async function strengthCache(key: string, value?: unknown) {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('box-strength', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('results');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    return await new Promise<any>((resolve, reject) => {
      const tx = db.transaction('results', value ? 'readwrite' : 'readonly');
      const store = tx.objectStore('results');
      const request = value ? store.put({ key, value }, 'last') : store.get('last');
      tx.oncomplete = () =>
        resolve(!value && request.result?.key === key ? request.result.value : null);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}
