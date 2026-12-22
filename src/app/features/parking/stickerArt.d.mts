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
  shapes: { d: string; fill: Ink }[];
  qr: { x: number; y: number; size: number; color: Ink };
  logo: { x: number; y: number; size: number };
};
export type StickerArt = { logo: string; designs: Record<string, StickerDesign> };

export function stickerSvg(QRCode: typeof QRCodeLib, art: StickerArt, theme: string, url: string): string;
export function stickersPdf(
  libs: { QRCode: typeof QRCodeLib; PDFLib: typeof PdfLib },
  art: StickerArt,
  stickers: { url: string }[],
  theme: string,
  mode: "home" | "shop"
): Promise<Uint8Array>;
