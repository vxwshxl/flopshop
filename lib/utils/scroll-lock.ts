/**
 * One page-scroll lock shared by every modal, sheet and menu.
 *
 * Each layer used to save `body.style.overflow` and put it back on close. When
 * layers handed off (A opens B, A closes) or closed in the same commit, the last
 * one to clean up restored "hidden" and the page stayed unscrollable on desktop.
 * Counting holders makes the order irrelevant: the page unlocks when the last
 * open layer lets go.
 */
let holders = 0;

/** Locks page scroll; call the returned function to release this hold. */
export function lockScroll(): () => void {
  holders += 1;
  if (holders === 1) document.body.style.overflow = "hidden";
  let released = false;
  return () => {
    if (released) return;
    released = true;
    holders = Math.max(0, holders - 1);
    if (holders === 0) document.body.style.removeProperty("overflow");
  };
}
