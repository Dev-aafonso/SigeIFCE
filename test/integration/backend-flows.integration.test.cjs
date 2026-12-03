'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { Client } = require('pg');
const argon2 = require('argon2');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const baseUrl = (process.env.SIGE_TEST_BASE_URL || '').replace(/\/+$/, '');
const runId = process.env.SIGE_TEST_RUN_ID || '';
const organizerEmail = process.env.SIGE_TEST_ORGANIZER_EMAIL || '';
const organizerPassword = process.env.SIGE_TEST_ORGANIZER_PASSWORD || '';
const eventTitle = `SIGE Sprint10 Integration ${runId}`;
const ctx = {};
let db;

function safeDbName() {
  try {
    return decodeURIComponent(new URL(process.env.DATABASE_URL).pathname.replace(/^\/+/, ''));
  } catch {
    return '';
  }
}

if (process.env.SIGE_TEST_RUN_BACKEND_FLOWS !== '1') {
  throw new Error('Execucao bloqueada: use npm run test:backend-flows para criar um banco isolado.');
}
if (!/^sige_s10_test_[a-z0-9_]+$/i.test(safeDbName())) {
  throw new Error('Execucao bloqueada: DATABASE_URL nao aponta para o banco temporario SIGE Sprint 10.');
}
if (!baseUrl || !runId || !organizerEmail || !organizerPassword) {
  throw new Error('Configuracao de teste incompleta; nenhum fluxo foi executado.');
}

function expectStatus(response, allowed, label) {
  const statuses = Array.isArray(allowed) ? allowed : [allowed];
  const details = response && response.body && response.body.message
    ? `; mensagem=${String(response.body.message).slice(0, 240)}`
    : '';
  assert.ok(statuses.includes(response.status),
    `${label}: esperado HTTP ${statuses.join('/')} e recebido HTTP ${response.status}${details}`);
}

function agent() {
  return request.agent(baseUrl);
}

function newStudentPayload(index) {
  return {
    name: `Aluno Teste Sprint10 ${index}`,
    email: `s10-${runId}-aluno${index}@example.test`,
    password: 'Temp-SIGE-Sprint10-Password!9',
    passwordConfirmation: 'Temp-SIGE-Sprint10-Password!9',
  };
}

function binaryParser(response, callback) {
  const chunks = [];
  response.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
  response.on('end', () => callback(null, Buffer.concat(chunks)));
}

before(async () => {
  db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();

  const organizerId = `c${crypto.randomBytes(12).toString('hex')}`;
  const passwordHash = await argon2.hash(organizerPassword);
  await db.query(
    'INSERT INTO "User" ("id", "name", "email", "password", "role") VALUES ($1, $2, $3, $4, $5::"UserRole")',
    [organizerId, 'Organizador de Teste Sprint10', organizerEmail, passwordHash, 'ORGANIZADOR'],
  );
  ctx.organizerId = organizerId;

  // Segundo organizador no banco descartavel para validar o isolamento por proprietario.
  ctx.secondOrganizerEmail = `s10-${runId}-outsider@example.test`;
  ctx.secondOrganizerPassword = 'Temp-SIGE-Sprint10-Organizer2!9';
  const secondOrganizerId = `c${crypto.randomBytes(12).toString('hex')}`;
  const secondOrganizerHash = await argon2.hash(ctx.secondOrganizerPassword);
  await db.query(
    'INSERT INTO "User" ("id", "name", "email", "password", "role") VALUES ($1, $2, $3, $4, $5::"UserRole")',
    [secondOrganizerId, 'Segundo Organizador Teste Sprint10', ctx.secondOrganizerEmail, secondOrganizerHash, 'ORGANIZADOR'],
  );
  ctx.secondOrganizerId = secondOrganizerId;
});

after(async () => {
  if (!db) return;
  try {
    const rows = await db.query(
      'SELECT c."filePath" FROM "Certificate" c JOIN "Event" e ON e."id" = c."eventId" WHERE e."title" = $1',
      [eventTitle],
    );
    const storageRoot = path.resolve(process.cwd(), 'storage', 'certificates');
    for (const row of rows.rows) {
      const file = path.resolve(process.cwd(), row.filePath);
      if ((file.startsWith(storageRoot + path.sep) || file === storageRoot) && fs.existsSync(file)) {
        fs.rmSync(file, { force: true });
      }
    }
  } catch (error) {
    console.warn(`Limpeza de arquivos temporarios de certificado incompleta: ${error.message}`);
  } finally {
    await db.end().catch(() => {});
  }
});

test('fluxos integrados do backend no PostgreSQL isolado', async (t) => {
  await t.test('autenticacao, identidade e permissao por perfil', async () => {
    ctx.organizer = agent();
    let response = await ctx.organizer.post('/auth/login').send({
      email: organizerEmail,
      password: organizerPassword,
    }).timeout({ deadline: 15000 });
    expectStatus(response, [200, 201], 'Login do organizador');
    assert.equal(response.body.role, 'ORGANIZADOR', 'Login nao retornou perfil ORGANIZADOR');

    response = await ctx.organizer.get('/auth/me').timeout({ deadline: 15000 });
    expectStatus(response, 200, 'Identidade autenticada do organizador');
    assert.ok(response.body && (response.body.sub || response.body.id), 'JWT nao identificou o organizador');

    ctx.secondOrganizer = agent();
    response = await ctx.secondOrganizer.post('/auth/login').send({
      email: ctx.secondOrganizerEmail,
      password: ctx.secondOrganizerPassword,
    }).timeout({ deadline: 15000 });
    expectStatus(response, [200, 201], 'Login do segundo organizador');
    assert.equal(response.body.role, 'ORGANIZADOR');
    assert.ok(response.headers['set-cookie'], 'Login do segundo organizador nao emitiu cookie');

    ctx.student = agent();
    response = await ctx.student.post('/auth/register').send(newStudentPayload(1)).timeout({ deadline: 15000 });
    expectStatus(response, [200, 201], 'Cadastro do aluno 1');
    assert.equal(response.body.role, 'ALUNO', 'Cadastro publico nao deve elevar privilegios');
    ctx.studentUser = response.body;

    ctx.student2 = agent();
    response = await ctx.student2.post('/auth/register').send(newStudentPayload(2)).timeout({ deadline: 15000 });
    expectStatus(response, [200, 201], 'Cadastro do aluno 2');
    assert.equal(response.body.role, 'ALUNO');
    ctx.student2User = response.body;

    response = await ctx.student.post('/events').send({
      title: `Tentativa nao autorizada ${runId}`,
      description: 'Este evento nao deve ser criado por aluno.',
      startDate: new Date(Date.now() + 3600000).toISOString(),
      endDate: new Date(Date.now() + 7200000).toISOString(),
    }).timeout({ deadline: 15000 });
    expectStatus(response, 403, 'Aluno nao pode criar evento');

    response = await ctx.student.get('/dashboard/overview').timeout({ deadline: 15000 });
    expectStatus(response, 403, 'Aluno nao pode acessar dashboard administrativo');
  });

  await t.test('criacao, publicacao e consulta publica de evento e acoes', async (t) => {
    if (!ctx.organizer || !ctx.student || !ctx.student2User) return t.skip('Pre-requisito de autenticacao falhou.');

    const baseMinute = Math.ceil(Date.now() / 60000) * 60000;
    ctx.eventDates = {
      // Keep actions over 24 hours away so RN07 permits cancellation.
      start: new Date(baseMinute + 49 * 60 * 60000),
      end: new Date(baseMinute + 56 * 60 * 60000),
      action1Start: new Date(baseMinute + 50 * 60 * 60000),
      action1End: new Date(baseMinute + 51 * 60 * 60000),
      action2Start: new Date(baseMinute + 52 * 60 * 60000),
      action2End: new Date(baseMinute + 53 * 60 * 60000),
    };

    let response = await ctx.organizer.post('/events').send({
      title: eventTitle,
      description: 'Evento de integracao backend para validar os fluxos completos da Sprint 10.',
      startDate: ctx.eventDates.start.toISOString(),
      endDate: ctx.eventDates.end.toISOString(),
      location: 'Ambiente PostgreSQL de testes',
      category: 'Oficina',
      workloadMinutes: 120,
      registrationStartDate: new Date(baseMinute - 60 * 60000).toISOString(),
      registrationEndDate: new Date(baseMinute + 48 * 60 * 60000).toISOString(),
      totalCapacity: 21,
    }).timeout({ deadline: 15000 });
    expectStatus(response, [200, 201], 'Criacao de evento');
    assert.ok(response.body.id, 'Evento criado sem identificador');
    ctx.event = response.body;

    await t.test('somente o criador vê o rascunho nas listas e no acesso direto', async () => {
      const own = await ctx.organizer.get('/events/manageable/drafts');
      expectStatus(own, 200, 'Rascunhos do criador');
      assert.ok(own.body.some(event => event.id === ctx.event.id));
      const publicDrafts = await request(baseUrl).get('/events');
      expectStatus(publicDrafts, 200, 'Catálogo sem rascunhos');
      assert.deepEqual(publicDrafts.body.data, []);
      assert.equal(publicDrafts.body.meta.total, 0);

      const adminEmail = `s10-${runId}-admin@example.test`;
      await db.query(
        'INSERT INTO "User" ("id","name","email","password","role") SELECT $1,$2,$3,"password",$4::"UserRole" FROM "User" WHERE id=$5',
        [crypto.randomUUID(), 'Admin de teste', adminEmail, 'ADMIN', ctx.organizerId],
      );
      const admin = agent();
      ctx.admin = admin;
      expectStatus(await admin.post('/auth/login').send({ email: adminEmail, password: organizerPassword }), [200, 201], 'Login do administrador');
      for (const viewer of [ctx.secondOrganizer, admin]) {
        const drafts = await viewer.get('/events/manageable/drafts');
        expectStatus(drafts, 200, 'Lista de rascunhos');
        assert.ok(!drafts.body.some(event => event.id === ctx.event.id));
        const matches = await viewer.get('/events/manageable/search').query({ title: ctx.event.title });
        expectStatus(matches, 200, 'Busca de eventos');
        assert.ok(!matches.body.some(event => event.id === ctx.event.id));
        const filters = await viewer.get('/dashboard/filters');
        expectStatus(filters, 200, 'Filtros do painel');
        assert.ok(!filters.body.events.some(event => event.id === ctx.event.id));
        expectStatus(await viewer.get(`/events/${ctx.event.id}/manage`), 403, 'Acesso por link');
      }
    });

    await t.test('páginas privadas exigem sessão e respeitam o perfil no acesso direto', async () => {
      const visitor = request(baseUrl);
      for (const path of ['/painel', '/inscricoes', '/certificados', '/configuracoes/perfil', '/configuracoes/auditoria']) {
        const redirect = await visitor.get(path).redirects(0);
        expectStatus(redirect, 302, path);
        assert.equal(redirect.headers.location, '/entrar');
        assert.match(redirect.headers['cache-control'], /no-store/);
      }
      expectStatus(await visitor.get('/eventos'), 200, 'Catálogo público');
      expectStatus(await visitor.get('/users/me'), 401, 'API do perfil');
      expectStatus(await visitor.get('/audit-logs'), 401, 'API da auditoria');
      expectStatus(await ctx.student.get('/configuracoes/perfil'), 200, 'Perfil do aluno');
      expectStatus(await ctx.student.get('/participantes'), 403, 'Participantes para aluno');
      expectStatus(await ctx.student.get('/configuracoes/auditoria'), 403, 'Auditoria para aluno');
      expectStatus(await ctx.organizer.get('/participantes'), 200, 'Participantes para organizador');
      expectStatus(await ctx.organizer.get('/usuarios'), 403, 'Usuários para organizador');
      expectStatus(await ctx.admin.get('/configuracoes/auditoria'), 200, 'Auditoria para administrador');
    });

    // SEGMENTO DE TESTES NEGATIVOS SPRINT10: um organizador nao administra evento alheio.
    await t.test('organizador nao pode administrar evento de outro organizador', async () => {
      const foreignResponse = await ctx.secondOrganizer.get(`/events/${ctx.event.id}/manage`).timeout({ deadline: 15000 });
      expectStatus(foreignResponse, 403, 'Isolamento entre organizadores');
      const persisted = await db.query('SELECT "organizerId" FROM "Event" WHERE "id" = $1', [ctx.event.id]);
      assert.equal(persisted.rows[0]?.organizerId, ctx.organizerId, 'O evento nao deve mudar de proprietario');
    });

    response = await ctx.organizer.post(`/events/${ctx.event.id}/actions`).send({
      title: `Acao principal ${runId}`,
      description: 'Acao principal usada para presenca e certificado.',
      startDate: ctx.eventDates.action1Start.toISOString(),
      endDate: ctx.eventDates.action1End.toISOString(),
      durationMinutes: 60,
      capacity: 1,
      location: 'Sala de testes A',
    }).timeout({ deadline: 15000 });
    expectStatus(response, [200, 201], 'Criacao da acao principal');
    assert.ok(response.body.id, 'Acao principal sem identificador');
    ctx.action1 = response.body;

    response = await ctx.organizer.post(`/events/${ctx.event.id}/actions`).send({
      title: `Acao cancelamento ${runId}`,
      description: 'Acao auxiliar para testar cancelamento de inscricao.',
      startDate: ctx.eventDates.action2Start.toISOString(),
      endDate: ctx.eventDates.action2End.toISOString(),
      durationMinutes: 60,
      capacity: 20,
      location: 'Sala de testes B',
    }).timeout({ deadline: 15000 });
    expectStatus(response, [200, 201], 'Criacao da acao de cancelamento');
    assert.ok(response.body.id, 'Acao de cancelamento sem identificador');
    ctx.action2 = response.body;

    response = await ctx.organizer.post(`/events/${ctx.event.id}/publish`).timeout({ deadline: 15000 });
    expectStatus(response, [200, 201], 'Publicacao do evento');
    assert.equal(response.body.status, 'PUBLICADO');
    ctx.eventPublished = true;
    await t.test('catálogo preserva dados, ordem e totais da listagem filtrada', async () => {
      const catalog = request(baseUrl);
      const [first, filtered, empty] = await Promise.all([
        catalog.get('/events').query({ page: 1, limit: 1 }),
        catalog.get('/events').query({ title: eventTitle, page: 1, limit: 1 }),
        catalog.get('/events').query({ page: 2, limit: 1 }),
      ]);
      expectStatus(first, 200, 'Página pública do catálogo');
      expectStatus(filtered, 200, 'Catálogo com filtro');
      expectStatus(empty, 200, 'Página além do catálogo');
      assert.deepEqual(first.body, filtered.body);
      assert.deepEqual(first.body.data.map(event => event.id), [ctx.event.id]);
      assert.deepEqual(first.body.data[0].actions.map(action => action.id), [ctx.action1.id, ctx.action2.id]);
      assert.equal(first.body.data[0].actions[0].startDate, ctx.eventDates.action1Start.toISOString());
      assert.deepEqual(empty.body, { data: [], meta: { page: 2, limit: 1, total: 1, pages: 1 } });
    });
    response = await request(baseUrl).get(`/events/${ctx.event.id}`).timeout({ deadline: 15000 });
    expectStatus(response, 200, 'Consulta publica do evento publicado');
    assert.equal(response.body.id, ctx.event.id);

    response = await request(baseUrl).get(`/events/${ctx.event.id}/actions`).timeout({ deadline: 15000 });
    expectStatus(response, 200, 'Consulta publica das acoes do evento');
  });

  await t.test('inscricao por acao e cancelamento com persistencia de estado', async (t) => {
    if (!ctx.eventPublished || !ctx.action1 || !ctx.action2 || !ctx.student || !ctx.student2) {
      return t.skip('Pre-requisito de evento, acoes ou usuarios falhou.');
    }

    let response = await ctx.student.post(`/registrations/actions/${ctx.action1.id}`).send({}).timeout({ deadline: 15000 });
    expectStatus(response, [200, 201], 'Inscricao do aluno na acao principal');
    ctx.registration1 = response.body;
    if (!ctx.registration1.id) {
      const row = await db.query(
        'SELECT "id" FROM "Registration" WHERE "userId" = $1 AND "actionId" = $2',
        [ctx.studentUser.id, ctx.action1.id],
      );
      assert.ok(row.rowCount, 'Inscricao principal nao foi persistida');
      ctx.registration1 = { id: row.rows[0].id };
    }

    // SEGMENTO DE TESTES NEGATIVOS SPRINT10: duplicidade e lotacao devem ser rejeitadas sem inserir linhas extras.
    await t.test('inscricao duplicada na mesma acao e rejeitada', async () => {
      const duplicateResponse = await ctx.student.post(`/registrations/actions/${ctx.action1.id}`).send({}).timeout({ deadline: 15000 });
      expectStatus(duplicateResponse, 409, 'Inscricao duplicada');
      const count = await db.query(
        'SELECT COUNT(*)::int AS total FROM "Registration" WHERE "userId" = $1 AND "actionId" = $2',
        [ctx.studentUser.id, ctx.action1.id],
      );
      assert.equal(count.rows[0].total, 1, 'Inscricao duplicada criou registros extras');
    });

    await t.test('lotacao da acao impede inscricao adicional', async () => {
      const fullResponse = await ctx.student2.post(`/registrations/actions/${ctx.action1.id}`).send({}).timeout({ deadline: 15000 });
      expectStatus(fullResponse, 409, 'Acao com capacidade esgotada');
      const count = await db.query(
        'SELECT COUNT(*)::int AS total FROM "Registration" WHERE "userId" = $1 AND "actionId" = $2',
        [ctx.student2User.id, ctx.action1.id],
      );
      assert.equal(count.rows[0].total, 0, 'Inscricao acima da capacidade foi persistida');
    });

    response = await ctx.student2.post(`/registrations/actions/${ctx.action2.id}`).send({}).timeout({ deadline: 15000 });
    expectStatus(response, [200, 201], 'Inscricao do aluno 2 na acao auxiliar');
    ctx.registration2 = response.body;
    if (!ctx.registration2.id) {
      const row = await db.query(
        'SELECT "id" FROM "Registration" WHERE "userId" = $1 AND "actionId" = $2',
        [ctx.student2User.id, ctx.action2.id],
      );
      assert.ok(row.rowCount, 'Inscricao auxiliar nao foi persistida');
      ctx.registration2 = { id: row.rows[0].id };
    }

    // SEGMENTO DE TESTES NEGATIVOS SPRINT10: nao pode cancelar a inscricao de outra pessoa.
    await t.test('participante nao pode cancelar inscricao alheia', async () => {
      const foreignCancel = await ctx.student.delete(`/registrations/actions/${ctx.action2.id}`).timeout({ deadline: 15000 });
      expectStatus(foreignCancel, 404, 'Tentativa de cancelar inscricao alheia');
      const unchanged = await db.query(
        'SELECT "status" FROM "Registration" WHERE "id" = $1 AND "userId" = $2',
        [ctx.registration2.id, ctx.student2User.id],
      );
      assert.equal(unchanged.rows[0]?.status, 'ACTIVE', 'A inscricao de outro participante foi alterada');
    });

    response = await ctx.student2.delete(`/registrations/actions/${ctx.action2.id}`).timeout({ deadline: 15000 });
    expectStatus(response, [200, 202], 'Cancelamento da propria inscricao');

    const status = await db.query(
      'SELECT "status", "cancelledAt" FROM "Registration" WHERE "id" = $1',
      [ctx.registration2.id],
    );
    assert.equal(status.rows[0]?.status, 'CANCELLED', 'Cancelamento nao foi persistido como CANCELLED');
    assert.ok(status.rows[0]?.cancelledAt, 'Cancelamento sem timestamp cancelledAt');
  });

  await t.test('registro de presenca, encerramento e emissao/validacao de certificado', async (t) => {
    if (!ctx.event || !ctx.action1 || !ctx.action2 || !ctx.registration1 || !ctx.organizer) {
      return t.skip('Pre-requisito de inscricao/evento falhou.');
    }

    const now = Date.now();
    const eventStart = new Date(now - 6 * 60 * 60000);
    const eventEnd = new Date(now - 10 * 60000);
    const action1Start = new Date(now - 5 * 60 * 60000);
    const action1End = new Date(now - 4 * 60 * 60000);
    const action2Start = new Date(now - 3 * 60 * 60000);
    const action2End = new Date(now - 2 * 60 * 60000);

    await db.query(
      'UPDATE "Event" SET "startDate" = $1, "endDate" = $2, "registrationStartDate" = $3, "registrationEndDate" = $4, "updatedAt" = NOW() WHERE "id" = $5',
      [eventStart, eventEnd, new Date(now - 8 * 60 * 60000), new Date(now - 7 * 60 * 60000), ctx.event.id],
    );
    await db.query(
      'UPDATE "Action" SET "startDate" = $1, "endDate" = $2, "updatedAt" = NOW() WHERE "id" = $3',
      [action1Start, action1End, ctx.action1.id],
    );
    await db.query(
      'UPDATE "Action" SET "startDate" = $1, "endDate" = $2, "updatedAt" = NOW() WHERE "id" = $3',
      [action2Start, action2End, ctx.action2.id],
    );

    // SEGMENTO DE TESTES NEGATIVOS SPRINT10: um aluno nao pode registar presenca.
    await t.test('aluno nao pode registrar presenca', async () => {
      const denied = await ctx.student.post('/presences').send({ registrationId: ctx.registration1.id }).timeout({ deadline: 15000 });
      expectStatus(denied, 403, 'Aluno tenta registrar presenca');
      const count = await db.query('SELECT COUNT(*)::int AS total FROM "Presence" WHERE "registrationId" = $1', [ctx.registration1.id]);
      assert.equal(count.rows[0].total, 0, 'A tentativa nao autorizada criou presenca');
    });

    let response = await ctx.organizer.post('/presences').send({
      registrationId: ctx.registration1.id,
    }).timeout({ deadline: 15000 });
    expectStatus(response, [200, 201], 'Registro de presenca do inscrito');
    const presence = await db.query(
      'SELECT "id" FROM "Presence" WHERE "registrationId" = $1',
      [ctx.registration1.id],
    );
    assert.equal(presence.rowCount, 1, 'Presenca nao foi persistida exatamente uma vez');

    // SEGMENTO DE TESTES NEGATIVOS SPRINT10: presença e unica por inscricao.
    await t.test('presenca duplicada e rejeitada', async () => {
      const duplicatePresence = await ctx.organizer.post('/presences').send({ registrationId: ctx.registration1.id }).timeout({ deadline: 15000 });
      expectStatus(duplicatePresence, 409, 'Presenca duplicada');
      const count = await db.query('SELECT COUNT(*)::int AS total FROM "Presence" WHERE "registrationId" = $1', [ctx.registration1.id]);
      assert.equal(count.rows[0].total, 1, 'Foi persistida mais de uma presenca para a inscricao');
    });

    response = await ctx.organizer.post(`/actions/${ctx.action1.id}/close`).timeout({ deadline: 15000 });
    expectStatus(response, [200, 201], 'Encerramento da acao principal');
    response = await ctx.organizer.post(`/actions/${ctx.action2.id}/close`).timeout({ deadline: 15000 });
    expectStatus(response, [200, 201], 'Encerramento da acao auxiliar');
    response = await ctx.organizer.post(`/events/${ctx.event.id}/close`).timeout({ deadline: 15000 });
    expectStatus(response, [200, 201], 'Encerramento do evento');

    await t.test('emissao nova pela rota antiga de inscricao e rejeitada', async () => {
      const legacy = await ctx.organizer.post(`/certificates/registrations/${ctx.registration1.id}/issue`).send({}).timeout({ deadline: 20000 });
      expectStatus(legacy, 400, 'Emissao pela rota antiga');
      const count = await db.query('SELECT COUNT(*)::int AS total FROM "Certificate" WHERE "registrationId" = $1', [ctx.registration1.id]);
      assert.equal(count.rows[0].total, 0, 'A rota antiga nao deve criar um novo certificado por inscricao');
    });

    response = await ctx.student.get(`/certificates/events/${ctx.event.id}/eligibility`).timeout({ deadline: 15000 });
    expectStatus(response, 200, 'Elegibilidade consolidada do participante');
    assert.equal(response.body.eligible, true);
    assert.equal(response.body.attendancePercent, 100);
    assert.equal(response.body.attendedMinutes, 60);

    response = await ctx.organizer.post(`/certificates/events/${ctx.event.id}/issue`).send({ userId: ctx.studentUser.id }).timeout({ deadline: 20000 });
    expectStatus(response, [200, 201], 'Emissao de certificado');
    assert.equal(response.body.alreadyExisted, false, 'Primeira emissao nao deveria retornar certificado existente');
    const certificate = await db.query(
      'SELECT c."id", c."validationCode", c."filePath" FROM "Certificate" c WHERE c."eventId" = $1 AND c."userId" = $2 AND c."scope" = $3',
      [ctx.event.id, ctx.studentUser.id, 'EVENT'],
    );
    assert.equal(certificate.rowCount, 1, 'Certificado nao foi persistido exatamente uma vez');
    ctx.certificate = certificate.rows[0];

    // SEGMENTO DE TESTES NEGATIVOS SPRINT10: reemissao deve ser idempotente e nao gerar duplicata.
    await t.test('reemissao de certificado retorna o existente', async () => {
      const repeatIssue = await ctx.organizer.post(`/certificates/events/${ctx.event.id}/issue`).send({ userId: ctx.studentUser.id }).timeout({ deadline: 20000 });
      expectStatus(repeatIssue, [200, 201], 'Reemissao idempotente de certificado');
      assert.equal(repeatIssue.body.alreadyExisted, true, 'Reemissao nao sinalizou o certificado existente');
      const count = await db.query('SELECT COUNT(*)::int AS total FROM "Certificate" WHERE "eventId" = $1 AND "userId" = $2 AND "scope" = $3', [ctx.event.id, ctx.studentUser.id, 'EVENT']);
      assert.equal(count.rows[0].total, 1, 'Reemissao criou certificado duplicado');
    });

    response = await request(baseUrl).get(`/certificates/validate/${encodeURIComponent(ctx.certificate.validationCode)}`).timeout({ deadline: 15000 });
    expectStatus(response, 200, 'Validacao publica do certificado');
    assert.equal(response.body.valid, true, 'O certificado emitido nao foi validado como valido');

    response = await ctx.student.get(`/certificates/${ctx.certificate.id}/download`)
      .buffer(true)
      .parse(binaryParser)
      .timeout({ deadline: 20000 });
    expectStatus(response, 200, 'Download do PDF pelo participante');
    const pdf = Buffer.isBuffer(response.body) ? response.body : Buffer.from(response.text || '');
    assert.ok(pdf.subarray(0, 4).toString('ascii') === '%PDF', 'O download nao contem uma assinatura PDF valida');

    // SEGMENTO DE TESTES NEGATIVOS SPRINT10: certificados privados nao sao acessiveis a outros participantes.
    await t.test('participante nao consulta nem baixa certificado de outra pessoa', async () => {
      const details = await ctx.student2.get(`/certificates/${ctx.certificate.id}`).timeout({ deadline: 15000 });
      expectStatus(details, 403, 'Consulta de certificado alheio');
      const download = await ctx.student2.get(`/certificates/${ctx.certificate.id}/download`).timeout({ deadline: 15000 });
      expectStatus(download, 403, 'Download de certificado alheio');
    });
  });

  await t.test('dashboard, relatorios e exportacoes autenticadas', async (t) => {
    if (!ctx.event || !ctx.organizer) return t.skip('Pre-requisito de dashboard falhou.');

    let response = await ctx.organizer.get('/dashboard/overview').query({ eventId: ctx.event.id }).timeout({ deadline: 20000 });
    expectStatus(response, 200, 'Dashboard overview');
    assert.equal(typeof response.body, 'object');

    response = await ctx.organizer.get('/dashboard/filters').timeout({ deadline: 20000 });
    expectStatus(response, 200, 'Filtros do dashboard');

    response = await ctx.organizer.get('/dashboard/events').query({ eventId: ctx.event.id }).timeout({ deadline: 20000 });
    expectStatus(response, 200, 'Indicadores por evento');

    response = await ctx.organizer.get('/dashboard/actions').query({ eventId: ctx.event.id }).timeout({ deadline: 20000 });
    expectStatus(response, 200, 'Indicadores por acao');

    for (const type of ['events', 'registrations', 'attendance', 'certificates']) {
      response = await ctx.organizer.get(`/reports/${type}`).query({ eventId: ctx.event.id }).timeout({ deadline: 20000 });
      expectStatus(response, 200, `Relatorio JSON ${type}`);
      assert.equal(typeof response.body, 'object');

      response = await ctx.organizer.get(`/reports/${type}/export`).query({ eventId: ctx.event.id, format: 'csv' }).timeout({ deadline: 20000 });
      expectStatus(response, 200, `Exportacao CSV ${type}`);
      const csv = typeof response.text === 'string' ? response.text : response.body.toString('utf8');
      assert.ok(csv.length > 10, `CSV ${type} esta vazio`);
    }

    response = await ctx.student.get('/reports').timeout({ deadline: 15000 });
    expectStatus(response, 403, 'Aluno sem permissao para relatorios');
  });
  await t.test('manuscrito usa modelo e salva texto revisado padronizado', async (t) => {
    if (!ctx.event || !ctx.organizer || !ctx.student) return t.skip('Pre-requisito de evento ou autenticacao falhou.');
    let response = await ctx.organizer.get('/reports/scans/template').timeout({ deadline: 15000 });
    expectStatus(response, 200, 'Modelo de manuscrito');
    assert.match(response.headers['content-type'], /application\/pdf/);
    assert.equal(Buffer.from(response.body).subarray(0, 5).toString(), '%PDF-');
    response = await ctx.organizer.post('/reports/scans/organize').send({ text: 'Local: Cedro\nEvento: Oficina\nParticipantes: 25\nAnotacao adicional' }).timeout({ deadline: 15000 });
    expectStatus(response, [200, 201], 'Organizacao do manuscrito');
    assert.equal(response.body.fields.event, 'Oficina');
    assert.equal(response.body.fields.participants, '25');
    assert.equal(response.body.fields.capacity, '');
    assert.match(response.body.text, /Outros trechos reconhecidos: Anotacao adicional/);
    response = await ctx.organizer.post('/reports/scans').send({ eventId: ctx.event.id, text: response.body.text }).timeout({ deadline: 15000 });
    expectStatus(response, [200, 201], 'Salvamento do manuscrito');
    const savedId = response.body.id;
    response = await ctx.organizer.get('/reports/scans/list').query({ eventId: ctx.event.id }).timeout({ deadline: 15000 });
    expectStatus(response, 200, 'Lista de manuscritos do evento');
    assert.ok(response.body.some(item => item.id === savedId && item.text.includes('Evento: Oficina')));
    response = await ctx.student.get('/reports/scans/template').timeout({ deadline: 15000 });
    expectStatus(response, 403, 'Aluno sem acesso ao modelo gerencial');
  });
  await t.test('lista autenticada prioriza eventos do organizador em todas as paginas', async (t) => {
    if (!ctx.organizer || !ctx.student || !ctx.organizerId || !ctx.secondOrganizerId) {
      return t.skip('Pre-requisito de autenticacao falhou.');
    }
    const title = `SIGE ordem ${runId}`;
    const mine = [], others = [];
    for (let i = 0; i < 46; i++) {
      const owned = i < 22;
      const draft = i === 45;
      const id = `c${crypto.randomBytes(12).toString('hex')}`;
      const sequence = owned ? i : i - 22;
      const start = new Date(Date.UTC(2099, owned ? 1 : 0, sequence + 1, 12));
      const end = new Date(start.getTime() + 60 * 60 * 1000);
      await db.query(
        'INSERT INTO "Event" ("id", "title", "description", "startDate", "endDate", "status", "organizerId", "updatedAt") VALUES ($1, $2, $3, $4, $5, $6::"EventStatus", $7, NOW())',
        [id, title, 'Evento isolado para teste de ordenacao.', start, end, draft ? 'RASCUNHO' : 'PUBLICADO', owned ? ctx.organizerId : ctx.secondOrganizerId],
      );
      if (!draft) (owned ? mine : others).push(id);
    }
    const ids = [];
    for (let page = 1; page <= 3; page++) {
      const response = await ctx.organizer.get('/events/organizer/list').query({ title, page, limit: 20 }).timeout({ deadline: 15000 });
      expectStatus(response, 200, `Pagina ${page} da lista do organizador`);
      assert.equal(response.body.meta.total, 45);
      assert.equal(response.body.meta.pages, 3);
      ids.push(...response.body.data.map(event => event.id));
    }
    assert.deepEqual(ids, [...mine, ...others]);
    const anonymous = await request(baseUrl).get('/events/organizer/list').timeout({ deadline: 15000 });
    expectStatus(anonymous, 401, 'Lista do organizador sem autenticacao');
    const student = await ctx.student.get('/events/organizer/list').timeout({ deadline: 15000 });
    expectStatus(student, 403, 'Lista do organizador com perfil de aluno');
  });
  // TESTES ADICIONAIS AUTH-02 AUTH-03 USR-01
  await t.test('AUTH-02: login rejeita credenciais inválidas sem emitir cookie', async () => {
    const invalidEmail = await agent().post('/auth/login').send({
      email: `inexistente-${runId}@example.test`,
      password: 'Senha-Incorreta-123!',
    }).timeout({ deadline: 15000 });

    expectStatus(invalidEmail, 401, 'Login com email inexistente');
    assert.equal(invalidEmail.headers['set-cookie'], undefined,
      'Login inválido não deve emitir cookie de autenticação');

    const invalidPassword = await agent().post('/auth/login').send({
      email: organizerEmail,
      password: 'Senha-Incorreta-123!',
    }).timeout({ deadline: 15000 });

    expectStatus(invalidPassword, 401, 'Login com senha incorreta');
    assert.equal(invalidPassword.headers['set-cookie'], undefined,
      'Senha incorreta não deve emitir cookie de autenticação');

    assert.equal(
      invalidEmail.body.message,
      invalidPassword.body.message,
      'As respostas não devem revelar se o email existe',
    );
  });

  await t.test('AUTH-03: logout limpa o cookie e o agente perde a sessão', async () => {
    // The second organizer was already authenticated during setup. Logging
    // out this user preserves the primary organizer's session for USR-02.
    const client = ctx.secondOrganizer;
    let response = await client.get('/auth/me').timeout({ deadline: 15000 });
    expectStatus(response, 200, 'Sessao do segundo organizador antes do logout');

    response = await client.post('/auth/logout').timeout({ deadline: 15000 });
    expectStatus(response, [200, 201], 'Logout');

    const cookies = response.headers['set-cookie'] || [];
    const clearingCookie = cookies.find((cookie) => /^access_token=/.test(cookie));
    assert.ok(clearingCookie, 'Logout não enviou instrução para limpar access_token');
    assert.match(clearingCookie, /Expires=/i,
      'Cookie de logout deveria ter expiração explícita');

    response = await client.get('/auth/me').timeout({ deadline: 15000 });
    expectStatus(response, 401, 'Identidade após logout');
  });

  await t.test('USR-01: cadastro rejeita dados inválidos e email duplicado', async () => {
    const base = newStudentPayload(91);

    const invalid = await agent().post('/auth/register').send({
      ...base,
      email: 'email-invalido',
      password: '123',
      passwordConfirmation: 'Outra-Senha-123!',
      isAdmin: true,
    }).timeout({ deadline: 15000 });

    expectStatus(invalid, 400, 'Cadastro com dados inválidos');
    assert.ok(invalid.body.message, 'Resposta de validação sem mensagem');

    const duplicate = await agent().post('/auth/register').send({
      ...base,
      email: ctx.studentUser.email,
    }).timeout({ deadline: 15000 });

    expectStatus(duplicate, 409, 'Cadastro com email já utilizado');
  });

  await t.test('USR-02: organizador não pode administrar usuários', async () => {
    const organizer = ctx.organizer;
    const session = await organizer.get('/auth/me').timeout({ deadline: 15000 });
    expectStatus(session, 200, 'Sessao do organizador para verificar permissoes');
    assert.equal(session.body.role, 'ORGANIZADOR');
    for (const [method, route, payload] of [
      ['get', '/users', undefined],
      ['get', `/users/${ctx.studentUser.id}`, undefined],
      ['patch', `/users/${ctx.studentUser.id}/role`, { role: 'ADMIN' }],
      ['delete', `/users/${ctx.studentUser.id}`, undefined],
    ]) {
      let operation = organizer[method](route);
      if (payload) operation = operation.send(payload);

      const response = await operation.timeout({ deadline: 15000 });
      expectStatus(response, 403, `Organizador sem permissão: ${method.toUpperCase()} ${route}`);
    }
  });

  await t.test('QA-03/04: última vaga concorrente, sobreposição e horários adjacentes', async (t) => {
    // Reuse the ordinary authenticated test sessions; the login/register rate
    // limits remain enabled and are shared by the integration scenarios.
    const organizer = ctx.organizer;
    const participants = [ctx.student, ctx.student2];
    const minute = Math.ceil(Date.now() / 60000) * 60000;
    const at = hours => new Date(minute + hours * 3600000).toISOString();
    const event = await organizer.post('/events').send({ title: `QA integridade ${runId}`, description: 'Evento isolado para validar vagas e horários.', startDate: at(49), endDate: at(58), location: 'Laboratório local', category: 'Oficina', workloadMinutes: 180, registrationStartDate: at(-1), registrationEndDate: at(48), totalCapacity: 10 });
    expectStatus(event, [200, 201], 'Evento QA');
    const actions = [];
    for (const [title, start, end] of [['Última vaga', 50, 51], ['Horário simultâneo', 50, 51], ['Horário adjacente', 51, 52]]) {
      const action = await organizer.post(`/events/${event.body.id}/actions`).send({ title, description: 'Atividade de teste isolada.', startDate: at(start), endDate: at(end), durationMinutes: 60, capacity: 1 });
      expectStatus(action, [200, 201], 'Ação QA'); actions.push(action.body.id);
    }
    expectStatus(await organizer.post(`/events/${event.body.id}/publish`), [200, 201], 'Publicação QA');
    const responses = await Promise.all(participants.map(client => client.post(`/registrations/actions/${actions[0]}`).send({})));
    const winner = responses.findIndex(response => [200, 201].includes(response.status));
    assert.ok(winner >= 0); assert.equal(responses.filter(response => [200, 201].includes(response.status)).length, 1);
    expectStatus(responses[1 - winner], 409, 'Última vaga ocupada');
    assert.equal(responses[1 - winner].body.code, 'WAITLIST_AVAILABLE');
    expectStatus(await participants[winner].post(`/registrations/actions/${actions[1]}`).send({}), 409, 'Horário sobreposto');
    expectStatus(await participants[winner].post(`/registrations/actions/${actions[2]}`).send({}), [200, 201], 'Horário adjacente');
    const count = await db.query('SELECT COUNT(*)::int AS total FROM "Registration" WHERE "actionId" = $1 AND status = $2', [actions[0], 'ACTIVE']);
    assert.equal(count.rows[0].total, 1);

    await t.test('QA-04: fila opt-in, consulta do titular e promoção ao liberar vaga', async () => {
      const waitingClient = participants[1 - winner];
      const activeClient = participants[winner];
      const waitPath = `/registrations/actions/${actions[0]}/waitlist`;
      const queued = await waitingClient.post(waitPath).send({}).timeout({ deadline: 15000 });
      expectStatus(queued, [200, 201], 'Entrada na fila de espera');
      assert.equal(queued.body.status, 'WAITING');
      assert.equal(queued.body.position, 1);
      const nextClient = ctx.admin;
      const next = await nextClient.post(waitPath).timeout({ deadline: 15000 });
      expectStatus(next, [200, 201], 'Entrada posterior na fila');
      assert.equal(next.body.position, 2);

      const ownList = await waitingClient.get('/registrations/waitlist/me').timeout({ deadline: 15000 });
      expectStatus(ownList, 200, 'Fila do participante');
      assert.ok(ownList.body.data.some(entry => entry.actionId === actions[0] && entry.status === 'WAITING' && entry.position === 1));
      const otherList = await activeClient.get('/registrations/waitlist/me').timeout({ deadline: 15000 });
      expectStatus(otherList, 200, 'Fila do outro participante');
      assert.ok(!otherList.body.data.some(entry => entry.actionId === actions[0]));

      expectStatus(await activeClient.delete(`/registrations/actions/${actions[0]}`).timeout({ deadline: 15000 }), [200, 202], 'Liberação de vaga');
      const promoted = await db.query('SELECT w.status, r.status AS registration_status FROM "WaitlistEntry" w JOIN "Registration" r ON r."actionId" = w."actionId" AND r."userId" = w."userId" WHERE w.id = $1', [queued.body.id]);
      assert.equal(promoted.rows[0]?.status, 'PROMOTED');
      assert.equal(promoted.rows[0]?.registration_status, 'ACTIVE');
      const nextList = await nextClient.get('/registrations/waitlist/me').timeout({ deadline: 15000 });
      expectStatus(nextList, 200, 'Consulta após primeira promoção');
      assert.ok(nextList.body.data.some(entry => entry.id === next.body.id && entry.status === 'WAITING' && entry.position === 1));
      expectStatus(await nextClient.delete(waitPath).timeout({ deadline: 15000 }), 200, 'Saída da segunda pessoa');
      const occupancy = await db.query('SELECT COUNT(*)::int AS total FROM "Registration" WHERE "actionId" = $1 AND status = $2', [actions[0], 'ACTIVE']);
      assert.equal(occupancy.rows[0].total, 1, 'Promoção deve respeitar a capacidade');

      const leavePath = `/registrations/actions/${actions[2]}/waitlist`;
      const waitingAgain = await waitingClient.post(leavePath).send({}).timeout({ deadline: 15000 });
      expectStatus(waitingAgain, [200, 201], 'Entrada em outra fila');
      expectStatus(await waitingClient.delete(leavePath).timeout({ deadline: 15000 }), [200, 202], 'Saída voluntária da fila');
      expectStatus(await activeClient.delete(`/registrations/actions/${actions[2]}`).timeout({ deadline: 15000 }), [200, 202], 'Liberação após saída da fila');
      const cancelled = await db.query('SELECT status FROM "WaitlistEntry" WHERE id = $1', [waitingAgain.body.id]);
      assert.equal(cancelled.rows[0]?.status, 'CANCELLED');
      const unoccupied = await db.query('SELECT COUNT(*)::int AS total FROM "Registration" WHERE "actionId" = $1 AND status = $2', [actions[2], 'ACTIVE']);
      assert.equal(unoccupied.rows[0].total, 0, 'Saída voluntária não pode gerar inscrição');
    });

    await t.test('QA-02: histórico administrativo persistente disponível apenas para administrador', async () => {
      assert.ok(ctx.admin, 'Sessão administrativa de homologação ausente');
      expectStatus(await organizer.post(`/events/${event.body.id}/publish`), 409, 'Operação administrativa rejeitada');
      expectStatus(await organizer.get('/audit-logs'), 403, 'Auditoria restrita');
      const listing = await ctx.admin.get('/audit-logs').query({ actorId: ctx.organizerId, limit: 25 });
      expectStatus(listing, 200, 'Consulta administrativa de auditoria');
      assert.ok(Array.isArray(listing.body.data));
      const publishRecords = listing.body.data.filter(entry => entry.targetId === event.body.id && entry.route.endsWith('/publish') && entry.method === 'POST');
      assert.ok(publishRecords.some(entry => entry.outcome === 'success' && [200, 201].includes(entry.statusCode)));
      assert.ok(publishRecords.some(entry => entry.outcome === 'failure' && entry.statusCode === 409));
      const rows = await db.query('SELECT COUNT(*)::int AS total FROM "AuditLog" WHERE "actorId" = $1 AND "targetId" = $2', [ctx.organizerId, event.body.id]);
      assert.ok(rows.rows[0].total >= 2, 'Auditoria deve persistir os resultados');
      assert.ok(publishRecords.every(entry => !Object.hasOwn(entry, 'body') && !Object.hasOwn(entry, 'headers')));
    });
  });
});
