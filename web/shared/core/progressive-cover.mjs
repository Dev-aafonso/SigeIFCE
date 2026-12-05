const bindings = new WeakMap();
const filePlaceholders = new WeakMap();
const recentPlaceholders = new Map();
const MAX_PLACEHOLDERS = 64;

export function safeCoverUrl(value) {
  if (typeof value !== 'string' || !value.trim()) return '';
  try {
    const url = new URL(value.trim(), location.origin);
    return (url.protocol === 'https:' || url.origin === location.origin) && !url.username && !url.password &&
      ['http:', 'https:'].includes(url.protocol) ? url.href : '';
  } catch { return ''; }
}

function placeholderFor(url, provided) {
  if (typeof provided === 'string' && provided.length <= 6000 &&
      /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(provided)) return provided;
  const providedUrl = safeCoverUrl(provided);
  if (providedUrl) return providedUrl;
  if (recentPlaceholders.has(url)) return recentPlaceholders.get(url);
  const parsed = new URL(url, location.origin);
  if (parsed.origin === location.origin && parsed.pathname.startsWith('/assets/event-covers/') &&
      /\.(jpe?g|png|webp)$/i.test(parsed.pathname) && !parsed.pathname.endsWith('.blur.jpg')) {
    return parsed.pathname + '.blur.jpg';
  }
  return '';
}

function setBackground(frame, value) {
  frame.style.removeProperty('--cover-placeholder');
  if (!value) return;
  const escaped = value.replace(/["\\\r\n\f]/g, character => encodeURIComponent(character));
  frame.style.setProperty('--cover-placeholder', 'url("' + escaped + '")');
}

function makePlaceholder(image) {
  const width = image.naturalWidth;
  const height = image.naturalHeight;
  if (!width || !height) return '';
  const scale = Math.min(1, 24 / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext('2d');
  if (!context) return '';
  try {
    context.fillStyle = '#174f3c';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.5);
  } catch { return ''; } // Cross-origin images without CORS cannot be sampled.
}

export function placeholderForFile(file) {
  if (!filePlaceholders.has(file)) {
    const objectUrl = URL.createObjectURL(file);
    const image = new Image();
    image.src = objectUrl;
    filePlaceholders.set(file, image.decode()
      .then(() => makePlaceholder(image), () => '')
      .finally(() => URL.revokeObjectURL(objectUrl)));
  }
  return filePlaceholders.get(file);
}

export async function compactJpegCover(file) {
  if (file.type !== 'image/jpeg' || file.size <= 256 * 1024) return file;

  try {
    const bitmap = await createImageBitmap(file);
    try {
      const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext('2d', { alpha: false });
      if (!context) return file;
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const compact = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', .84));
      return compact?.type === 'image/jpeg' && compact.size < file.size
        ? new File([compact], file.name, { type: 'image/jpeg' })
        : file;
    } finally {
      bitmap.close();
    }
  } catch {
    // Browsers without a compatible decoder can still use the normal upload.
    return file;
  }
}

export function showProgressiveCover(frame, url, providedPlaceholder) {
  const image = frame.querySelector('img');
  bindings.get(frame)?.abort();
  frame.classList.remove('loaded', 'loading');
  setBackground(frame, '');
  if (!url) {
    image.hidden = true;
    image.removeAttribute('src');
    return;
  }

  const controller = new AbortController();
  bindings.set(frame, controller);
  const { signal } = controller;
  const placeholder = placeholderFor(url, providedPlaceholder);
  setBackground(frame, placeholder);
  frame.classList.add('loading');
  image.hidden = false;
  const loaded = () => {
    if (!image.naturalWidth || image.currentSrc !== image.src || signal.aborted) return;
    frame.classList.remove('loading');
    frame.classList.add('loaded');
    controller.abort();
    if (!placeholder && !url.startsWith('blob:')) {
      const generated = makePlaceholder(image);
      if (generated) {
        if (recentPlaceholders.size >= MAX_PLACEHOLDERS) recentPlaceholders.delete(recentPlaceholders.keys().next().value);
        recentPlaceholders.set(url, generated);
      }
    }
  };
  const failed = () => {
    if (signal.aborted) return;
    frame.classList.remove('loading');
    image.hidden = true;
    controller.abort();
  };
  image.addEventListener('load', loaded, { signal });
  image.addEventListener('error', failed, { signal });
  image.src = url;
  if (image.complete && image.naturalWidth) loaded();
}
