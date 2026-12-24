import spaceGroteskUrl from '@fontsource-variable/space-grotesk/files/space-grotesk-latin-wght-normal.woff2?url';
import plexMono400Url from '@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-400-normal.woff2?url';
import plexMono500Url from '@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-500-normal.woff2?url';
import { downloadBlob, slugify } from './download';

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return btoa(binary);
}

async function fetchAsBase64(url: string): Promise<string> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Font request failed (${response.status})`);
  return bytesToBase64(new Uint8Array(await response.arrayBuffer()));
}

let fontCssPromise: Promise<string> | null = null;

async function loadEmbeddedFontCss(): Promise<string> {
  if (!fontCssPromise) {
    fontCssPromise = (async () => {
      try {
        const [grotesk, mono400, mono500] = await Promise.all([
          fetchAsBase64(spaceGroteskUrl),
          fetchAsBase64(plexMono400Url),
          fetchAsBase64(plexMono500Url),
        ]);
        return [
          "@font-face{font-family:'Space Grotesk Variable';font-style:normal;font-weight:300 700;src:url(data:font/woff2;base64," +
            grotesk +
            ") format('woff2');}",
          "@font-face{font-family:'IBM Plex Mono';font-style:normal;font-weight:400;src:url(data:font/woff2;base64," +
            mono400 +
            ") format('woff2');}",
          "@font-face{font-family:'IBM Plex Mono';font-style:normal;font-weight:500;src:url(data:font/woff2;base64," +
            mono500 +
            ") format('woff2');}",
        ].join('');
      } catch {
        // Export still works with system fallback fonts if embedding fails.
        return '';
      }
    })();
  }
  return fontCssPromise;
}

/** Serialises the live SVG as a standalone document, optionally embedding fonts. */
export async function serializeUnifilarSvg(
  svg: SVGSVGElement,
  embedFonts = true,
): Promise<string> {
  const clone = svg.cloneNode(true) as SVGSVGElement;
  clone.setAttribute('xmlns', SVG_NAMESPACE);
  clone.removeAttribute('style');
  clone.removeAttribute('class');

  const viewBox = svg.viewBox?.baseVal;
  const width = viewBox && viewBox.width > 0 ? viewBox.width : Number(svg.getAttribute('width')) || 1200;
  const height = viewBox && viewBox.height > 0 ? viewBox.height : Number(svg.getAttribute('height')) || 500;
  clone.setAttribute('width', String(width));
  clone.setAttribute('height', String(height));

  if (embedFonts) {
    const fontCss = await loadEmbeddedFontCss();
    if (fontCss) {
      const style = document.createElementNS(SVG_NAMESPACE, 'style');
      style.textContent = fontCss;
      clone.insertBefore(style, clone.firstChild);
    }
  }

  const xml = new XMLSerializer().serializeToString(clone);
  return `<?xml version="1.0" encoding="UTF-8"?>\n${xml}`;
}

export async function downloadUnifilarSvg(
  svg: SVGSVGElement,
  projectName: string,
): Promise<void> {
  const xml = await serializeUnifilarSvg(svg, true);
  downloadBlob(
    new Blob([xml], { type: 'image/svg+xml;charset=utf-8' }),
    `cuadrolab-unifilar-${slugify(projectName)}.svg`,
  );
}

function loadImage(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Could not rasterise the single-line diagram'));
    image.src = dataUrl;
  });
}

export async function downloadUnifilarPng(
  svg: SVGSVGElement,
  projectName: string,
  scale = 2,
): Promise<void> {
  const xml = await serializeUnifilarSvg(svg, true);
  const viewBox = svg.viewBox?.baseVal;
  const width = Math.max(1, Math.round(viewBox && viewBox.width > 0 ? viewBox.width : Number(svg.getAttribute('width')) || 1200));
  const height = Math.max(1, Math.round(viewBox && viewBox.height > 0 ? viewBox.height : Number(svg.getAttribute('height')) || 500));
  const dataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(xml)}`;
  const image = await loadImage(dataUrl);

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas 2D context is not available');
  context.fillStyle = '#fbfaf6';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('Could not encode the PNG');
  downloadBlob(blob, `cuadrolab-unifilar-${slugify(projectName)}.png`);
}
