export interface AppleCell { column: number; row: number; span: 1 | 2 }

/**
 * Where Apple Home puts each tile of a room.
 *
 * Tiles run left to right in rows. A row with a two-high tile in it is two high
 * throughout, and small tiles in it pair up in one column (Blinds over Lights,
 * between two thermostats). A row of only small tiles is one high.
 * `grid-auto-flow` cannot do this: row flow puts the pair side by side, column
 * flow needs to know how many rows there are.
 *
 * @param tall whether each tile, in order, is two high
 */
export function packAppleTiles(tall: readonly boolean[], columns: number): AppleCell[] {
  const cells: AppleCell[] = [];
  const width = Math.max(1, Math.floor(columns));
  let row = 1;
  let i = 0;
  while (i < tall.length) {
    if (!tall.slice(i, i + width).includes(true)) {
      for (let column = 1; column <= width && i < tall.length; column++, i++) cells.push({ column, row, span: 1 });
      row += 1;
      continue;
    }
    for (let column = 1; column <= width && i < tall.length; column++) {
      if (tall[i]) { cells.push({ column, row, span: 2 }); i++; continue; }
      cells.push({ column, row, span: 1 });
      i++;
      if (i < tall.length && !tall[i]) { cells.push({ column, row: row + 1, span: 1 }); i++; }
    }
    row += 2;
  }
  return cells;
}
