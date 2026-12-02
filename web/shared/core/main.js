import { router } from "./router.js";
import { inicializarTema, definirPreferenciaTema, obterTemaEfetivo } from "./theme.js";
import { canAccessModule, getRoleLabel, normalizeRole } from "./access-control.mjs";
import { obterSessao } from "./session.mjs";
import { aplicarAparencia, formatarDataLocal } from "./preferences.mjs";
import { listarNotificacoes, marcarNotificacoesLidas } from "./notifications.mjs";

document.addEventListener("DOMContentLoaded", () => {
  const menuNavegacao = document.querySelector(".menu-navegacao");
  const alternadorBarraLateral = document.getElementById("alternador-barra-lateral");
  const painelFundoLateral = document.getElementById("painel-fundo-lateral");
  const barraLateral = document.getElementById("barra-lateral");
  const botaoTema = document.getElementById("botao-tema");
  const menuMovel = window.matchMedia('(max-width: 768px), (orientation: landscape) and (max-height: 540px) and (pointer: coarse)');
  const conteudo = document.getElementById('area-conteudo');
  const cabecalho = document.querySelector('.cabecalho-topo');
  // Native dialog commands with a progressive fallback for other browsers.
  if (!('commandForElement' in HTMLButtonElement.prototype)) {
    document.addEventListener('click', event => {
      const button = event.target instanceof Element && event.target.closest('button[commandfor][command]');
      if (!button) return;
      const dialog = document.getElementById(button.getAttribute('commandfor'));
      if (!(dialog instanceof HTMLDialogElement)) return;
      if (button.getAttribute('command') === 'show-modal' && !dialog.open) dialog.showModal();
      if (button.getAttribute('command') === 'close' && dialog.open) dialog.close();
    });
  }
  function rotularDialogos(root = document) {
    root.querySelectorAll('dialog').forEach(dialog => {
      if (dialog.hasAttribute('aria-label') || dialog.hasAttribute('aria-labelledby')) return;
      const heading = dialog.querySelector('h1, h2, h3, h4');
      if (!heading) return;
      if (!heading.id) heading.id = `${dialog.id || 'sige-dialog'}-titulo`;
      dialog.setAttribute('aria-labelledby', heading.id);
    });
  }
  rotularDialogos();
  document.addEventListener('sige:module-loaded', () => rotularDialogos(conteudo));

  // Uma única origem de verdade para o tema, inclusive para a tela Configurações.
  inicializarTema();
  aplicarAparencia();
  if (botaoTema) {
    const escuro = obterTemaEfetivo() === "dark";
    botaoTema.setAttribute("aria-pressed", String(escuro));
    botaoTema.setAttribute("aria-label", escuro ? "Ativar tema claro" : "Ativar tema escuro");
  }
  botaoTema?.addEventListener("click", () => {
    const proximo = obterTemaEfetivo() === "dark" ? "light" : "dark";
    definirPreferenciaTema(proximo);
  });

  document.addEventListener("sige:theme-changed", (evento) => {
    if (!botaoTema) return;
    const escuro = evento.detail.theme === "dark";
    botaoTema.setAttribute("aria-pressed", String(escuro));
    botaoTema.setAttribute("aria-label", escuro ? "Ativar tema claro" : "Ativar tema escuro");
    botaoTema.setAttribute("title", escuro ? "Ativar tema claro" : "Ativar tema escuro");
  });

  let recolhidaNoDesktop = false;
  function sincronizarBarraLateral() {
    const gavetaAberta = menuMovel.matches && Boolean(barraLateral?.classList.contains('abrir'));
    const recolhida = !menuMovel.matches && recolhidaNoDesktop;
    const aberta = menuMovel.matches ? gavetaAberta : !recolhida;
    barraLateral?.classList.toggle('recolhida', recolhida);
    if (barraLateral) barraLateral.inert = !aberta;
    alternadorBarraLateral?.setAttribute('aria-expanded', String(aberta));
    alternadorBarraLateral?.setAttribute('title', aberta ? 'Recolher menu lateral' : 'Abrir menu lateral');
    painelFundoLateral?.classList.toggle('mostrar', gavetaAberta);
    document.body.classList.toggle('menu-lateral-aberto', gavetaAberta);
    if (conteudo) conteudo.inert = gavetaAberta;
    const notificacoes = cabecalho?.querySelector('#botao-notificacoes');
    if (notificacoes) notificacoes.inert = gavetaAberta;
  }
  function fecharBarraLateral(restaurarFoco = false) {
    barraLateral?.classList.remove("abrir");
    sincronizarBarraLateral();
    if (restaurarFoco) alternadorBarraLateral?.focus();
  }

  alternadorBarraLateral?.addEventListener("click", () => {
    if (!menuMovel.matches) {
      recolhidaNoDesktop = !recolhidaNoDesktop;
      sincronizarBarraLateral();
      return;
    }
    const aberta = barraLateral?.classList.toggle("abrir") ?? false;
    sincronizarBarraLateral();
    if (aberta) barraLateral?.querySelector('.botao-menu:not([hidden])')?.focus();
    else if (!aberta) alternadorBarraLateral?.focus();
  });

  painelFundoLateral?.addEventListener("click", () => fecharBarraLateral(true));
  menuMovel.addEventListener('change', () => fecharBarraLateral());
  sincronizarBarraLateral();
  document.addEventListener('keydown', event => {
    if (event.defaultPrevented || document.querySelector('dialog[open]')) return;
    if (!menuMovel.matches || !barraLateral?.classList.contains('abrir')) return;
    if (event.key === 'Escape') {
      event.preventDefault(); fecharBarraLateral(true);
    } else if (event.key === 'Tab') {
      const controls = [alternadorBarraLateral, ...barraLateral.querySelectorAll('button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex="0"]')].filter(el => el?.getClientRects().length && !el.closest('[hidden], [inert]'));
      if (!controls.length) return;
      const index = controls.indexOf(document.activeElement);
      if (index < 0 || (!event.shiftKey && index === controls.length - 1) || (event.shiftKey && index === 0)) {
        event.preventDefault(); controls[event.shiftKey ? controls.length - 1 : 0].focus();
      }
    }
  });
  menuNavegacao?.addEventListener('keydown', event => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    const buttons = [...menuNavegacao.querySelectorAll('.botao-menu:not([hidden]):not(:disabled)')].filter(button => button.getClientRects().length);
    const index = buttons.indexOf(document.activeElement);
    if (index < 0 || !buttons.length) return;
    event.preventDefault();
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : (index + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length;
    buttons[next].focus();
  });
  document.querySelector('.sige-skip-link')?.addEventListener('click', event => {
    event.preventDefault(); fecharBarraLateral(); conteudo?.focus();
  });

  menuNavegacao?.addEventListener("click", (evento) => {
    const alvo = evento.target;
    if (!(alvo instanceof Element)) return;
    const botao = alvo.closest(".botao-menu");
    if (!botao || botao.hidden) return;

    evento.preventDefault();
    const modulo = botao.getAttribute("data-module");
    if (!modulo) return;

    window.navegarParaModulo?.(modulo);
    fecharBarraLateral();
  });

  const botaoNotificacoes = document.getElementById("botao-notificacoes");
  const popoverNotificacoes = document.getElementById("popover-notificacoes");
  const listaNotificacoes = document.getElementById("notificacoes-lista");
  const statusNotificacoes = document.getElementById("notificacoes-status");
  let consultaNotificacoes;
  async function carregarNotificacoes() {
    consultaNotificacoes?.abort();
    const controller = new AbortController();
    consultaNotificacoes = controller;
    statusNotificacoes.textContent = "Carregando avisos...";
    try {
      const avisos = await listarNotificacoes(controller.signal);
      if (controller.signal.aborted) return;
      listaNotificacoes.replaceChildren();
      statusNotificacoes.textContent = avisos.length ? `${avisos.filter(item => !item.read).length} não lida(s)` : "Nenhuma notificação por enquanto.";
      for (const aviso of avisos) {
        const item = document.createElement("li");
        const texto = document.createElement("p"); texto.textContent = aviso.message;
        const data = document.createElement("time"); data.dateTime = aviso.date;
        data.textContent = formatarDataLocal(aviso.date);
        item.append(texto, data);
        if (!aviso.read) {
          const botao = document.createElement("button"); botao.type = "button"; botao.textContent = "Marcar como lida";
          botao.addEventListener("click", async () => {
            botao.disabled = true;
            try {
              await marcarNotificacoesLidas(aviso.key);
              popoverNotificacoes.focus();
            } catch { statusNotificacoes.textContent = "Não foi possível marcar o aviso como lido."; botao.disabled = false; }
          });
          item.append(botao);
        }
        listaNotificacoes.append(item);
      }
    } catch {
      if (controller.signal.aborted) return;
      listaNotificacoes.replaceChildren();
      statusNotificacoes.textContent = "Não foi possível carregar as notificações.";
    }
  }
  botaoNotificacoes?.addEventListener("click", () => {
    if (!popoverNotificacoes) return;
    popoverNotificacoes.togglePopover();
  });
  popoverNotificacoes?.addEventListener("toggle", event => {
    const aberto = event.newState === "open";
    botaoNotificacoes?.setAttribute("aria-expanded", String(aberto));
    if (aberto) { carregarNotificacoes(); popoverNotificacoes.tabIndex = -1; popoverNotificacoes.focus(); }
    else {
      consultaNotificacoes?.abort();
      if (popoverNotificacoes.contains(document.activeElement)) botaoNotificacoes?.focus();
    }
  });
  document.addEventListener('sige:notifications-changed', () => {
    if (popoverNotificacoes?.matches(':popover-open')) void carregarNotificacoes();
  });

  router.init();

  function mostrarSessao(usuario) {
    const cargo = normalizeRole(usuario?.role);
    const menuCarregando = menuNavegacao?.hidden;
    for (const grupo of menuNavegacao?.querySelectorAll('.grupo-menu') ?? []) {
      const botoes = [...grupo.querySelectorAll('.botao-menu[data-module]')];
      for (const botao of botoes) {
        const modulo = botao.dataset.module;
        botao.hidden = cargo ? !canAccessModule(cargo, modulo) : modulo !== 'events';
      }
      grupo.hidden = botoes.every(botao => botao.hidden);
    }
    if (menuNavegacao) menuNavegacao.hidden = false;
    if (menuCarregando && document.body.classList.contains('menu-lateral-aberto') && document.activeElement === alternadorBarraLateral) {
      menuNavegacao?.querySelector('.botao-menu:not([hidden])')?.focus();
    }
    if (!usuario || typeof usuario !== "object") return;

    const nome = usuario.name || usuario.nome || usuario.email || "Usuário";
    for (const id of ["nome-usuario", "nome-usuario-modal"]) {
      const elemento = document.getElementById(id);
      if (elemento) elemento.textContent = nome;
    }
    for (const id of ["cargo-usuario", "cargo-usuario-modal"]) {
      const elemento = document.getElementById(id);
      if (elemento && cargo) elemento.textContent = getRoleLabel(cargo);
    }
    const usuarioAtualizado = {
      id: usuario.id ?? usuario.sub,
      name: nome,
      email: usuario.email || "",
      role: cargo,
    };
    try { localStorage.setItem("sige_user", JSON.stringify(usuarioAtualizado)); } catch {}
    window.dispatchEvent(new CustomEvent("sige:user-updated", { detail: usuarioAtualizado }));
  }
  let sessaoConfirmada = false;
  document.addEventListener('sige:session-confirmed', event => {
    sessaoConfirmada = true;
    mostrarSessao(event.detail);
  });
  void obterSessao().then(usuario => {
    if (!sessaoConfirmada) mostrarSessao(usuario);
  });
});
