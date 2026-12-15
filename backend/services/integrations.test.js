'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { isValidCnpj, lookupCnpj, lookupPuxaApenas } = require('./cnpja');
const { renderFollowUpTemplate, sendFollowUpEmail } = require('./resend');

test('backend SQLite legado recusa produção mesmo com bypass habilitado', () => {
  const { spawnSync } = require('node:child_process');
  const os = require('node:os');
  const fs = require('node:fs');
  const path = require('node:path');
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'ibex-prod-guard-'));
  try {
    const result = spawnSync(process.execPath, [path.join(__dirname, '..', 'server.js')], {
      env: { ...process.env, NODE_ENV: 'production', SCRAPER_ONLY: 'false', ALLOW_INSECURE_LEGACY_BACKEND: 'true', JWT_SECRET: 'test-secret', SQLITE_DATABASE_PATH: path.join(temp, 'test.sqlite'), PORT: '0' },
      encoding: 'utf8', timeout: 3000,
    });
    assert.equal(result.status, 1, 'O backend legado deve encerrar antes de aceitar conexões.');
    assert.match(result.stderr, /Backend SQLite bloqueado em produção/);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});

test('valida e normaliza a resposta da CNPJá', async () => {
  assert.equal(isValidCnpj('37.335.118/0001-80'), true);
  assert.equal(isValidCnpj('11.111.111/1111-11'), false);
  const result = await lookupCnpj('37.335.118/0001-80', {
    fetchImpl: async () => new Response(JSON.stringify({
      taxId: '37335118000180', alias: 'Ibex', company: { name: 'IBEX LTDA' },
      address: { street: 'Av. Teste', number: '10', city: 'São Paulo', state: 'SP', zip: '01000000' },
      phones: [{ area: '11', number: '999999999' }], status: { text: 'Ativa' },
    }), { status: 200 }),
  });
  assert.equal(result.legalName, 'IBEX LTDA');
  assert.equal(result.active, true);
  assert.match(result.address, /São Paulo/);
});

test('consulta CNPJ v2 normaliza a resposta do PuxaApenas sem expor a credencial', async () => {
  const result = await lookupPuxaApenas('37.335.118/0001-80', {
    token: 'token-de-teste',
    fetchImpl: async (url) => {
      const parsed = new URL(url);
      assert.equal(parsed.origin, 'https://api.puxapenas.com');
      assert.equal(parsed.pathname, '/consultar');
      assert.equal(parsed.searchParams.get('modulo'), 'cnpj_v1');
      assert.equal(parsed.searchParams.get('cnpj'), '37335118000180');
      assert.equal(parsed.searchParams.get('token'), 'token-de-teste');
      return new Response(JSON.stringify({
        cnpj: '37.335.118/0001-80', nome_fantasia: 'IBEX', razao_social: 'IBEX LTDA',
        situacao_cadastral: 'ATIVA', telefone: '(11) 99999-9999', email: 'contato@ibex.test',
        logradouro: 'Av. Teste', numero: '10', bairro: 'Centro', municipio: 'São Paulo', uf: 'SP', cep: '01000-000',
      }), { status: 200 });
    },
  });
  assert.equal(result.source, 'puxaapenas');
  assert.equal(result.tradeName, 'IBEX');
  assert.equal(result.legalName, 'IBEX LTDA');
  assert.equal(result.active, true);
  assert.match(result.address, /São Paulo/);
});

test('consulta CNPJ v2 traduz erros do envelope do PuxaApenas mesmo com HTTP 200', async () => {
  await assert.rejects(
    () => lookupPuxaApenas('37.335.118/0001-80', {
      token: 'token-de-teste',
      fetchImpl: async () => new Response(JSON.stringify({
        status: 429,
        data: { error: { code: '429', message: 'Too Many Requests' } },
        _meta: { limit: 300, used: 300 },
      }), { status: 200 }),
    }),
    error => error?.code === 'rate_limited' && error?.status === 503 && /Limite da Consulta CNPJ v2/.test(error.message),
  );
});

test('template de follow-up escapa conteúdo informado pelo usuário', () => {
  const html = renderFollowUpTemplate({ leadName: '<script>', message: 'Olá & bem-vindo' });
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /&lt;script&gt;/);
  assert.match(html, /Olá &amp; bem-vindo/);
});

test('envia payload idempotente para o Resend', async () => {
  const previousKey = process.env.RESEND_API_KEY;
  const previousFrom = process.env.RESEND_FROM_EMAIL;
  process.env.RESEND_API_KEY = 're_test';
  process.env.RESEND_FROM_EMAIL = 'CRM <crm@example.com>';
  try {
    const result = await sendFollowUpEmail({
      to: 'lead@example.com', subject: 'Follow-up', message: 'Mensagem',
      leadName: 'Ana', idempotencyKey: 'lead-1-node-2',
    }, {
      fetchImpl: async (url, options) => {
        assert.equal(url, 'https://api.resend.com/emails');
        assert.equal(options.headers['Idempotency-Key'], 'lead-1-node-2');
        const body = JSON.parse(options.body);
        assert.deepEqual(body.to, ['lead@example.com']);
        assert.match(body.html, /Ana/);
        return new Response(JSON.stringify({ id: 'email_123' }), { status: 200 });
      },
    });
    assert.equal(result.id, 'email_123');
  } finally {
    if (previousKey === undefined) delete process.env.RESEND_API_KEY; else process.env.RESEND_API_KEY = previousKey;
    if (previousFrom === undefined) delete process.env.RESEND_FROM_EMAIL; else process.env.RESEND_FROM_EMAIL = previousFrom;
  }
});
