import { onBeforeUnmount, reactive, ref } from 'vue';
import FoodBagReadPopup from '../../components/food-bag-read-popup.vue';
import { Food } from '../../data/food_and_cooking';
import config from '../config';
import Popup from '../popup/popup';
import { captureAndroidBag } from './android-food-bag-reader';

export function useFoodBagReader(onRead?: () => void) {
  const foodBagBusy = ref(false);
  let closeFoodBagPopup: (() => void) | undefined;

  async function readFoodBagImageSource(image: Blob) {
    // OCRライブラリは読み取り時だけ読み込む。
    const { default: FoodBagImageReader } = await import('@/models/ocr/food-bag-image-reader');
    const reader = new FoodBagImageReader();
    try {
      return await reader.read(image);
    } finally {
      await reader.terminate();
    }
  }

  async function readFoodBag(
    getImage: (
      signal: AbortSignal,
      onStatus: (message: string) => void,
      onFailedFrame: (image: Blob) => void,
    ) => Promise<Blob>,
    message: string,
  ) {
    if (foodBagBusy.value) return;

    const state = reactive({ message, detail: '', imageUrl: '', error: '' });
    const popup = Popup.show(FoodBagReadPopup, { state });
    const controller = new AbortController();
    foodBagBusy.value = true;
    closeFoodBagPopup = () => {
      if (controller.signal.aborted) return;
      controller.abort();
      popup.popup.close();
    };
    void popup.then(() => {
      controller.abort();
      if (state.imageUrl) URL.revokeObjectURL(state.imageUrl);
      closeFoodBagPopup = undefined;
      foodBagBusy.value = false;
    });

    try {
      const image = await getImage(
        controller.signal,
        (detail) => {
          state.detail = detail;
        },
        (frame) => {
          state.imageUrl = URL.createObjectURL(frame);
        },
      );
      if (controller.signal.aborted) return;
      state.imageUrl = URL.createObjectURL(image);
      state.message = 'スクリーンショットから食材数を取得しています';
      state.detail = '';

      const result = await readFoodBagImageSource(image);
      if (controller.signal.aborted) return;
      if (result.foodList.length === 0) {
        throw new Error('スクリーンショットから食材数を読み取れませんでした。');
      }
      const foodNumMap = new Map(result.foodList.map((food) => [food.name, food.num]));
      for (const food of Food.list)
        config.foodDefaultNum[food.name] = foodNumMap.get(food.name) ?? 0;
      config.foodUnlimited = false;
      closeFoodBagPopup?.();
      onRead?.();
    } catch (exception) {
      if (controller.signal.aborted) return;
      console.error(exception);
      state.error =
        (exception instanceof Error ? exception.message : String(exception ?? '')) ||
        '食材バッグのスクショを読み取れませんでした。';
    }
  }

  async function readFoodBagImage(event: Event) {
    const input = event.target as HTMLInputElement;
    const image = input.files?.[0];
    // 同じ画像を選び直した場合にもchangeが発火するよう、処理開始後に選択内容をクリアする。
    input.value = '';
    if (!image) return;

    await readFoodBag(async () => image, 'スクリーンショットから食材数を取得しています');
  }

  function captureFoodBagFromPhone() {
    return readFoodBag(captureAndroidBag, 'スマートフォンからスクリーンショットを取得しています');
  }

  onBeforeUnmount(() => closeFoodBagPopup?.());

  return { foodBagBusy, readFoodBagImage, captureFoodBagFromPhone };
}
