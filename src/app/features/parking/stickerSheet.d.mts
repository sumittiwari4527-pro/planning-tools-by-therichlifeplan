type Size = { w: number; h: number };
export type Sheet = Size & { /** White space around every sticker instead of stickers that touch */ spaced?: boolean };
export type SheetLayout = Size & { bleed: number; gap: number; /** mm between two cut lines, 0 when stickers touch */ between: number; cols: number; rows: number; perSheet: number };
export function sheetLayout(sticker: Size, sheet: Sheet): SheetLayout | null;
