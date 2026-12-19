// プレゼントは50%で4個。厳選でのエナジー換算とチームの獲得数で共用する。
export const PRESENT_CANDY = 4 * 0.5;

// ミュウの追加効果は、ゆびをふるの抽選先にかかわらず発動ごとに1回。
export function getMewCandy(pokemonNo: number, activations: number) {
  return pokemonNo === 151 ? activations * (1 + 3 * 0.3) : 0;
}
