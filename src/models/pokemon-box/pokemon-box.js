import { reactive, watch } from 'vue';
import { Food, Cooking } from '../../data/food_and_cooking';
import Nature from '../../data/nature';
import Pokemon from '../../data/pokemon';
import SubSkill from '../../data/sub-skill';
import config, { prepareSyncedConfig } from '../config.ts';
import { BOX_SHEET_COLUMNS, createConfigRows, getSyncConfig, isConfigRow, readConfigRows } from '../config-sync';
import { callWithEvaluateCache } from './evaluate-result-cache';
import { PromiseLocker } from '../promise-locker'

class PokemonBox {
  static _time = null;
  static _list = [];  // ポケモン一覧
  static watch = ref(0);
  static gsExportPromiseLocker = reactive(new PromiseLocker())
  static importingSpreadsheet = false;
  static configExportTimer = null;

  static get list() {
    return [...this._list.map((x,i ) => ({ ...x, index: i, original: x }))];
  }

  static load() {
    try {
      let obj = JSON.parse(localStorage.getItem('pokemonBox'))
      this._time = obj.time ? new Date(obj.time) : new Date(),
      this._list = obj.list ?? [];
      for(let item of this._list) {
        delete item.original;
      }
    } catch(e) {
      this._list = [];
    }
    return this._list;
  }

  static check(pokemon) {
    if (Pokemon.map[pokemon.name] == null) throw '知らないポケモン';
    if (!(0 < pokemon.lv)) throw '知らないレベル';
    if (pokemon.foodList.some(food => Food.map[food] == null) && !Pokemon.map[pokemon.name].kaihou) throw '知らない食材';
    if (pokemon.foodList.length != 3 && !Pokemon.map[pokemon.name].kaihou) throw '食材が3つじゃない';
    if (pokemon.subSkillList.some(subSkill => SubSkill.map[subSkill] == null) && !Pokemon.map[pokemon.name].kaihou) throw '知らないサブスキル';
    if (pokemon.subSkillList.length != 5 && !Pokemon.map[pokemon.name].kaihou) throw 'サブスキルが5つじゃない';
    if (Nature.map[pokemon.nature] == null) throw '知らないせいかく';

    return true;
  }

  static post(pokemon, index = null, insertTo = null) {
    if (Pokemon.map[pokemon.name] == null) throw '知らないポケモン';
    if (!(0 < pokemon.lv)) throw '知らないレベル';
    if (pokemon.foodList.some(food => Food.map[food] == null) && !Pokemon.map[pokemon.name].kaihou) throw '知らない食材';
    if (pokemon.subSkillList.some(subSkill => SubSkill.map[subSkill] == null) && !Pokemon.map[pokemon.name].kaihou) throw '知らないサブスキル';
    if (Nature.map[pokemon.nature] == null) throw '知らないせいかく';

    pokemon = JSON.parse(JSON.stringify(pokemon));
    pokemon.skillLv = Number(pokemon.skillLv) || null

    let newIndex = index ?? this._list.length;
    if (insertTo != null && insertTo !== '') {
      newIndex = Math.max(0, Math.min(insertTo - 1, this._list.length))
    }
    if (index == null) {
      pokemon = {
        name: pokemon.name,
        lv: pokemon.lv,
        skillLv: pokemon.skillLv,
        foodList: pokemon.foodList,
        subSkillList: pokemon.subSkillList,
        nature: pokemon.nature,
        shiny: pokemon.shiny,
        memo: pokemon.memo,
        favorite: pokemon.favorite,
        candyBoostTarget: !!pokemon.candyBoostTarget,
        sleepTime: pokemon.sleepTime,
        fix: pokemon.fix,
      };
    } else if (0 <= index && index < this._list.length) {
      this._list.splice(index, 1)
    }
    this._list.splice(newIndex, 0, pokemon)
    this.save();
  }

  static setCandyBoostTarget(index, checked) {
    const pokemon = this._list[index];
    if (!pokemon || !!pokemon.candyBoostTarget === checked) return;
    pokemon.candyBoostTarget = checked;
    this.save();
  }

  static move(index, move) {
    if (index != null && 0 <= index + move && index + move < this._list.length) {
      let [item] = this._list.splice(index, 1);
      this._list.splice(index + move, 0, item)
      this.save();
    }
  }

  static delete(...index) {
  // 後ろのインデックスのものから削除する(前から削除するとずれるため)
    const sortedIndexes = index.filter(i => i != null).sort((a, b) => b - a);
    if (sortedIndexes.length) {
      for (const i of sortedIndexes) {
        this._list.splice(i, 1);
      }
      this.save();
    }
  }

  static save(time = null, autoExport = true) {
    this._time = time ? new Date(time) : new Date();
    localStorage.setItem('pokemonBox', JSON.stringify({
      time: this._time.toISOString(),
      list: this._list.map(x => ({ ...x, index: undefined })),
    }))
    if (autoExport && config.pokemonBox.gs.autoExport) {
      PokemonBox.exportGoogleSpreadsheet();
    }
    this.watch.value = +new Date();
  }

  static import(text) {

    this._list = text.split('\n').map(line => {
      let cells = line.split('\t')
      cells.unshift('');

      let boxPokemon = {
        name: cells[config.pokemonBox.tsv.name],
        lv: Number(cells[config.pokemonBox.tsv.lv]),
        skillLv: Number(cells[config.pokemonBox.tsv.skillLv]) || null,
        subSkillList: [
          cells[config.pokemonBox.tsv.subSkillList[0]],
          cells[config.pokemonBox.tsv.subSkillList[1]],
          cells[config.pokemonBox.tsv.subSkillList[2]],
          cells[config.pokemonBox.tsv.subSkillList[3]],
          cells[config.pokemonBox.tsv.subSkillList[4]],
        ],
        nature: cells[config.pokemonBox.tsv.nature],
        shiny: !!cells[config.pokemonBox.tsv.shiny],
        fix: Number(cells[config.pokemonBox.tsv.fix]) || null,
        sleepTime: Number(cells[config.pokemonBox.tsv.sleepTime]) || null,
        training: Number(cells[config.pokemonBox.tsv.training]) || null,
        nextExp: Number(cells[config.pokemonBox.tsv.nextExp]) || null,
        memo: cells[config.pokemonBox.tsv.memo] || null,
        favorite: !!cells[config.pokemonBox.tsv.favorite],
        candyBoostTarget: cells[config.pokemonBox.tsv.candyBoostTarget]?.trim() === '1',
      }

      let pokemon = Pokemon.map[boxPokemon.name];
      if (!pokemon) return null;

      if (config.pokemonBox.tsv.foodABC) {
        let m = /(A)([AB])([ABC])/.exec(cells[config.pokemonBox.tsv.foodABC]);
        if (m) {
          boxPokemon.foodList = [m[1], m[2], m[3]].map(c => pokemon.foodList[c.charCodeAt(0) - 65].name)
        }
      }
      if (config.pokemonBox.tsv.foodList[0] && config.pokemonBox.tsv.foodList[1] && config.pokemonBox.tsv.foodList[2]) {
        boxPokemon.foodList =  [
          cells[config.pokemonBox.tsv.foodList[0]],
          cells[config.pokemonBox.tsv.foodList[1]],
          cells[config.pokemonBox.tsv.foodList[2]],
        ]
      }

      if (!boxPokemon.lv) return null;
      if (!pokemon.kaihou) {
        if (!boxPokemon.foodList.every(x => Food.map[x])) return null;
        if (!boxPokemon.subSkillList.every(x => SubSkill.map[x])) return null;
      }
      if (!boxPokemon.nature) return null;

      return boxPokemon;
    }).filter(x => x != null)

    this.save();
  }
  
  static async exportGoogleSpreadsheet() {
    if (config.pokemonBox.gs.url) {
      clearTimeout(this.configExportTimer);
      return this.gsExportPromiseLocker.wait(async () => {
        try {
          const url = config.pokemonBox.gs.url;
          const sheet = config.pokemonBox.gs.sheet;
          const time = new Date();
          let configRows;
          if (config.pokemonBox.gs.syncConfig) {
            configRows = createConfigRows(config);
          } else {
            // シート全体を書き換える既存GASでも、同期を無効にした端末が設定を消さない。
            const response = await fetch(`${url}?sheet=${encodeURIComponent(sheet)}`);
            if (!response.ok) throw new Error('設定行の保持に失敗しました');
            const rows = await response.json();
            if (!Array.isArray(rows) || !rows.every(Array.isArray))
              throw new Error('不正なシート形式です');
            configRows = rows
              .filter(isConfigRow)
              .map((row) => Array.from({ length: BOX_SHEET_COLUMNS }, (_, i) => row[i] ?? ''));
          }
          const form = new FormData();
          form.append(
            'json',
            JSON.stringify({
              sheet,
              pokemonList: [
                [time.toISOString(), ...new Array(BOX_SHEET_COLUMNS - 1).fill('')],
                ...this.list.map((pokemon) => [
                  pokemon.name,
                  pokemon.lv,
                  null, // 所持数を出力していたが削除したため欠番
                  pokemon.skillLv,
                  ...[...pokemon.foodList, '', '', ''].slice(0, 3),
                  ...[...pokemon.subSkillList, '', '', '', '', ''].slice(0, 5),
                  pokemon.nature,
                  pokemon.shiny ? 1 : null,
                  pokemon.fix,
                  pokemon.sleepTime,
                  pokemon.training ?? null,
                  pokemon.nextExp ?? null,
                  pokemon.memo ?? null,
                  pokemon.favorite ?? null,
                  pokemon.candyBoostTarget ? 1 : null,
                ]),
                ...configRows,
              ],
            }),
          );

          const response = await fetch(url, { method: 'post', body: form });
          if (!response.ok || (await response.json()) !== true)
            throw new Error('書き込みに失敗しました');
          // 送信中に編集されたローカルデータの更新日時は巻き戻さない。
          if (!this._time || time >= this._time) this.save(time, false);
        } catch (e) {
          console.error(e);
          alert('エクスポートに失敗しました');
        }
      });
    }
  }

  static async importGoogleSpreadsheet(auto = false) {
    if (!config.pokemonBox.gs.url) return;

    try {
      const response = await fetch(
        `${config.pokemonBox.gs.url}?sheet=${encodeURIComponent(config.pokemonBox.gs.sheet)}`,
      );
      if (!response.ok) throw new Error('スプレッドシートの取得に失敗しました');
      let rowList = await response.json();
      if (!Array.isArray(rowList) || !rowList.length || !rowList.every(Array.isArray))
        throw new Error('不正なシート形式です');

      let [time] = rowList.shift();
      if (!Number.isFinite(new Date(time).getTime())) throw new Error('更新日時が不正です');
      if (auto && !(new Date(time) > this._time)) return;
      const savedConfig = config.pokemonBox.gs.syncConfig ? readConfigRows(rowList) : null;
      const nextConfig = savedConfig ? prepareSyncedConfig(savedConfig) : null;

      let newList = rowList
        .map((row) => {
          let boxPokemon = {
            name: row[0],
            lv: Number(row[1]),
            // bag: Number(row[2]) || null, // 所持数を出力していたが削除したため欠番
            skillLv: Number(row[3]) || null,
            foodList: [row[4], row[5], row[6]],
            subSkillList: [row[7], row[8], row[9], row[10], row[11]],
            nature: row[12],
            shiny: !!row[13],
            fix: row[14] || null,
            sleepTime: Number(row[15]) || null,
            training: Number(row[16]) || null,
            nextExp: Number(row[17]) || null,
            memo: row[18] || null,
            favorite: !!row[19],
            candyBoostTarget: row[20] === true || Number(row[20]) === 1,
          };

          let pokemon = Pokemon.map[boxPokemon.name];
          if (!pokemon) return null;

          if (!boxPokemon.lv) return null;
          if (!pokemon.kaihou) {
            if (!boxPokemon.foodList.every((x) => Food.map[x])) return null;
            if (!boxPokemon.subSkillList.every((x) => SubSkill.map[x])) return null;
          }
          if (!boxPokemon.nature) return null;

          return boxPokemon;
        })
        .filter((x) => x != null);

      const settingMessage = nextConfig ? '同期対象の設定も上書きします。' : '';
      const message = auto
        ? `スプレッドシートに新しいデータがあります。${newList.length}件のポケモンをインポートします。${settingMessage}よろしいですか？`
        : `今のボックス情報をクリアし、新しく${newList.length}件のポケモンをインポートします。${settingMessage}よろしいですか？`;
      if (confirm(message)) {
        clearTimeout(this.configExportTimer);
        this.importingSpreadsheet = true;
        try {
          if (nextConfig) config.save(nextConfig);
          this._list = newList;
          this.save(time, false);
          return true;
        } finally {
          this.importingSpreadsheet = false;
        }
      }
    } catch (e) {
      console.error(e);
      alert(`インポートに失敗しました。${e instanceof Error ? e.message : ''}`);
    }
  }

  static async simulation(boxPokemonList, multiWorker, evaluateTable, config, progressCounter, setConfig = true, withAssist = true, { useEvaluateCache = false } = {}) {
    let clonedConfig = JSON.parse(JSON.stringify(config))

    let [setConfigProgress, stepA, stepB] = progressCounter.split(
      setConfig ? 1 : 0,
      1,
      withAssist ? 2 : 0,
      withAssist ? 1 : 0,
    )

    if (setConfig) {
      await multiWorker.call(
        setConfigProgress,
        () => ({ type: 'config', config: clonedConfig })
      )
    }

    const basicParameters = (i, length) => {
      let startIndex = Math.floor(boxPokemonList.length * i / length);
      let endIndex = Math.floor(boxPokemonList.length * (i + 1) / length);
      return {
        i,
        type: 'basic',
        pokemonList: boxPokemonList.slice(startIndex, endIndex),
        evaluateTable,
      }
    };
    // キャッシュの読み書きは、ボックス画面が明示的に有効にした場合だけ行う。
    let pokemonList = (await (useEvaluateCache
      ? callWithEvaluateCache(
          multiWorker,
          stepA,
          basicParameters,
          clonedConfig,
          evaluateTable,
          boxPokemonList,
          this.list,
        )
      : multiWorker.call(stepA, basicParameters)
    )).flat(1);

    if (!withAssist) return pokemonList;

    return (await multiWorker.call(
      stepB,
      (i) => {
        return {
          type: 'assist',
          pokemonList: pokemonList.slice(
            Math.floor(pokemonList.length * i / config.workerNum),
            Math.floor(pokemonList.length * (i + 1) / config.workerNum),
          ),
          basedPokemonList: pokemonList,
        }
      }
    )).flat(1);
  }
}

PokemonBox.load();

watch(
  () => JSON.stringify(getSyncConfig(config)),
  () => {
    clearTimeout(PokemonBox.configExportTimer);
    if (
      PokemonBox.importingSpreadsheet ||
      !config.pokemonBox.gs.syncConfig ||
      !config.pokemonBox.gs.autoExport ||
      !config.pokemonBox.gs.url
    )
      return;
    PokemonBox.configExportTimer = setTimeout(() => {
      if (
        config.pokemonBox.gs.syncConfig &&
        config.pokemonBox.gs.autoExport &&
        config.pokemonBox.gs.url
      ) {
        PokemonBox.save();
      }
    }, 1000);
  },
  { flush: 'sync' },
);

export default PokemonBox;
