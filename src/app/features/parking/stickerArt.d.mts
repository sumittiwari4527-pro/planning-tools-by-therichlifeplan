import type QRCodeLib from "qrcode";
import type * as PdfLib from "pdf-lib";

type Ink = { rgb: string; cmyk: number[] };
export type StickerDesign = {
  label: string;
  note: string;
  mm: { w: number; h: number };
  w: number;
  h: number;
  bg: Ink;
  outline: string;
  notches: string;
  shapes: { d: string; fill: Ink; brand?: boolean }[];
  number: { x: number; y: number; size: number; align: string; fill: Ink; brandShift?: number };
  qr: { x: number; y: number; size: number; color: Ink };
  logo: { x: number; y: number; size: number };
};
export type StickerArt = { logo: string; digits: { width: number; d: Record<string, string> }; designs: Record<string, StickerDesign> };

export function stickerSvg(QRCode: typeof QRCodeLib, art: StickerArt, theme: string, url: string, number?: number): string;
export function stickerNumber(n: number): string;
export function stickersPdf(
  libs: { QRCode: typeof QRCodeLib; PDFLib: typeof PdfLib },
  art: StickerArt,
  stickers: { url: string; number?: number }[],
  theme: string,
  mode: "home" | "shop" | "sheet",
  sheet?: { w: number; h: number; spaced?: boolean }
): Promise<Uint8Array>;
