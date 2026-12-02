const subject = 'Redefina sua senha do SIGE IFCE';
const intro = 'Recebemos um pedido para redefinir a senha da sua conta no SIGE IFCE.';
const safety = 'Se você não solicitou a recuperação, ignore este e-mail. Sua senha continuará a mesma.';

function escapeHtml(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

export function renderAccountLinkEmail(options: {
  url: URL; expiresInMinutes: number; subject: string; heading: string; intro: string; action: string; safety: string;
}) {
  const { url, expiresInMinutes, subject, heading, intro, action, safety } = options;
  const link = escapeHtml(url.href);
  const expiry = `O link expira em ${expiresInMinutes} minutos e pode ser usado uma única vez.`;
  return {
    subject,
    text: [
      subject, '', intro, '', action,
      url.href, '', expiry, '', safety, '', 'Equipe SIGE IFCE',
    ].join('\n'),
    html: `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${subject}</title>
</head>
<body style="margin:0;background:#edf4ef;color:#182e24;font-family:Arial,Helvetica,sans-serif;">
  <div aria-hidden="true" style="display:none;max-height:0;overflow:hidden;mso-hide:all;">
    ${intro}
  </div>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:#edf4ef;">
    <tr><td align="center" style="padding:28px 14px;">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"
        style="max-width:560px;background:#ffffff;border:1px solid #d6e4da;border-radius:16px;">
        <tr><td bgcolor="#105334" style="border-radius:15px 15px 0 0;padding:22px 26px;color:#ffffff;">
          <p style="margin:0;font-size:22px;line-height:28px;font-weight:bold;">SIGE IFCE</p>
          <p style="margin:5px 0 0;color:#d9f2e3;font-size:14px;line-height:20px;">
            Sistema de Gerenciamento de Eventos
          </p>
        </td></tr>
        <tr><td style="padding:26px;">
          <h1 style="margin:0 0 12px;color:#182e24;font-size:26px;line-height:33px;">
            ${heading}
          </h1>
          <p style="margin:0 0 22px;font-size:16px;line-height:25px;">${intro}</p>
          <table role="presentation" cellspacing="0" cellpadding="0" border="0">
            <tr><td bgcolor="#12643d" style="border-radius:8px;">
              <a href="${link}" style="display:inline-block;color:#ffffff;font-size:16px;line-height:22px;font-weight:bold;padding:13px 20px;border-radius:8px;text-decoration:none;">
                ${action}
              </a>
            </td></tr>
          </table>
          <p style="margin:18px 0 20px;color:#345244;font-size:14px;line-height:22px;">${expiry}</p>
          <p style="margin:0 0 6px;color:#345244;font-size:14px;line-height:22px;">
            Se o botão não abrir, copie este endereço no navegador.
          </p>
          <p style="margin:0 0 20px;font-size:13px;line-height:20px;word-break:break-all;overflow-wrap:anywhere;">
            <a href="${link}" style="color:#105334;text-decoration:underline;">${link}</a>
          </p>
          <p style="margin:0;padding:12px 14px;background:#edf4ef;border-radius:8px;color:#345244;font-size:14px;line-height:22px;">${safety}</p>
        </td></tr>
        <tr><td style="padding:16px 26px;border-top:1px solid #d6e4da;color:#345244;font-size:13px;line-height:20px;">
          Instituto Federal do Ceará · SIGE IFCE
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`,
  };
}

export function renderPasswordRecoveryEmail(url: URL, expiresInMinutes: number) {
  return renderAccountLinkEmail({
    url, expiresInMinutes, subject, intro, safety,
    heading: 'Redefina sua senha', action: 'Redefinir minha senha',
  });
}
