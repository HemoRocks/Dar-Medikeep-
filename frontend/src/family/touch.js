/**
 * FAMILY: touch-screen helpers.
 *
 * A searchable dropdown puts the on-screen keyboard up as soon as it is
 * tapped; on a phone that halves the screen and the dialog jumps. Lists up
 * to SHORT_LIST options open without it.
 */
export const SHORT_LIST = 12;

export function isCoarsePointer() {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches
  );
}
