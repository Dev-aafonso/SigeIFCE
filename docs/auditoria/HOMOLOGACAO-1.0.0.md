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

## Pendências do lançamento

1. Verificar no Resend um domínio sob controle da instituição. Validar a recuperação e a troca de e-mail em um ambiente de homologação com contas de dois provedores. O remetente `onboarding@resend.dev` só envia para o e-mail cadastrado na conta do Resend. [Restrição do remetente de teste](https://resend.com/docs/knowledge-base/403-error-resend-dev-domain)
2. Validar a recuperação do banco Neon em uma branch isolada a partir de um ponto anterior ao deploy. Conferir o histórico de migrações e contagens dos registros. Testar a nova migração em uma segunda branch descartável criada a partir da primeira. [Criação de branch com os dados de um ponto no tempo](https://neon.com/docs/manage/branches#create-a-branch)
3. Aumentar a cobertura de testes do backend até a meta. Repetir a medição do catálogo com dados representativos e conexões aquecidas. Medir a duração dos comandos do Prisma separadamente para investigar o p95 acima de 500 ms.
4. Homologar os fluxos críticos com os perfis participantes e administrativos. Verificar teclado e leitor de tela nas páginas relevantes. As notas Lighthouse cobrem as duas páginas medidas.
5. Depois da homologação, integrar as alterações, validar o deploy no Render e publicar a versão `v1.0.0` com as notas de lançamento.
