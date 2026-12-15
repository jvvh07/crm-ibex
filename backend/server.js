if (process.env.SCRAPER_ONLY === 'true') {
  require('./scraper-server').startScraperServer();
} else {
const express = require('express');
const cors = require('cors');
const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const { initSchema, seedIfEmpty, resetDemoData } = require('./schema');
const { CnpjaError, lookupCnpj, normalizeCnpj } = require('./services/cnpja');
const { ResendError, sendFollowUpEmail } = require('./services/resend');
const { createScraperApp } = require('./scraper-app');

const app = express();
const PORT = process.env.PORT || 3000;
const IS_PRODUCTION = process.env.NODE_ENV === 'production';
const parsePositiveInt = (name, fallback) => {
  const value = Number.parseInt(process.env[name] || '', 10);
  return Number.isSafeInteger(value) && value > 0 ? value : fallback;
};
if (process.env.TRUST_PROXY === 'true') app.set('trust proxy', 1);

/* O backend SQLite é mantido somente para desenvolvimento e demonstração.
   Ele não implementa isolamento por team_id; em produção, a fonte oficial
   é o Supabase com RLS. Falhar no startup evita um deploy acidentalmente
   inseguro do servidor legado. */
if (IS_PRODUCTION) {
  throw new Error('Backend SQLite bloqueado em produção. Use um backend com isolamento e autorização por equipe.');
}

/**
 * MELHORIA (pós-auditoria): CORS estava totalmente aberto (`cors()` sem
 * opções aceita qualquer origem). Restrito à(s) origem(ns) do frontend via
 * FRONTEND_ORIGIN (aceita uma lista separada por vírgula, útil para rodar
 * front em mais de uma porta/domínio). Usamos uma função validadora em vez
 * de passar a string direto — com string fixa, o pacote `cors` "ecoa" o
 * mesmo Access-Control-Allow-Origin para QUALQUER requisição, mesmo vindas
 * de uma origem não permitida (o navegador ainda bloqueia a leitura da
 * resposta nesse caso, mas o cabeçalho fica logicamente incorreto).
 */
const ALLOWED_ORIGINS = (process.env.FRONTEND_ORIGIN || 'http://localhost:8080')
  .split(',').map(o => o.trim()).filter(Boolean);
app.use(cors({
  origin(origin, callback) {
    // Requisições sem header Origin (curl, apps mobile, server-to-server) são permitidas.
    if (!origin || ALLOWED_ORIGINS.includes(origin)) return callback(null, true);
    callback(new Error(`Origem não permitida pelo CORS: ${origin}`));
  },
}));
app.use(express.json({ limit: process.env.JSON_BODY_LIMIT || '1mb' }));
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Cache-Control', 'no-store');
  next();
});

/**
 * MELHORIA (pós-auditoria): autenticação real via JWT. Antes não havia
 * nenhuma verificação de identidade — qualquer requisição podia ler/
 * escrever todos os dados. O segredo pode ser fixado via JWT_SECRET (
 * necessário para tokens sobreviverem a um restart do servidor); sem ele,
 * um segredo aleatório é gerado a cada início (comportamento seguro por
 * padrão para desenvolvimento, mas desloga todo mundo a cada restart).
 */
if (IS_PRODUCTION && !process.env.JWT_SECRET) {
  throw new Error('JWT_SECRET é obrigatória em produção.');
}
const JWT_SECRET = process.env.JWT_SECRET || crypto.randomBytes(32).toString('hex');
if (!process.env.JWT_SECRET) {
  console.warn('[auth] JWT_SECRET não definida — usando segredo aleatório gerado neste processo.');
  console.warn('[auth] Tokens emitidos agora deixarão de ser válidos após um restart do servidor.');
  console.warn('[auth] Defina a variável de ambiente JWT_SECRET para sessões persistentes.');
}
const TOKEN_TTL = process.env.JWT_TOKEN_TTL || '7d';

/**
 * BUGFIX (auditoria): express.json() lança SyntaxError quando o corpo da
 * requisição não é JSON válido. Sem este handler, o Express respondia com
 * a página de erro HTML padrão (stack trace incluído) em vez de um JSON
 * de erro, quebrando o contrato da API para o frontend.
 *
 * MELHORIA (pós-auditoria): ampliado para também cobrir erros de CORS
 * (origem rejeitada pela função validadora acima) — sem isso, uma origem
 * bloqueada recebia a página de erro HTML padrão do Express em vez de uma
 * resposta JSON consistente com o resto da API.
 */
app.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'JSON inválido no corpo da requisição.' });
  }
  if (err.message?.startsWith('Origem não permitida pelo CORS')) {
    return res.status(403).json({ error: 'Origem não permitida.' });
  }
  next(err);
});

/**
 * BUGFIX (auditoria/segurança): toda rota respondia com `err.message` cru
 * do driver SQLite diretamente ao cliente — isso vaza detalhes internos
 * (nomes de coluna, caminhos de arquivo, estrutura do schema) que podem
 * ajudar um atacante a mapear o backend. Agora o erro completo é logado
 * no servidor e o cliente recebe apenas uma mensagem genérica.
 */
function handleServerError(res, err, context) {
  console.error(`[${context}]`, err);
  res.status(500).json({ error: 'Erro interno no servidor. Tente novamente.' });
}

/**
 * BUGFIX (auditoria): nenhuma rota validava campos obrigatórios. Um POST
 * em /api/leads sem "id" era aceito e criava uma linha com id NULL na
 * PRIMARY KEY — esse registro nunca mais podia ser atualizado ou apagado
 * via PUT/DELETE /:id (não há como referenciá-lo), e múltiplos POSTs sem
 * id criavam múltiplas linhas "fantasma" com id NULL.
 */
function requireFields(body, fields) {
  const missing = fields.filter(f => body[f] === undefined || body[f] === null || body[f] === '');
  return missing.length ? missing : null;
}

const dbPath = path.resolve(__dirname, process.env.SQLITE_DATABASE_PATH || 'database.sqlite');
const db = new sqlite3.Database(dbPath);

// Helper to run queries with promises
const dbRun = (query, params = []) => {
  return new Promise((resolve, reject) => {
    db.run(query, params, function(err) {
      if (err) reject(err);
      else resolve(this);
    });
  });
};

const dbAll = (query, params = []) => {
  return new Promise((resolve, reject) => {
    db.all(query, params, (err, rows) => {
      if (err) reject(err);
      else resolve(rows);
    });
  });
};

const dbGet = (query, params = []) => {
  return new Promise((resolve, reject) => {
    db.get(query, params, (err, row) => {
      if (err) reject(err);
      else resolve(row);
    });
  });
};

/**
 * Garante que o schema exista (incluindo a tabela `users`, adicionada
 * depois da criação original do banco) e que os dados demo estejam
 * populados, mesmo que alguém suba o servidor sem rodar init_db.js antes.
 * Ambas as operações são idempotentes (CREATE TABLE IF NOT EXISTS / só
 * semeia se a tabela estiver vazia), seguro chamar toda vez que o
 * servidor inicia.
 */
async function ensureDatabaseReady() {
  await initSchema(db);
  await seedIfEmpty(db, { allowDemo: !IS_PRODUCTION });
}

// ── AUTENTICAÇÃO ─────────────────────────────────────────────────────────

function signToken(user) {
  return jwt.sign({ sub: user.id, email: user.email }, JWT_SECRET, { expiresIn: TOKEN_TTL });
}

function publicUser(row) {
  if (!row) return null;
  const { passwordHash, ...safe } = row;
  return safe;
}

const loginAttempts = new Map();
const LOGIN_WINDOW_MS = parsePositiveInt('LOGIN_RATE_LIMIT_WINDOW_MS', 15 * 60 * 1000);
const LOGIN_MAX_ATTEMPTS = parsePositiveInt('LOGIN_RATE_LIMIT_MAX_ATTEMPTS', 8);
function loginRateLimit(req, res, next) {
  const key = req.ip || req.socket.remoteAddress || 'unknown';
  const now = Date.now();
  const previous = loginAttempts.get(key);
  const entry = !previous || previous.resetAt <= now
    ? { count: 0, resetAt: now + LOGIN_WINDOW_MS }
    : previous;
  entry.count += 1;
  loginAttempts.set(key, entry);
  if (loginAttempts.size > 10000) {
    for (const [ip, value] of loginAttempts) if (value.resetAt <= now) loginAttempts.delete(ip);
  }
  if (entry.count > LOGIN_MAX_ATTEMPTS) {
    res.setHeader('Retry-After', Math.ceil((entry.resetAt - now) / 1000));
    return res.status(429).json({ error: 'Muitas tentativas. Aguarde alguns minutos e tente novamente.' });
  }
  next();
}

/**
 * Protege todas as rotas /api/* exceto /api/auth/login. Antes desta
 * mudança, qualquer requisição — de qualquer origem — podia ler, criar,
 * editar ou apagar todos os leads/tarefas/automações do sistema sem
 * nenhuma verificação de identidade.
 */
async function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) {
    return res.status(401).json({ error: 'Não autenticado. Faça login novamente.' });
  }
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    const user = await dbGet("SELECT * FROM users WHERE id = ?", [payload.sub]);
    if (!user) return res.status(401).json({ error: 'Sessão inválida. Faça login novamente.' });
    req.user = publicUser(user);
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Sessão expirada. Faça login novamente.' });
  }
}

app.post('/api/auth/login', loginRateLimit, async (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) {
    return res.status(400).json({ error: 'E-mail e senha são obrigatórios.' });
  }
  try {
    const user = await dbGet("SELECT * FROM users WHERE email = ?", [String(email).toLowerCase().trim()]);
    /* Mensagem de erro idêntica para "usuário não existe" e "senha errada"
       — evita que a API confirme quais e-mails têm conta cadastrada. */
    const invalidMsg = { error: 'E-mail ou senha incorretos.' };
    if (!user) return res.status(401).json(invalidMsg);

    const ok = await bcrypt.compare(password, user.passwordHash);
    if (!ok) return res.status(401).json(invalidMsg);

    const token = signToken(user);
    res.json({ token, user: publicUser(user) });
  } catch (err) {
    handleServerError(res, err, 'POST /api/auth/login');
  }
});

app.get('/api/auth/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

function requireAdmin(req, res, next) {
  if (!req.user || !['admin', 'administrator'].includes(String(req.user.role || '').toLowerCase())) {
    return res.status(403).json({ error: 'Permissão administrativa necessária.' });
  }
  next();
}

/**
 * MELHORIA (pós-auditoria): a Zona de Perigo em Configurações tinha um
 * botão "Resetar para Demo" que, mesmo depois de corrigido para apagar os
 * dados reais (ver auditoria anterior), não tinha como restaurar o
 * conjunto de demonstração original — só esvaziava. Este endpoint faz o
 * reset de verdade: apaga leads/tasks/automations/settings e recria os
 * dados de demo. A tabela de usuários nunca é tocada (resetar dados de
 * demo não deveria derrubar sessões nem apagar contas).
 */
app.post('/api/admin/reset', requireAuth, requireAdmin, async (req, res) => {
  try {
    await resetDemoData(db);
    res.json({ success: true });
  } catch (err) {
    handleServerError(res, err, 'POST /api/admin/reset');
  }
});

// Todas as rotas abaixo desta linha exigem autenticação.
/* O prospector usa JWT Supabase e RLS, separado do JWT/SQLite legado. */
app.use(createScraperApp({ serveStatic: false, notFound: false }));
app.use('/api', requireAuth);

// ── INTEGRAÇÕES ────────────────────────────────────────────────────────────

app.get('/api/integrations/cnpj/:cnpj', async (req, res) => {
  try {
    const company = await lookupCnpj(req.params.cnpj, { provider: req.query.provider || 'cnpja' });
    res.json(company);
  } catch (error) {
    if (error instanceof CnpjaError) {
      return res.status(error.status).json({ error: error.message, code: error.code, fallbackManual: true });
    }
    handleServerError(res, error, 'GET /api/integrations/cnpj/:cnpj');
  }
});

app.post('/api/integrations/email/follow-up', async (req, res) => {
  const { leadId, subject, message, html, ctaLabel, ctaUrl, idempotencyKey } = req.body || {};
  if (!leadId) return res.status(400).json({ error: 'leadId é obrigatório.' });
  try {
    const lead = await dbGet('SELECT id, fullName, email FROM leads WHERE id = ?', [leadId]);
    if (!lead) return res.status(404).json({ error: 'Lead não encontrado.' });
    if (!lead.email) return res.status(400).json({ error: 'O Lead não possui e-mail.' });
    const sent = await sendFollowUpEmail({
      to: lead.email, subject, message, html, leadName: lead.fullName,
      ctaLabel, ctaUrl, idempotencyKey: idempotencyKey || `lead-${lead.id}-${crypto.randomUUID()}`,
    });
    res.status(202).json({ success: true, messageId: sent.id });
  } catch (error) {
    if (error instanceof ResendError) {
      return res.status(error.status).json({ error: error.message, code: error.code, retryable: error.retryable });
    }
    handleServerError(res, error, 'POST /api/integrations/email/follow-up');
  }
});


// ── LEADS ──────────────────────────────────────────────────────────────────

app.get('/api/leads', async (req, res) => {
  try {
    const rows = await dbAll("SELECT * FROM leads");
    // Parse tags JSON string back to array
    const leads = rows.map(r => ({ ...r, tags: JSON.parse(r.tags || '[]') }));
    res.json(leads);
  } catch (err) {
    handleServerError(res, err, 'GET /api/leads');
  }
});

app.post('/api/leads', async (req, res) => {
  const l = { ...req.body };
  const missing = requireFields(l, ['id']);
  if (missing) {
    return res.status(400).json({ error: `Campos obrigatórios ausentes: ${missing.join(', ')}` });
  }
  const tags = JSON.stringify(l.tags || []);
  try {
    let enrichmentWarning = null;
    if (l.cnpj) {
      try {
        const company = await lookupCnpj(l.cnpj);
        l.cnpj = company.cnpj;
        l.company = company.tradeName || l.company;
        l.legalName = company.legalName || l.legalName;
        l.companyAddress = company.address || l.companyAddress;
        l.phone = company.phone || l.phone;
        l.companyStatus = company.status || l.companyStatus;
        l.companyActive = company.active;
      } catch (error) {
        if (error instanceof CnpjaError && error.code === 'invalid_cnpj') return res.status(400).json({ error: error.message, code: error.code });
        enrichmentWarning = error.message;
        l.cnpj = normalizeCnpj(l.cnpj);
      }
    }
    await dbRun(`INSERT INTO leads (id, firstName, lastName, fullName, role, email, phone, company, cnpj, legalName, companyAddress, companyStatus, companyActive, segment, dealValue, stage, source, closingDate, notes, heatScore, owner, createdAt, updatedAt, tags)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [l.id, l.firstName, l.lastName, l.fullName, l.role, l.email, l.phone, l.company, l.cnpj, l.legalName, l.companyAddress, l.companyStatus, l.companyActive == null ? null : Number(l.companyActive), l.segment, l.dealValue, l.stage, l.source, l.closingDate, l.notes, l.heatScore, l.owner, l.createdAt, l.updatedAt, tags]);
    res.status(201).json({ id: l.id, enrichmentWarning });
  } catch (err) {
    handleServerError(res, err, 'POST /api/leads');
  }
});

app.put('/api/leads/:id', async (req, res) => {
  const id = req.params.id;
  const l = { ...req.body };
  const tags = JSON.stringify(l.tags || []);
  try {
    let enrichmentWarning = null;
    if (l.cnpj) {
      try {
        const company = await lookupCnpj(l.cnpj);
        Object.assign(l, {
          cnpj: company.cnpj, company: company.tradeName || l.company,
          legalName: company.legalName || l.legalName,
          companyAddress: company.address || l.companyAddress,
          phone: company.phone || l.phone, companyStatus: company.status || l.companyStatus,
          companyActive: company.active,
        });
      } catch (error) {
        if (error instanceof CnpjaError && error.code === 'invalid_cnpj') return res.status(400).json({ error: error.message, code: error.code });
        enrichmentWarning = error.message;
        l.cnpj = normalizeCnpj(l.cnpj);
      }
    }
    await dbRun(`UPDATE leads SET firstName=?, lastName=?, fullName=?, role=?, email=?, phone=?, company=?, cnpj=?, legalName=?, companyAddress=?, companyStatus=?, companyActive=?, segment=?, dealValue=?, stage=?, source=?, closingDate=?, notes=?, heatScore=?, owner=?, updatedAt=?, tags=? WHERE id=?`,
    [l.firstName, l.lastName, l.fullName, l.role, l.email, l.phone, l.company, l.cnpj, l.legalName, l.companyAddress, l.companyStatus, l.companyActive == null ? null : Number(l.companyActive), l.segment, l.dealValue, l.stage, l.source, l.closingDate, l.notes, l.heatScore, l.owner, l.updatedAt, tags, id]);
    res.json({ success: true, enrichmentWarning });
  } catch (err) {
    handleServerError(res, err, 'PUT /api/leads/:id');
  }
});

app.delete('/api/leads/:id', async (req, res) => {
  try {
    await dbRun("DELETE FROM leads WHERE id=?", [req.params.id]);
    res.json({ success: true });
  } catch (err) {
    handleServerError(res, err, 'DELETE /api/leads/:id');
  }
});

// ── TASKS ──────────────────────────────────────────────────────────────────

app.get('/api/tasks', async (req, res) => {
  try {
    const tasks = await dbAll("SELECT * FROM tasks");
    res.json(tasks);
  } catch (err) {
    handleServerError(res, err, 'GET /api/tasks');
  }
});

app.post('/api/tasks', async (req, res) => {
  const t = req.body;
  const missing = requireFields(t, ['id']);
  if (missing) {
    return res.status(400).json({ error: `Campos obrigatórios ausentes: ${missing.join(', ')}` });
  }
  try {
    await dbRun(`INSERT INTO tasks (id, title, company, type, date, time, owner, status, leadId, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [t.id, t.title, t.company, t.type, t.date, t.time, t.owner, t.status, t.leadId, t.notes]);
    res.status(201).json({ id: t.id });
  } catch (err) {
    handleServerError(res, err, 'POST /api/tasks');
  }
});

app.put('/api/tasks/:id', async (req, res) => {
  const t = req.body;
  try {
    await dbRun(`UPDATE tasks SET title=?, company=?, type=?, date=?, time=?, owner=?, status=?, notes=? WHERE id=?`,
    [t.title, t.company, t.type, t.date, t.time, t.owner, t.status, t.notes, req.params.id]);
    res.json({ success: true });
  } catch (err) {
    handleServerError(res, err, 'PUT /api/tasks/:id');
  }
});

app.delete('/api/tasks/:id', async (req, res) => {
  try {
    await dbRun("DELETE FROM tasks WHERE id=?", [req.params.id]);
    res.json({ success: true });
  } catch (err) {
    handleServerError(res, err, 'DELETE /api/tasks/:id');
  }
});

// ── SETTINGS ───────────────────────────────────────────────────────────────

app.get('/api/settings', async (req, res) => {
  try {
    const rows = await dbAll("SELECT * FROM settings");
    const settings = {};
    rows.forEach(r => {
      // Try to parse as JSON if it looks like an object/array, otherwise keep as string/number
      try {
        settings[r.key] = JSON.parse(r.value);
      } catch {
        settings[r.key] = r.value;
      }
    });
    res.json(settings);
  } catch (err) {
    handleServerError(res, err, 'GET /api/settings');
  }
});

app.put('/api/settings/:key', async (req, res) => {
  const key = req.params.key;
  /* BUGFIX (auditoria): req.body.value podia ser undefined/null (ex: corpo
     "{}" ou "{value: null}"), e ".toString()" nesse caso lançava TypeError
     não tratado — a rota inteira quebrava com 500 e stack trace vazado. */
  if (req.body.value === undefined || req.body.value === null) {
    return res.status(400).json({ error: 'Campo "value" é obrigatório.' });
  }
  const value = typeof req.body.value === 'object' ? JSON.stringify(req.body.value) : req.body.value.toString();
  try {
    await dbRun(`INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`, [key, value]);
    res.json({ success: true });
  } catch (err) {
    handleServerError(res, err, 'PUT /api/settings/:key');
  }
});

// ── AUTOMATIONS ────────────────────────────────────────────────────────────

app.get('/api/automations', async (req, res) => {
  try {
    const rows = await dbAll("SELECT * FROM automations");
    const automations = rows.map(r => ({
      ...r,
      active: !!r.active,
      steps: JSON.parse(r.steps || '[]')
    }));
    res.json(automations);
  } catch (err) {
    handleServerError(res, err, 'GET /api/automations');
  }
});

app.post('/api/automations', async (req, res) => {
  const a = req.body;
  const missing = requireFields(a, ['id']);
  if (missing) {
    return res.status(400).json({ error: `Campos obrigatórios ausentes: ${missing.join(', ')}` });
  }
  try {
    await dbRun(`INSERT INTO automations (id, title, active, steps) VALUES (?, ?, ?, ?)`,
    [a.id, a.title, a.active ? 1 : 0, JSON.stringify(a.steps || [])]);
    res.status(201).json({ id: a.id });
  } catch (err) {
    handleServerError(res, err, 'POST /api/automations');
  }
});

app.put('/api/automations/:id', async (req, res) => {
  const a = req.body;
  try {
    await dbRun(`UPDATE automations SET title=?, active=?, steps=? WHERE id=?`,
    [a.title, a.active ? 1 : 0, JSON.stringify(a.steps || []), req.params.id]);
    res.json({ success: true });
  } catch (err) {
    handleServerError(res, err, 'PUT /api/automations/:id');
  }
});

app.delete('/api/automations/:id', async (req, res) => {
  try {
    await dbRun("DELETE FROM automations WHERE id=?", [req.params.id]);
    res.json({ success: true });
  } catch (err) {
    handleServerError(res, err, 'DELETE /api/automations/:id');
  }
});

/**
 * BUGFIX (auditoria): não havia handler para rotas /api/* inexistentes —
 * o Express caía no handler padrão (HTML 404 genérico), inconsistente
 * com o resto da API que sempre responde JSON.
 */
app.use('/api', (req, res) => {
  res.status(404).json({ error: 'Rota não encontrada.' });
});

/**
 * MELHORIA (pós-auditoria): handler de erro final — defesa em profundidade
 * para qualquer exceção que escape dos try/catch de cada rota (ex: erro
 * síncrono em algum middleware futuro). Sem isso, o Express cairia no
 * handler padrão (HTML com stack trace) para esses casos residuais.
 */
app.use((err, req, res, next) => {
  console.error('[unhandled]', err);
  res.status(500).json({ error: 'Erro interno no servidor.' });
});

/**
 * O schema/seed são garantidos ANTES do servidor começar a aceitar
 * conexões — do contrário, uma requisição chegando nos primeiros
 * milissegundos (ex: healthcheck de orquestrador) poderia bater em tabelas
 * que ainda não existem.
 */
ensureDatabaseReady()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`IBEX CRM Backend running at http://localhost:${PORT}`);
    });
  })
  .catch(err => {
    console.error('[startup] Falha ao preparar o banco de dados:', err);
    process.exit(1);
  });
}
