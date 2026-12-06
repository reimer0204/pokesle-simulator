const GENERATED_AT_KEY = '__generatedAt';

export function readEvaluateTableGeneratedAt(db: IDBDatabase) {
  return new Promise<number>((resolve, reject) => {
    const request = db.transaction('evaluate').objectStore('evaluate').get(GENERATED_AT_KEY);
    request.onsuccess = () => {
      const generatedAt = request.result?.generatedAt ?? 0;
      if (Number.isSafeInteger(generatedAt) && generatedAt >= 0) resolve(generatedAt);
      else reject(new Error('厳選基準の生成時刻が不正です'));
    };
    request.onerror = () => reject(request.error);
  });
}

export function setEvaluateTableGeneratedAt(table: any, generatedAt: number) {
  // ポケモン一覧のObject.keys/Object.entriesにはメタデータを混ぜない。
  Object.defineProperty(table, 'generatedAt', { value: generatedAt, configurable: true });
  return table;
}

export function restoreEvaluateTable(records: any[]) {
  const result: any = {};
  let generatedAt = 0;
  for (const record of records) {
    if (record.keyPath === GENERATED_AT_KEY) {
      if (!Number.isSafeInteger(record.generatedAt) || record.generatedAt <= 0)
        throw new Error('厳選基準の生成時刻が不正です');
      generatedAt = record.generatedAt;
      continue;
    }
    result[record.name] ??= {};
    result[record.name][record.lv] ??= {};
    result[record.name][record.lv][record.foodCombination] = Object.fromEntries(
      ['energy', 'berry', 'food', 'skill', 'food1', 'food2', 'food3'].map((key) => [
        key,
        record[key],
      ]),
    );
  }
  // 旧テーブルも使用できる。次の生成成功時には必ず正の生成時刻になる。
  return setEvaluateTableGeneratedAt(result, generatedAt);
}

export function saveEvaluateTable(db: IDBDatabase, records: any[]) {
  return new Promise<number>((resolve, reject) => {
    const transaction = db.transaction('evaluate', 'readwrite');
    const store = transaction.objectStore('evaluate');
    let generatedAt: number;
    const previous = store.get(GENERATED_AT_KEY);
    previous.onsuccess = () => {
      // 同一ミリ秒の再生成や端末時計の巻き戻りでも前回の結果を再利用しない。
      const previousTime = Number.isSafeInteger(previous.result?.generatedAt)
        ? previous.result.generatedAt
        : 0;
      generatedAt = Math.max(Date.now(), previousTime + 1);
      store.clear();
      for (const item of records) {
        store.add({ keyPath: `${item.name}_${item.lv}_${item.foodCombination}`, ...item });
      }
      store.add({ keyPath: GENERATED_AT_KEY, generatedAt });
    };
    transaction.oncomplete = () => resolve(generatedAt);
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () =>
      reject(transaction.error ?? new Error('厳選基準の保存を中断しました'));
  });
}
