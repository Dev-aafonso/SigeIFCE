# Homologação da versão 1.0.0

## Alterações testadas em 2 de dezembro de 2026

- A troca de e-mail exige a senha atual e consome um link de uso único enviado ao novo endereço. O endereço cadastrado só muda após a confirmação. A confirmação invalida sessões e links de recuperação anteriores. O envio do aviso ao endereço antigo é tentado em segundo plano, com o mesmo tratamento de falhas temporárias usado pela recuperação de senha.
- O cadastro e a redefinição exigem de 15 a 128 caracteres para a nova senha. As contas existentes continuam entrando com suas senhas atuais.
- O formulário de login ajusta o contraste no tema escuro e oferece um alvo de 44 × 44 px para o controle de visibilidade da senha. O cartão lateral exibe o nome da conta e a função nos dois temas, com acesso pelo teclado.

## Evidências

| Verificação | Resultado | Ambiente |
| --- | --- | --- |
| Testes unitários do backend | 210 aprovados | Local |
| Testes integrados do backend | 25 aprovados | PostgreSQL local descartável |
| Testes de frontend | 24 aprovados | Local |
| Testes no navegador | 50 aprovados | Chromium e banco local descartável |
| Troca de e-mail e redefinição de senha | Confirmados expiração, uso único, revogação de sessão, acesso com novo endereço e destinatários das mensagens | PostgreSQL local e Resend simulado |
| Auditoria de dependências de produção | 0 vulnerabilidades conhecidas no relatório do npm | `npm audit --omit=dev` |
| Cobertura de linhas do backend | 56,43% de uma meta de 85% | Jest |
| Lighthouse móvel em `/entrar` | 90 em desempenho, 100 em acessibilidade e 100 em boas práticas | Versão candidata local |
| Lighthouse móvel em `/confirmar-email` | 100 nas três categorias | Versão candidata local |
| Latência p95 de `/health` | 337 ms | Render, 20 chamadas após aquecimento |
| Latência p95 de `/events?page=1&limit=10` | 1.330 ms | Render, 20 chamadas após aquecimento |
| Ensaio de restauração | Dados fictícios e as 19 migrações originais preservados. A 20ª migração foi aplicada e suas restrições foram verificadas. | PostgreSQL local isolado |

## Validação de 3 de dezembro de 2026

- O catálogo público sem filtros passou a carregar a página, o total e as relações em um comando SQL. A regressão HTTP verificou que a resposta mantém os dados da consulta filtrada, esconde rascunhos e informa o total mesmo em uma página vazia.
- O ensaio local alternou 32 leituras da consulta anterior e 32 da candidata em um banco com 60 eventos e 360 ações fictícias. A consulta passou de seis comandos para um. No segundo ensaio, o p95 no banco local passou de 7,69 ms para 4,46 ms.
- Antes de publicar a candidata, o catálogo em produção mediu 1.223,5 ms de mediana e 2.229,4 ms de p95 em 15 chamadas após aquecimento. A rota `/health` mediu 327,2 ms de mediana e 473,0 ms de p95 no mesmo protocolo. A comparação após o deploy deve usar os mesmos endpoints e a mesma metodologia.
- Após o deploy do PR #40 (merge `ae3c194`), o catálogo mediu 566,1 ms de mediana e 770,8 ms de p95. A rota `/health` mediu 296,4 ms de mediana e 483,0 ms de p95. As 15 chamadas após aquecimento tiveram HTTP 200 em cada rota. O resultado do catálogo ainda excede a meta inicial de 500 ms.
- A auditoria axe-core 4.14.1 detectou violações em 29 de 36 avaliações. Após corrigir contraste, nomes acessíveis e foco da tabela de chamada, os 36 casos avaliados em desktop ficaram sem violações automatizadas. As avaliações cobriram telas públicas e os perfis aluno, professor, organizador e administrador nos dois temas. A validação manual com leitor de tela e a avaliação dos demais estados continuam pendentes. [Regras e referências do axe-core](https://www.deque.com/axe/core-documentation/api-documentation/)
- A regressão passou em 50 testes de navegador, 26 de integração no PostgreSQL e 24 do frontend. As dependências de produção continuaram sem alertas no relatório do npm.
- A suíte do Jest passou em 232 testes. A cobertura de linhas do backend subiu de 56,43% para 65,13%. Os novos cenários cobrem sessões, auditoria administrativa, fila de espera, relatórios e indicadores do painel.

## Cobertura de linhas com a integração HTTP

Os testes adicionais de exportação PDF e miniaturas elevaram o Jest a 236 testes aprovados e 69,14% de cobertura de linhas (1.414 de 2.045). O mesmo código da aplicação foi exercitado pelos 26 testes HTTP com PostgreSQL descartável.

A coleta do servidor foi feita com `NODE_V8_COVERAGE` durante a integração. Os mapas de origem do TypeScript foram aplicados pelo c8. A união por arquivo e linha encontrou 349 linhas adicionais entre as 2.045 acompanhadas no Jest. A cobertura combinada foi de **86,21%** (1.763 de 2.045 linhas). A métrica publicada atualmente pela CI continua sendo a cobertura do Jest.

## Pendências do lançamento

1. Verificar no Resend um domínio sob controle da instituição. Validar a recuperação e a troca de e-mail em um ambiente de homologação com contas de dois provedores. O remetente `onboarding@resend.dev` só envia para o e-mail cadastrado na conta do Resend. [Restrição do remetente de teste](https://resend.com/docs/knowledge-base/403-error-resend-dev-domain)
2. Validar a recuperação do banco Neon em uma branch isolada a partir de um ponto anterior ao deploy. Conferir o histórico de migrações e contagens dos registros. Testar a nova migração em uma segunda branch descartável criada a partir da primeira. [Criação de branch com os dados de um ponto no tempo](https://neon.com/docs/manage/branches#create-a-branch)
3. Aumentar a cobertura de testes do backend até a meta. Repetir a medição do catálogo com dados representativos e conexões aquecidas. Medir a duração dos comandos do Prisma separadamente para investigar o p95 acima de 500 ms.
4. Homologar os fluxos críticos com os perfis participantes e administrativos. Verificar leitor de tela e estados dinâmicos nas páginas relevantes. Revisar, em cópia isolada, os conflitos históricos de inscrição registrados como QA-011 na auditoria inicial.
5. Depois da homologação, integrar as alterações, validar o deploy no Render e publicar a versão `v1.0.0` com as notas de lançamento.

## Verificações de 5 de dezembro de 2026

| Verificação | Resultado | Ambiente |
| --- | --- | --- |
| Cobertura combinada de linhas | 86,59% (1.808 de 2.088). O Jest cobriu 1.431 linhas e os 27 testes HTTP acrescentaram 377. | PostgreSQL descartável e testes locais |
| Catálogo público após aquecimento | 15 respostas válidas, mediana de 405,0 ms e p95 de 427,2 ms | Render |
| Saúde após aquecimento | 15 respostas válidas, mediana de 200,5 ms e p95 de 405,3 ms | Render |
| Restauração e migração de fotos | As 20 migrações e os registros do backup fictício foram preservados. A 21ª migração foi aplicada e a integridade referencial da foto foi verificada. | PostgreSQL descartável |

A produção respondeu à consulta pública de certificados e direcionou o
acesso anônimo a Configurações para a tela de login. O benchmark não mediu
desempenho sob carga concorrente.

O procedimento de [diagnóstico do Neon](../../prisma/qa/diagnostico-neon.sql)
foi exercitado em leitura na cópia restaurada. Ele separa tabelas, índices e
dados auxiliares e conta conflitos históricos. O resultado do ambiente
fictício não representa a ocupação do projeto Neon.
