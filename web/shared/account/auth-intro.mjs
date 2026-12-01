const intro = document.createElement('template');
intro.innerHTML = `
  <header class="logotipo logotipo-auth">
    <div class="icone-logotipo">
      <div class="ponto vermelho"></div>
      <div class="ponto verde"></div>
      <div class="ponto verde"></div>
      <div class="ponto verde"></div>
      <div class="ponto verde"></div>
      <div class="ponto transparente"></div>
      <div class="ponto verde"></div>
      <div class="ponto verde"></div>
      <div class="ponto verde"></div>
      <div class="ponto verde"></div>
      <div class="ponto verde"></div>
      <div class="ponto transparente"></div>
    </div>
    <h1>SIGE IFCE</h1>
  </header>
  <h2>
    Bem-vindo ao<br /><span class="destaque-texto"
      >Sistema de Gerenciamento de Eventos do IFCE</span
    >
  </h2>
  <p>Conectando estudantes, professores e organizadores em um só lugar.</p>

  <div class="destaques-autenticacao">
    <div class="item-destaque">
      <div class="container-icone-destaque">
        <svg
          width="30"
          height="30"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect>
          <line x1="16" y1="2" x2="16" y2="6"></line>
          <line x1="8" y1="2" x2="8" y2="6"></line>
          <line x1="3" y1="10" x2="21" y2="10"></line>
        </svg>
      </div>
      <span>Eventos<br />Acadêmicos</span>
    </div>

    <div class="divisor-vertical-destaque" aria-hidden="true"></div>

    <div class="item-destaque">
      <div class="container-icone-destaque">
        <svg
          width="30"
          height="30"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <path d="M12 15l-2 5-9-5 9-5 2 5z"></path>
          <path
            d="M22 12l-4-2v-4h-4l-2-4-2 4h-4v4l-4 2 4 2v4h4l2 4 2-4h4v-4z"
          ></path>
        </svg>
      </div>
      <span>Certificados</span>
    </div>

    <div class="divisor-vertical-destaque" aria-hidden="true"></div>

    <div class="item-destaque">
      <div class="container-icone-destaque">
        <svg
          width="30"
          height="30"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <polygon
            points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"
          ></polygon>
        </svg>
      </div>
      <span>Mais<br />oportunidades</span>
    </div>
  </div>
`;

customElements.define('sige-auth-intro', class extends HTMLElement {
  connectedCallback() {
    if (!this.hasChildNodes()) this.append(intro.content.cloneNode(true));
  }
});
