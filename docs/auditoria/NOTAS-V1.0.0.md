# SIGE IFCE 1.0.0

Primeira versão para uso institucional do Sistema de Gerenciamento de Eventos
do IFCE.

- Inscrições por ação com controle de vagas, bloqueio de conflitos de horário e
  lista de espera com promoção quando uma vaga é liberada.
- Certificados com validação pública por código ou QR Code e auditoria das
  operações administrativas.
- Navegação por teclado, URLs semânticas, temas claro e escuro, interface
  responsiva e integração com VLibras.
- Configurações por perfil, foto da conta, notificações e recuperação de acesso
  por e-mail.
- Verificação de disponibilidade do site e publicação da cobertura combinada
  dos testes.

## Validação antes de publicar

- Confirmar recuperação de senha e troca de e-mail em homologação com dois
  provedores de e-mail e remetente autorizado no Resend. [Domínios verificados no Resend](https://resend.com/docs/dashboard/domains/introduction)
- Confirmar a restauração do Neon a partir de um ponto disponível ou de um
  backup verificado e registrar o procedimento de recuperação.
- Concluir a homologação com leitor de tela e os fluxos por perfil no ambiente
  de homologação.
- Conferir o commit em produção, a disponibilidade do catálogo, as rotas
  privadas, o certificado público e o fluxo de conta. Publicar a tag
  `v1.0.0` apontando para o commit homologado.
