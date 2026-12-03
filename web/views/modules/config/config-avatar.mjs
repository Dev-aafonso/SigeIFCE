import { acompanharFoto, exibirFoto, salvarFotoDaConta } from '../../../shared/account/profile-photo.mjs';

const FORMATS = new Set(['image/jpeg', 'image/png', 'image/webp']);
const PHOTO_SIZE = 256;

async function prepararImagem(file) {
  if (!FORMATS.has(file.type) || file.size > 8 * 1024 * 1024) {
    throw new Error('Escolha uma imagem JPG, PNG ou WebP de até 8 MB.');
  }
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error('Não foi possível abrir a imagem. Escolha outro arquivo.');
  });
  try {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = PHOTO_SIZE;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('Não foi possível preparar a foto neste navegador.');
    const side = Math.min(bitmap.width, bitmap.height);
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, PHOTO_SIZE, PHOTO_SIZE);
    ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, PHOTO_SIZE, PHOTO_SIZE);
    return await new Promise((resolve, reject) => {
      canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Não foi possível preparar a foto.')), 'image/jpeg', .86);
    });
  } finally {
    bitmap.close();
  }
}

export function prepararFoto(root, signal) {
  const form = root.querySelector('#config-form-foto');
  const image = root.querySelector('#config-foto-perfil');
  const input = form.querySelector('input');
  const choose = form.querySelector('#config-escolher-foto');
  const save = form.querySelector('#config-salvar-foto');
  const discard = form.querySelector('#config-descartar-foto');
  const remove = form.querySelector('#config-remover-foto');
  const feedback = root.querySelector('#config-foto-feedback');
  let account;
  let savedUrl;
  let previewUrl;
  let pending;
  let busy = false;

  function update() {
    exibirFoto(image, previewUrl || savedUrl);
    choose.textContent = savedUrl ? 'Trocar foto' : 'Escolher foto';
    for (const button of [choose, save, discard, remove]) button.disabled = busy;
    save.hidden = discard.hidden = !pending;
    remove.hidden = !savedUrl || Boolean(pending);
  }

  function setPreview(blob) {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = blob ? URL.createObjectURL(blob) : undefined;
    pending = blob;
    update();
  }

  function status(text, error = false) {
    feedback.dataset.state = error ? 'error' : 'info';
    feedback.textContent = text;
  }

  acompanharFoto(url => { savedUrl = url; update(); }, signal);
  signal.addEventListener('abort', () => { if (previewUrl) URL.revokeObjectURL(previewUrl); }, { once: true });
  choose.addEventListener('click', () => input.click());
  input.addEventListener('change', async () => {
    const file = input.files[0];
    input.value = '';
    if (!file || busy) return;
    busy = true;
    update();
    status('Preparando a foto…');
    try {
      const blob = await prepararImagem(file);
      if (signal.aborted) return;
      setPreview(blob);
      status('Confira o recorte e salve a foto.');
    } catch (error) {
      if (!signal.aborted) status(error.message, true);
    } finally {
      busy = false;
      if (!signal.aborted) update();
    }
  });
  discard.addEventListener('click', () => {
    setPreview();
    status('Seleção descartada.');
    choose.focus();
  });

  async function submit(blob) {
    if (busy || !account) return;
    busy = true;
    update();
    status(blob ? 'Salvando sua foto…' : 'Removendo sua foto…');
    try {
      await salvarFotoDaConta(account, blob);
      if (signal.aborted) return;
      setPreview();
      status(blob ? 'Foto do perfil salva.' : 'Foto do perfil removida.');
    } catch (error) {
      if (!signal.aborted) status(error.message, true);
    } finally {
      busy = false;
      if (!signal.aborted) {
        update();
        if (document.activeElement === document.body) choose.focus();
      }
    }
  }

  form.addEventListener('submit', event => {
    event.preventDefault();
    if (pending) void submit(pending);
  });
  remove.addEventListener('click', () => void submit());
  return id => { account = id; };
}
