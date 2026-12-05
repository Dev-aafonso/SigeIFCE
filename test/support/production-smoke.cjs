const { appendFileSync } = require('node:fs');
const { setTimeout: delay } = require('node:timers/promises');

const production = 'https://sigeifce.onrender.com';
const samples = process.argv.includes('--benchmark') ? 15 : 1;

async function get(path, timeout, parse, status = 200) {
  const start = performance.now();
  const response = await fetch(production + path, {
    redirect: 'manual', signal: AbortSignal.timeout(timeout),
  });
  if (response.status !== status) {
    await response.body?.cancel();
    throw new Error(`${path} respondeu HTTP ${response.status}, esperado ${status}.`);
  }
  await parse(response);
  return performance.now() - start;
}

const health = ['/health', async response => {
  if ((await response.json()).status !== 'ok') throw new Error('Resposta inválida em /health.');
}];
const catalog = ['/events?page=1&limit=10', async response => {
  const result = await response.json();
  if (!Array.isArray(result.data) || !Number.isInteger(result.meta?.total)) {
    throw new Error('Resposta inválida no catálogo público.');
  }
}];

function percentile(values, quantile) {
  return values.toSorted((a, b) => a - b)[Math.ceil(values.length * quantile) - 1].toFixed(1);
}

async function main() {
  const warmup = await get(health[0], 90000, health[1]);
  await get(catalog[0], 20000, catalog[1]);
  const summary = [
    '## Disponibilidade do SIGE IFCE',
    '',
    `A primeira consulta de saúde levou ${warmup.toFixed(1)} ms. A tabela exclui o aquecimento.`,
    '',
    '| Rota | Respostas válidas | Mediana (ms) | p95 (ms) |',
    '| --- | ---: | ---: | ---: |',
  ];
  for (const [path, parse] of [health, catalog]) {
    const times = [];
    for (let sample = 0; sample < samples; sample++) {
      times.push(await get(path, 15000, parse));
      if (sample < samples - 1) await delay(200);
    }
    const median = percentile(times, .5);
    const p95 = percentile(times, .95);
    summary.push(`| \`${path}\` | ${times.length} | ${median} | ${p95} |`);
  }
  await get('/configuracoes/perfil', 15000, async response => {
    if (response.headers.get('location') !== '/entrar') throw new Error('Redirecionamento do perfil inválido.');
    await response.body?.cancel();
  }, 302);
  await get('/validar-certificado', 15000, async response => {
    if (!(await response.text()).includes('validation-form')) throw new Error('Página pública de validação indisponível.');
  });
  const text = summary.join('\n');
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text + '\n');
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
