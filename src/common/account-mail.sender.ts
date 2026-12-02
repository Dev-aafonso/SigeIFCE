import { randomUUID } from 'node:crypto';

type EmailContent = { subject: string; html: string; text: string };
type Attempt = { status?: number; retryAfter?: string | null };
type SendResult = { accepted: true } | { accepted: false; status?: number; possiblyAccepted: boolean };

const DEFAULT_RETRY_DELAY_MS = 750;
const MAX_RETRY_DELAY_MS = 5_000;

function accepted({ status }: Attempt): boolean {
  return status !== undefined && status >= 200 && status < 300;
}

function possiblyAccepted({ status }: Attempt): boolean {
  return status === undefined || status === 408 || status === 409 || status >= 500;
}

function retryDelay({ status, retryAfter }: Attempt): number | undefined {
  if (status !== undefined && status !== 408 && status !== 429 && status < 500) return undefined;
  if (!retryAfter) return DEFAULT_RETRY_DELAY_MS;
  const delay = /^\d+$/.test(retryAfter) ? Number(retryAfter) * 1000 : Date.parse(retryAfter) - Date.now();
  if (delay > MAX_RETRY_DELAY_MS) return undefined;
  return Number.isFinite(delay) ? Math.max(DEFAULT_RETRY_DELAY_MS, delay) : DEFAULT_RETRY_DELAY_MS;
}

async function sendAttempt(headers: Record<string, string>, body: string): Promise<Attempt> {
  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST', headers, body, signal: AbortSignal.timeout(8_000), redirect: 'error',
    });
    await response.body?.cancel().catch(() => {});
    return { status: response.status, retryAfter: response.headers.get('retry-after') };
  } catch {
    return {};
  }
}

export async function sendAccountEmail(apiKey: string, from: string, to: string, email: EmailContent, purpose = 'password-reset'): Promise<SendResult> {
  const headers = {
    Authorization: 'Bearer ' + apiKey,
    'Content-Type': 'application/json',
    'Idempotency-Key': `${purpose}/${randomUUID()}`,
  };
  const body = JSON.stringify({ from, to: [to], ...email });

  const first = await sendAttempt(headers, body);
  if (accepted(first)) return { accepted: true };
  const delay = retryDelay(first);
  if (delay === undefined) return { accepted: false, status: first.status, possiblyAccepted: possiblyAccepted(first) };

  await new Promise(resolve => setTimeout(resolve, delay));
  const second = await sendAttempt(headers, body);
  if (accepted(second)) return { accepted: true };
  return {
    accepted: false,
    status: second.status,
    possiblyAccepted: possiblyAccepted(first) || possiblyAccepted(second),
  };
}
