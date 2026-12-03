/** The count's slot in a Find pill, in px (app.css .find-pill__count). */
export const COUNT_SLOT = 76;

let canvas: HTMLCanvasElement | undefined;

/**
 * Whether `input`'s text is wider than the field less the count's slot: on a
 * phone the count sits inside the field, and steps aside for a long query.
 */
export function crowdsCount(input: HTMLInputElement): boolean {
  const ctx = (canvas ??= document.createElement('canvas')).getContext('2d');
  if (!ctx || !input.clientWidth) return false;
  const style = getComputedStyle(input);
  ctx.font = `${style.fontSize} ${style.fontFamily}`;
  const room = input.clientWidth - parseFloat(style.paddingLeft) - COUNT_SLOT - 8;
  return ctx.measureText(input.value).width > room;
}
