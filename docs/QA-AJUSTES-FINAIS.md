# SIGE IFCE — Ajustes finais

## Capas progressivas

O minicard, o diálogo e a prévia da capa compartilham o componente de carregamento. Minicard e diálogo usam `img loading="lazy"`. O quadro reserva espaço, aplica a miniatura com o mesmo recorte da capa final e exibe um pulso até a carga concluir. O carregamento por cache, as falhas de imagem e a preferência por movimento reduzido têm tratamento próprio.

O navegador gera uma miniatura JPEG com no máximo 24 px no lado maior, preservando a proporção até o limite de arredondamento em pixels. Isso vale para arquivos selecionados, arrastados ou importados por URL. A miniatura segue com o upload e é armazenada para as próximas visitas. A importação ocorre no navegador e exige uma URL de imagem que permita a leitura por CORS. Para hosts que bloqueiam essa leitura, o formulário aceita o arquivo baixado.

A API de eventos pode devolver `coverPlaceholder` ou `coverPlaceholderUrl`. Capas sem miniatura recebem a cor de fundo e o pulso. Imagens que o navegador consegue ler podem produzir uma miniatura para a sessão após o primeiro carregamento. A capa pública é revalidada por ETag e a capa de rascunho continua restrita e sem cache HTTP persistente.

O checkout atual usa os arquivos de identidade visual em áreas institucionais e recebe as imagens de eventos do banco. Para futuras capas estáticas em `assets/event-covers/`, gere os JPEGs auxiliares com o script abaixo. São arquivos com o sufixo `.blur.jpg` ao lado da imagem original. O modo de banco preenche as miniaturas ausentes sem sobrescrever uma capa alterada durante o processamento.

```powershell
npx playwright install chromium
node scripts/prepare-cover-placeholders.cjs --static

# Use uma conexão explícita ao banco descartável ou de homologação.
$env:SIGE_COVER_BACKFILL_DATABASE_URL = $env:DATABASE_URL
node scripts/prepare-cover-placeholders.cjs --database
```

O script aceita `SIGE_CHROMIUM_EXECUTABLE` para usar uma instalação local de Chromium ou Chrome.

## Recuperação de senha e acessibilidade

O link **Esqueceu sua senha? Clique aqui.** fica entre o campo de senha e o botão **Login**. A página `/recuperar-senha` pede o e-mail ou aceita o link enviado para definir uma nova senha. O token é armazenado como hash, expira em 30 minutos e é consumido na mesma transação que troca a senha e invalida as sessões antigas.

O SIGE envia automaticamente a mensagem em HTML e texto após a solicitação. Ela identifica o sistema, informa o prazo e oferece um botão e um endereço copiável. Se houver falha temporária no provedor, o SIGE pode fazer uma segunda tentativa com o mesmo link e a mesma chave de idempotência do Resend para evitar duplicação. O processo de envio acontece em segundo plano, enquanto a instância está ativa.

No Render, configure `APP_URL` com a origem pública em HTTPS, `RESEND_API_KEY` e `PASSWORD_RESET_FROM` com um remetente de domínio verificado. Se `APP_URL` estiver ausente, o SIGE usa a URL pública fornecida pelo Render. Se a solicitação responder HTTP 503, os logs do serviço indicam os nomes das configurações que precisam ser conferidas. Após aplicar as variáveis, valide o envio para uma conta de homologação. Mantenha desativado o rastreamento de cliques no remetente de recuperação.

Em paisagem com tela curta e ponteiro de toque, os três traços abrem e recolhem o menu. Os três campos de **Perfil → Alterar Senha** permitem alternar entre mostrar e ocultar a senha. O botão verde do VLibras carrega o widget oficial sob demanda e aplica o estilo institucional aos controles documentados.

## Como testar

1. Com o projeto rodando localmente, abra **Eventos**. Em **DevTools → Network**, desabilite o cache, selecione um perfil de rede lenta, recarregue e role a lista. Veja o pulso e a miniatura enquanto a capa carrega. Abra o diálogo e compare o recorte. Ative a preferência de movimento reduzido e repita.
2. Como organizador, abra a criação ou edição de um evento. Selecione um JPG, PNG ou WebP de até 5 MB. Repita arrastando para o campo e importando uma URL que permita CORS. Salve e reabra o evento em outra sessão para verificar a miniatura persistida.
3. Na tela de login, solicite recuperação para uma conta de homologação. Use o link recebido, redefina a senha e confirme que o link já usado foi invalidado. Veja se a sessão anterior perde o acesso e a nova senha permite entrar.
4. Emule um celular deitado e pressione os três traços duas vezes. Abra **Perfil → Alterar Senha**, teste cada olho e confira o foco por teclado. Clique em **VLibras** e verifique o intérprete com a rede habilitada.

```powershell
npm run lint -- --max-warnings=0
npm test -- --runInBand
npm run test:frontend
npm run test:e2e
```

## Arquivos

| Alteração | Arquivos |
|---|---|
| Capas e importação | `web/shared/core/progressive-cover.mjs` (novo), `web/views/modules/events/events.html`, `events.css` e `events.js` |
| Persistência e HTTP de capas | `src/modules/events/cover-placeholder.ts` (novo), `events.controller.ts`, `events.service.ts`, `prisma/schema.prisma` |
| Miniaturas legadas e estáticas | `scripts/prepare-cover-placeholders.cjs`, `assets/event-covers/.gitkeep` (novos) |
| Solicitação e redefinição | `src/modules/auth/dto/password-recovery.dto.ts`, `src/modules/auth/password-recovery.service.ts`, `web/password-recovery.html`, `web/shared/account/password-recovery.mjs` (novos), `auth.controller.ts`, `auth.module.ts`, `web/views/components/login/login.html`, `login.css` |
| Migração | `prisma/migrations/20261201110000_password_recovery_and_cover_placeholder/migration.sql` (nova). O diretório `src/generated/prisma/` foi atualizado pelo Prisma. |
| VLibras, tema e navegação | `web/shared/core/vlibras.mjs` (novo), `index.html`, `web/shared/styles/global.css`, `web/shared/styles/layout.css`, `web/shared/core/main.js`, `src/main.ts` |
| Olho de senha | `web/shared/account/account.js`, `web/shared/account/account.css` |
| Configuração e testes | `.env.example`, `docker-compose.yml`, `test/e2e/event-suggestions.spec.ts`, `test/e2e/final-ui.spec.ts` (novo), `docs/QA-AJUSTES-FINAIS.md` (novo) |
