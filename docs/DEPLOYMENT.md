# Implantacao do SIGE IFCE

## Requisitos

- Node.js 24, versao usada no GitHub Actions e na imagem Docker.
- npm.
- PostgreSQL para execucao local.
- Docker Desktop com Docker Compose para executar os contêineres.

## Variaveis de ambiente

O arquivo `.env` contem configuracoes locais e segredos e nao deve ser versionado.
Use `.env.example` como referencia, mantendo os valores reais apenas no `.env`.

Gere um segredo JWT localmente com:

```powershell
node -p "require('node:crypto').randomBytes(32).toString('hex')"
```

Defina `JWT_SECRET` com o resultado. Use uma senha PostgreSQL forte e aleatoria.
Quando executar a aplicacao diretamente no computador, `DATABASE_URL` deve apontar
para o host e a porta do banco, usando credenciais correspondentes.

No Compose, a aplicacao usa o nome de servico `postgres` para acessar o banco.
A porta publicada para o computador e `5433` por padrao, para reduzir conflitos
com uma instalacao local do PostgreSQL.

## Executar com Docker Compose

Depois de instalar e iniciar o Docker Desktop:

1. Confira que `.env` contem `JWT_SECRET` e `POSTGRES_PASSWORD`.
2. Valide a configuracao:

   ```powershell
   docker compose config --quiet
   ```

3. Construa e inicie o banco e a aplicacao:

   ```powershell
   docker compose up --build -d
   ```

4. Consulte os registros:

   ```powershell
   docker compose logs -f app
   ```

5. Teste a pagina inicial:

   ```powershell
   Invoke-WebRequest http://localhost:3000/ -UseBasicParsing
   ```

O contêiner da aplicacao aguarda o banco ficar saudavel, aplica as migracoes
pendentes com `prisma migrate deploy` e inicia o servidor.

O Dockerfile nao copia `.env` para a imagem. Os certificados gerados sao guardados
em um volume persistente.

## Execucao local sem Docker

Com o banco PostgreSQL local iniciado e `DATABASE_URL` configurada:

```powershell
npm ci
npx prisma generate
npx prisma migrate deploy
npm run build
npm run start:prod
```

Para desenvolvimento:

```powershell
npm run start:dev
```

## Verificacoes

```powershell
npm run build
npm run test -- --runInBand
npm run lint -- --max-warnings=0
npm run prisma:validate
npm run test:integration
npm run test:e2e
```

O teste `npm run test:backend-flows` exige uma das branches autorizadas pelo
runner, incluindo `main` e `qa/*`, e cria um banco PostgreSQL descartável local.

### Cobertura combinada do backend

No GitHub Actions, o job **coverage** combina as linhas cobertas pelo Jest com
as linhas adicionais exercitadas pelo servidor durante os testes HTTP. O
relatório usa as linhas medidas pelo Jest como denominador e exige 85%.

```powershell
npm run test:cov -- --runInBand --coverageReporters=json
npm run test:backend-flows -- --coverage
node test/support/combined-coverage.cjs
```

### Disponibilidade no Render

A verificação **Disponibilidade do SIGE IFCE** consulta a saúde, o catálogo e
as rotas de perfil e validação de certificados duas vezes por dia após entrar
na branch principal. A execução falha quando uma resposta pública esperada
deixa de funcionar. Para receber alertas, habilite as notificações de falha do
GitHub Actions na conta responsável. [Notificações de workflows agendados](https://docs.github.com/en/actions/concepts/workflows-and-actions/notifications-for-workflow-runs)

```powershell
node test/support/production-smoke.cjs --benchmark
```

O benchmark registra a primeira chamada à saúde separadamente e mede 15
respostas de cada rota depois do aquecimento. Compare amostras tomadas com o
mesmo procedimento e considere a localização da medição.

### Espaço e restauração no Neon

Compare a categoria mostrada em **Usage** com a ocupação SQL. A consulta
[diagnostico-neon.sql](../prisma/qa/diagnostico-neon.sql) lista os maiores
objetos do banco atual e conta os conflitos de horário sem mostrar dados de
participantes. Rode no SQL Editor da branch confirmada, em leitura. A consulta
mede o banco atual. Para uso de todas as branches, computação e retenção de
histórico, consulte o painel. [Gerenciamento de branches no Neon](https://neon.com/docs/manage/branches)

Ensaie a restauração a partir de um ponto válido em uma cópia isolada. Verifique
contagens, o histórico das migrações e os fluxos críticos antes de mexer na
branch ativa. Se a cota impedir criar uma branch, use um backup autorizado e
uma instância PostgreSQL isolada. Preserve as cópias de recuperação até
verificar outro backup e sua restauração.

## Persistencia e limpeza

`docker compose down` encerra os contêineres sem apagar os volumes.

**Cuidado:** `docker compose down -v` remove os volumes, incluindo os dados do banco
e os arquivos de certificados persistidos. Nao use esse comando se precisar manter
esses dados.

O valor `POSTGRES_PASSWORD` precisa ser definido antes de iniciar o Compose.
Os valores de exemplo nao devem ser usados em um ambiente publico de producao.

## Seguranca do cookie de autenticacao

Para testes locais por HTTP, `COOKIE_SECURE=false` permite que o cliente
local envie o cookie sem TLS. Use esse valor somente em ambiente local.

Em producao, sirva a aplicacao por HTTPS e configure `COOKIE_SECURE=true`.
Nao exponha o ambiente HTTP local em redes publicas.
