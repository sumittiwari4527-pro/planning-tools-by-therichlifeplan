type Size = { w: number; h: number };
export type SheetLayout = Size & { bleed: number; cols: number; rows: number; perSheet: number };
export function sheetLayout(sticker: Size, sheet: Size): SheetLayout | null;
