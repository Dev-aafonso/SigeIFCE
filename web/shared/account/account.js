
const API_ROUTES = {
  profile: "/users/me",
  password: "/users/me/password",
  logout: "/auth/logout",
};

const STORAGE_KEYS = {
  token: "sige_access_token",
  user: "sige_user",
};

const ROLE_DETAILS = {
  ADMIN: ["Administrador", "badge-adm"],
  ADM: ["Administrador", "badge-adm"],
  ORGANIZADOR: ["Organizador", "badge-adm"],
  GESTOR: ["Gestor / Professor", "badge-gestor"],
  PROFESSOR: ["Professor", "badge-gestor"],
  ALUNO: ["Aluno", "badge-aluno"],
};

const getUser = () => {
  try {
    const user = JSON.parse(localStorage.getItem(STORAGE_KEYS.user) || "{}");
    return user && typeof user === "object" ? user : {};
  } catch (error) {
    console.error("Não foi possível ler os dados locais do usuário.", error);
    return {};
  }
};

const roleDetails = (role) => ROLE_DETAILS[role] || ["Usuário", "badge-aluno"];
const userName = (user) => user.name || user.nome || user.email || "Usuário";
const escapeHtml = (value) =>
  String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");

function createLocalAvatar(name) {
  const initials = String(name || "Usuario")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("") || "U";

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96"><rect width="96" height="96" rx="48" fill="#166534"/><text x="48" y="56" font-family="Arial,sans-serif" font-size="32" font-weight="600" text-anchor="middle" fill="#ffffff">${initials}</text></svg>`;
  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
}
function updateProfileDisplay(user) {
  const name = userName(user);
  const [role, badge] = roleDetails(user.role);
  const avatar = createLocalAvatar(name);
  const profileFields = [
    ["nome-usuario", name],
    ["avatar-usuario", avatar],
    ["cargo-usuario", role],
    ["nome-usuario-modal", name],
    ["avatar-usuario-modal", avatar],
    ["cargo-usuario-modal", role],
  ];

  profileFields.forEach(([id, value]) => {
    const element = document.getElementById(id);
    if (!element) return;
    if (id.startsWith("avatar-")) {
      element.src = value;
      element.alt = `Iniciais de ${name}`;
    } else {
      element.textContent = value;
    }
  });

  ["cargo-usuario", "cargo-usuario-modal"].forEach((id) => {
    const element = document.getElementById(id);
    if (element) element.className = `cargo-perfil ${badge}`;
  });
}

function setMessage(element, text, type = "") {
  if (!element) return;
  element.textContent = text;
  element.className = `mensagem-conta ${type}`.trim();
}

async function requestApi(url, options, { requireJson = false } = {}) {
  const token = localStorage.getItem(STORAGE_KEYS.token);
  const headers = {
    Accept: "application/json",
    ...(options.body ? { "Content-Type": "application/json" } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };

  let response;
  try {
    response = await fetch(url, { ...options, credentials: options.credentials || "same-origin", headers });
  } catch {
    throw new Error(
      "Não foi possível conectar à API. Verifique sua conexão e tente novamente.",
    );
  }

  const text = await response.text();
  const contentType = response.headers.get("content-type") || "";
  let data = {};

  if (text && contentType.includes("application/json")) {
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error("A API retornou uma resposta JSON inválida.");
    }
  } else if (text) {
    if (requireJson) {
      throw new Error("O servidor não confirmou a operação.");
    }
    data.message = new DOMParser()
      .parseFromString(text, "text/html")
      .body.textContent.trim();
  }

  if (!response.ok) {
    const messages = {
      400: "Confira os dados informados e tente novamente.",
      401: "Sua sessão expirou. Entre novamente para continuar.",
      403: "Você não tem permissão para realizar esta operação.",
      404: "A operação solicitada não está disponível.",
      409: "Não foi possível concluir a operação com os dados atuais.",
    };
    throw new Error(
      messages[response.status] ||
        "Não foi possível concluir a solicitação. Tente novamente mais tarde.",
    );
  }
  return data;
}

function renderAccountView(dialog, title, description, content) {
  dialog.querySelector(".cabecalho-modal h3").textContent = title;
  dialog.querySelector(".cabecalho-modal p")?.replaceChildren(description);
  dialog.querySelector(".corpo-modal").innerHTML = content;
}

function backButton() {
  return '<button type="button" class="botao-opcao-modal botao-voltar-conta" data-account-action="home">Voltar ao perfil</button>';
}

async function openProfileForm(dialog) {
  let user = getUser();
  try { user = { ...user, ...await requestApi(API_ROUTES.profile, {}) }; } catch (error) { window.sigeNotify?.("Não foi possível carregar seus dados. Tente novamente.", "erro"); return; }
  if (!dialog.open) return;
  renderAccountView(
    dialog,
    "Meus Dados",
    "Atualize as informações da sua conta.",
    `
        <form id="form-dados-conta" class="formulario-conta">
            <div class="grupo-formulario">
                <label for="nome-conta">Nome completo *</label>
                <input id="nome-conta" name="name" type="text" value="${escapeHtml(user.name || user.nome || "")}" autocomplete="name" required>
            </div>
            <div class="grupo-formulario">
                <label for="email-conta">E-mail *</label>
                <input id="email-conta" name="email" type="email" value="${escapeHtml(user.email || "")}" autocomplete="email" required>
            </div>
            <div class="grupo-formulario"><label for="matricula-conta">Matrícula no SUAP</label><input id="matricula-conta" name="enrollmentNumber" maxlength="100" value="${escapeHtml(user.enrollmentNumber || '')}"></div>
            <div class="grupo-formulario"><label for="curso-conta">Curso</label><input id="curso-conta" name="course" maxlength="150" value="${escapeHtml(user.course || '')}"></div>
            <div class="grupo-formulario"><label for="campus-conta">Campus</label><input id="campus-conta" name="campus" maxlength="150" value="${escapeHtml(user.campus || '')}"></div>
            <p id="mensagem-dados-conta" class="mensagem-conta" role="alert" aria-live="polite"></p>
            <button class="botao-primario" type="submit">Salvar alterações</button>
            ${backButton()}
        </form>
    `,
  );
  dialog
    .querySelector("#form-dados-conta")
    .addEventListener("submit", saveProfile);
}

function accountPasswordField(id, name, label, autocomplete, minLength = 1) {
  return `
    <div class="grupo-formulario">
      <label for="${id}">${label} *</label>
      <div class="campo-senha-conta">
        <input id="${id}" name="${name}" type="password" autocomplete="${autocomplete}" minlength="${minLength}" maxlength="128" required>
        <button type="button" class="botao-olho-conta" data-account-action="toggle-password" aria-controls="${id}" aria-pressed="false" aria-label="Mostrar senha: ${label}" data-password-label="${label}">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
            <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7S2 12 2 12Z"/>
            <circle cx="12" cy="12" r="3"/>
            <path class="traco-olho-conta" d="m3 3 18 18"/>
          </svg>
        </button>
      </div>
    </div>
  `;
}

function toggleAccountPassword(button, visible) {
  const input = button.closest('.campo-senha-conta').querySelector('input');
  input.type = visible ? 'text' : 'password';
  button.setAttribute('aria-pressed', String(visible));
  button.setAttribute('aria-label', (visible ? 'Ocultar senha: ' : 'Mostrar senha: ') + button.dataset.passwordLabel);
}

function openPasswordForm(dialog) {
  renderAccountView(
    dialog,
    "Alterar Senha",
    "Informe sua senha atual e escolha uma nova senha.",
    `
        <form id="form-alterar-senha" class="formulario-conta">
            ${accountPasswordField('senha-atual-conta', 'currentPassword', 'Senha atual', 'current-password')}
            ${accountPasswordField('nova-senha-conta', 'newPassword', 'Nova senha', 'new-password', 6)}
            ${accountPasswordField('confirmacao-senha-conta', 'passwordConfirmation', 'Confirme a nova senha', 'new-password', 6)}
            <p id="mensagem-alterar-senha" class="mensagem-conta" role="alert" aria-live="polite"></p>
            <button class="botao-primario" type="submit">Atualizar senha</button>
            ${backButton()}
        </form>
    `,
  );
  const form = dialog.querySelector("#form-alterar-senha");
  form.addEventListener("submit", changePassword);
  form.addEventListener("reset", () => {
    form.querySelectorAll('.botao-olho-conta').forEach(button => toggleAccountPassword(button, false));
  });
}

function openProfileHome(dialog) {
  const user = getUser();
  const [role, badge] = roleDetails(user.role);
  renderAccountView(
    dialog,
    "Perfil do Usuário",
    "Gerencie seus dados e as configurações da sua conta.",
    `
        <div class="cartao-usuario-modal">
            <img src="" alt="Foto do Usuário" class="avatar-modal" id="avatar-usuario-modal">
            <div class="detalhes-usuario-modal">
                <strong id="nome-usuario-modal">${escapeHtml(userName(user))}</strong>
                <span id="cargo-usuario-modal" class="cargo-perfil ${badge}">${escapeHtml(role)}</span>
                <span class="email-perfil-modal">${escapeHtml(user.email || "")}</span>
            </div>
        </div>
        <nav class="opcoes-modal">
            <button class="botao-opcao-modal" type="button" data-account-action="profile">Meus Dados</button>
            <button class="botao-opcao-modal" type="button" data-account-action="password">Alterar Senha</button>
            <button class="botao-opcao-modal perigo" id="botao-sair-conta" type="button">Sair do Sistema</button>
        </nav>
    `,
  );
  updateProfileDisplay(user);
}

async function submitAccountForm(
  event,
  { url, body, loading, success, messageId, reset = false },
) {
  event.preventDefault();
  const form = event.currentTarget;
  const submit = form.querySelector('[type="submit"]');
  const message = form.querySelector(`#${messageId}`);
  submit.disabled = true;
  submit.setAttribute("aria-busy", "true");
  setMessage(message, loading);

  try {
    const result = await requestApi(url, {
      method: "PATCH",
      body: JSON.stringify(body(form)),
    });
    if (reset) form.reset();
    const successText = await success?.(result, form);
    if (successText) setMessage(message, successText, "sucesso");
  } catch (error) {
    setMessage(message, error.message, "erro");
  } finally {
    submit.disabled = false;
    submit.removeAttribute("aria-busy");
  }
}

function saveProfile(event) {
  const form = event.currentTarget;
  const name = form.elements.name.value.trim();
  const email = form.elements.email.value.trim();
  if (!name) {
    setMessage(
      form.querySelector("#mensagem-dados-conta"),
      "Informe seu nome completo.",
      "erro",
    );
    event.preventDefault();
    return;
  }

  submitAccountForm(event, {
    url: API_ROUTES.profile,
    body: () => ({ name, email, enrollmentNumber: form.elements.enrollmentNumber.value, course: form.elements.course.value, campus: form.elements.campus.value }),
    loading: "Salvando seus dados...",
    success: (response) => {
      const current = getUser();
      const result = response.user || response;
      const user = {
        ...current,
        name: result.name || result.nome || name,
        email: result.email || email,
      };
      localStorage.setItem(STORAGE_KEYS.user, JSON.stringify(user));
      updateProfileDisplay(user);
      document.dispatchEvent(new CustomEvent('sige:profile-updated', { detail: result }));
      return "Dados atualizados com sucesso.";
    },
    messageId: "mensagem-dados-conta",
  });
}

function changePassword(event) {
  const form = event.currentTarget;
  const { currentPassword, newPassword, passwordConfirmation } = form.elements;
  if (newPassword.value !== passwordConfirmation.value) {
    setMessage(
      form.querySelector("#mensagem-alterar-senha"),
      "A nova senha e a confirmação não coincidem.",
      "erro",
    );
    event.preventDefault();
    return;
  }

  submitAccountForm(event, {
    url: API_ROUTES.password,
    body: () => ({
      currentPassword: currentPassword.value,
      newPassword: newPassword.value,
      passwordConfirmation: passwordConfirmation.value,
    }),
    loading: "Atualizando sua senha...",
    success: () => "Senha alterada com sucesso.",
    messageId: "mensagem-alterar-senha",
    reset: true,
  });
}

export function abrirEdicaoConta(acao) {
  const dialog = document.getElementById('modal-perfil');
  if (!dialog || dialog.open) return;
  dialog.showModal();
  if (acao === 'profile') void openProfileForm(dialog);
  if (acao === 'password') openPasswordForm(dialog);
}

export async function encerrarSessoes() {
  const result = await requestApi(
    API_ROUTES.logout,
    { method: 'POST', credentials: 'include' },
    { requireJson: true },
  );
  if (typeof result?.message !== 'string') throw new Error('O servidor não confirmou a saída.');
  try {
    localStorage.removeItem(STORAGE_KEYS.token);
    localStorage.removeItem(STORAGE_KEYS.user);
  } catch {}
  window.location.replace('/entrar');
}

function initializeAccount() {
  const dialog = document.getElementById("modal-perfil");
  if (!dialog) return;
  updateProfileDisplay(getUser());
  window.addEventListener("sige:user-updated", (event) => {
    if (event.detail && typeof event.detail === "object") {
      updateProfileDisplay(event.detail);
    }
  });

  dialog.addEventListener("click", (event) => {
    const button = event.target.closest(
      "[data-account-action], #botao-sair, #botao-sair-conta",
    );
    if (!button) return;
    if (button.id === "botao-sair" || button.id === "botao-sair-conta") {
      button.disabled = true;
      button.setAttribute("aria-busy", "true");
      encerrarSessoes()
        .catch(() => {
          button.disabled = false;
          button.removeAttribute("aria-busy");
          window.sigeNotify?.(
            "Não foi possível confirmar o encerramento da sessão. Verifique a conexão e tente novamente.",
            "erro",
          );
        });
      return;
    }

    if (button.dataset.accountAction === "profile") openProfileForm(dialog);
    else if (button.dataset.accountAction === "password")
      openPasswordForm(dialog);
    else if (button.dataset.accountAction === "home") openProfileHome(dialog);
    else if (button.dataset.accountAction === "toggle-password") {
      toggleAccountPassword(button, button.getAttribute('aria-pressed') !== 'true');
    }
  });
  dialog.addEventListener("close", () => openProfileHome(dialog));
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initializeAccount, {
    once: true,
  });
} else {
  initializeAccount();
}
