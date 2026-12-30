// Going back with a sheet open closes the sheet. The page behind it stays where it is.
// Nothing is added to the history for a sheet: an entry of its own would have to be taken out again whenever the sheet is closed in
// another way, and that comes too late when the sheet leads to another page. So the step back is undone instead, and the app never hears of it.

export interface OpenSheet {
  close: () => void;
  /** Its own step in the history opened it, as a note's does. Then going back closes it by itself. */
  byAddress: boolean;
}

export function createSheetBack(history: { go: (by: number) => void }) {
  const sheets: OpenSheet[] = [];
  let returning = false;
  return {
    add(sheet: OpenSheet): () => void {
      sheets.push(sheet);
      return () => {
        const i = sheets.indexOf(sheet);
        if (i !== -1) sheets.splice(i, 1);
      };
    },
    /** True when the step was for the sheet alone, and nobody else is to hear of it. */
    moved(back: boolean): boolean {
      if (returning) { returning = false; return true; }
      const top = sheets.at(-1);
      if (top === undefined || top.byAddress || !back) return false;
      returning = true;
      history.go(1);
      top.close();
      return true;
    },
  };
}
