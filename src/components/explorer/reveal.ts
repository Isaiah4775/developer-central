/**
 * Scroll the tree the minimum amount needed to show a row, keeping a small
 * margin so its focus ring never sits against the clipped edge of the list.
 */
export function revealRow(container: HTMLElement, row: HTMLElement): void {
  const view = container.getBoundingClientRect();
  const box = row.getBoundingClientRect();
  const pad = 8;

  if (box.top < view.top + pad) {
    container.scrollTop -= view.top + pad - box.top;
  } else if (box.bottom > view.bottom - pad) {
    container.scrollTop += box.bottom - (view.bottom - pad);
  }
}
