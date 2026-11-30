// Client-side image pipeline (D-31): crop, resize, re-encode to WebP (also strips EXIF/GPS), content hash.

async function loadBitmap(file: Blob): Promise<ImageBitmap | HTMLImageElement> {
  if ('createImageBitmap' in window) {
    try {
      return await createImageBitmap(file, { imageOrientation: 'from-image' } as ImageBitmapOptions);
    } catch {
      /* fall through */
    }
  }
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('IMAGE_DECODE_FAILED'));
    img.src = URL.createObjectURL(file);
  });
}

function dims(src: ImageBitmap | HTMLImageElement) {
  return 'naturalWidth' in src ? { w: src.naturalWidth, h: src.naturalHeight } : { w: src.width, h: src.height };
}

async function render(src: ImageBitmap | HTMLImageElement, aspect: number, width: number, quality: number): Promise<Blob> {
  const { w, h } = dims(src);
  let sw = w;
  let sh = Math.round(w / aspect);
  if (sh > h) {
    sh = h;
    sw = Math.round(h * aspect);
  }
  const sx = Math.round((w - sw) / 2);
  const sy = Math.round((h - sh) / 2);
  const outW = Math.min(width, sw);
  const outH = Math.round(outW / aspect);
  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const g = canvas.getContext('2d');
  if (!g) throw new Error('CANVAS_UNAVAILABLE');
  g.imageSmoothingQuality = 'high';
  g.drawImage(src as CanvasImageSource, sx, sy, sw, sh, 0, 0, outW, outH);
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/webp', quality));
  if (blob && blob.type === 'image/webp') return blob;
  // Safari < 16 cannot encode WebP: fall back to JPEG (bucket allows it).
  const jpeg = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', quality));
  if (!jpeg) throw new Error('ENCODE_FAILED');
  return jpeg;
}

export async function sha8(blob: Blob): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  return Array.from(new Uint8Array(buf)).slice(0, 4).map((b) => b.toString(16).padStart(2, '0')).join('');
}

export type MenuImage = { full: Blob; thumb: Blob; hash: string; ext: 'webp' | 'jpg' };

/** Menu item photo: 4:3, 960 px (≤ ~120 KB) and 320 px (≤ ~30 KB). */
export async function prepareMenuImage(file: File): Promise<MenuImage> {
  if (!file.type.startsWith('image/') || file.type === 'image/svg+xml') throw new Error('IMAGE_TYPE');
  const src = await loadBitmap(file);
  let full = await render(src, 4 / 3, 960, 0.78);
  if (full.size > 160_000) full = await render(src, 4 / 3, 960, 0.62);
  const thumb = await render(src, 4 / 3, 320, 0.72);
  return { full, thumb, hash: await sha8(full), ext: full.type === 'image/webp' ? 'webp' : 'jpg' };
}

/** Brand images: logo 1:1 (512) or cover 16:9 (1280). */
export async function prepareBrandImage(file: File, kind: 'logo' | 'cover'): Promise<{ blob: Blob; hash: string; ext: string }> {
  const src = await loadBitmap(file);
  const blob = kind === 'logo' ? await render(src, 1, 512, 0.85) : await render(src, 16 / 9, 1280, 0.72);
  return { blob, hash: await sha8(blob), ext: blob.type === 'image/webp' ? 'webp' : 'jpg' };
}

/** Staff avatar: square 256 px (≤ 512 KB bucket limit). */
export async function prepareAvatar(file: File): Promise<{ blob: Blob; hash: string; ext: string }> {
  const src = await loadBitmap(file);
  const blob = await render(src, 1, 256, 0.8);
  return { blob, hash: await sha8(blob), ext: blob.type === 'image/webp' ? 'webp' : 'jpg' };
}
