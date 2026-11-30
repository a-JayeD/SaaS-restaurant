// QR codes are generated client-side from the stable public menu URL (D-18). No login is involved.
import QRCode from 'qrcode';

export type QrStyle = { dark: string; light: string; margin: number; ecc: 'M' | 'Q' | 'H' };
export const defaultQrStyle: QrStyle = { dark: '#0B1220', light: '#FFFFFF', margin: 2, ecc: 'Q' };

export function qrDataUrl(url: string, size: number, style: QrStyle = defaultQrStyle): Promise<string> {
  return QRCode.toDataURL(url, {
    width: size, margin: style.margin, errorCorrectionLevel: style.ecc, color: { dark: style.dark, light: style.light },
  });
}

/** A printable/downloadable PNG card: QR + restaurant name + short instruction. */
export async function qrCardPng(url: string, title: string, subtitle: string, style: QrStyle = defaultQrStyle): Promise<Blob> {
  const W = 1240;
  const H = 1748;   // A6 at ~300 dpi
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#FFFFFF';
  g.fillRect(0, 0, W, H);
  g.fillStyle = style.dark;
  g.textAlign = 'center';
  g.font = '700 84px "Inter Variable", "Noto Sans Bengali Variable", sans-serif';
  wrapText(g, title, W / 2, 210, W - 160, 96);
  const qr = new Image();
  qr.src = await qrDataUrl(url, 940, style);
  await qr.decode();
  g.drawImage(qr, (W - 940) / 2, 380, 940, 940);
  g.font = '600 54px "Noto Sans Bengali Variable", "Inter Variable", sans-serif';
  g.fillText(subtitle, W / 2, 1440);
  g.font = '500 40px "Inter Variable", sans-serif';
  g.fillStyle = '#475467';
  g.fillText(url.replace(/^https?:\/\//, ''), W / 2, 1530);
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG_FAILED'))), 'image/png'));
}

function wrapText(g: CanvasRenderingContext2D, text: string, x: number, y: number, maxWidth: number, lineHeight: number) {
  const words = text.split(/\s+/);
  let line = '';
  let yy = y;
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (g.measureText(test).width > maxWidth && line) {
      g.fillText(line, x, yy);
      line = w;
      yy += lineHeight;
    } else line = test;
  }
  g.fillText(line, x, yy);
}

export function downloadBlob(blob: Blob, filename: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
