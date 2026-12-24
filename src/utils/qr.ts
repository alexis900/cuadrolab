import qrcode from 'qrcode-generator';

export type QrResult =
  | { ok: true; dataUrl: string; modules: number }
  | { ok: false; reason: 'tooLarge' };

/**
 * Generates a crisp, self-contained SVG data URL for a QR code. Using an SVG
 * data URL keeps labels sharp on paper and independent from the network.
 */
export function createQrDataUrl(text: string): QrResult {
  try {
    const qr = qrcode(0, 'L');
    qr.addData(text);
    qr.make();
    const svg = qr.createSvgTag({ cellSize: 4, margin: 1, scalable: true });
    return {
      ok: true,
      dataUrl: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`,
      modules: qr.getModuleCount(),
    };
  } catch {
    return { ok: false, reason: 'tooLarge' };
  }
}
