const AVATAR_PATH = '/users/me/avatar';
const PHOTO_CHANGE = 'sige:profile-photo';
let accountId;
let loading;
let photoUrl;

function publicarFoto(blob) {
  const previous = photoUrl;
  photoUrl = blob ? URL.createObjectURL(blob) : undefined;
  document.dispatchEvent(new Event(PHOTO_CHANGE));
  if (previous) URL.revokeObjectURL(previous);
}

export function carregarFotoDaSessao(id) {
  if (id === accountId) return;
  accountId = id;
  loading?.abort();
  publicarFoto();
  if (!id) return;
  const request = loading = new AbortController();
  void fetch(AVATAR_PATH, { signal: request.signal, cache: 'no-store' })
    .then(response => response.status === 200 && response.headers.get('Content-Type') === 'image/jpeg'
      ? response.blob() : null)
    .then(blob => { if (!request.signal.aborted && blob?.size) publicarFoto(blob); })
    .catch(() => {});
}

export function acompanharFoto(render, signal) {
  const update = () => render(photoUrl);
  update();
  document.addEventListener(PHOTO_CHANGE, update, { signal });
}

export function exibirFoto(image, src) {
  image.onerror = () => { image.hidden = true; };
  image.hidden = !src;
  if (src) image.src = src;
  else image.removeAttribute('src');
}

export async function salvarFotoDaConta(id, blob) {
  const data = blob ? new FormData() : undefined;
  data?.set('avatar', blob, 'perfil.jpg');
  const response = await fetch(AVATAR_PATH, {
    method: blob ? 'PATCH' : 'DELETE', body: data, cache: 'no-store',
  });
  if (response.status !== 204) {
    const result = await response.json().catch(() => null);
    throw new Error(typeof result?.message === 'string' && response.status < 500
      ? result.message : 'Não foi possível atualizar a foto. Tente novamente.');
  }
  if (id === accountId) {
    loading?.abort();
    publicarFoto(blob);
  }
}
