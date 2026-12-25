type Size = { w: number; h: number };
export type SheetLayout = Size & { bleed: number; gap: number; cols: number; rows: number; perSheet: number; /** mm between two cut lines */ between: number };
export function sheetLayout(sticker: Size, sheet: Size): SheetLayout | null;
