const bcrypt = require('bcryptjs');

/**
 * Schema + seed centralizados. Extraído de init_db.js para que o endpoint
 * de reset (POST /api/admin/reset) e o script de inicialização de linha de
 * comando usem exatamente a mesma definição de dados de demonstração —
 * evita duplicar SQL em dois lugares que podiam divergir com o tempo.
 */

function ensureColumns(db, table, columns, callback) {
  db.all(`PRAGMA table_info(${table})`, (readError, rows = []) => {
    if (readError) return callback(readError);
    const existing = new Set(rows.map(row => row.name));
    const missing = Object.entries(columns).filter(([name]) => !existing.has(name));
    if (!missing.length) return callback();
    let pending = missing.length;
    let finished = false;
    missing.forEach(([name, definition]) => {
      db.run(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`, error => {
        if (finished) return;
        if (error) { finished = true; callback(error); return; }
        pending -= 1;
        if (!pending) callback();
      });
    });
  });
}

function initSchema(db) {
  return new Promise((resolve, reject) => {
    db.serialize(() => {
      db.run(`CREATE TABLE IF NOT EXISTS leads (
        id TEXT PRIMARY KEY,
        firstName TEXT,
        lastName TEXT,
        fullName TEXT,
        role TEXT,
        email TEXT,
        phone TEXT,
        company TEXT,
        cnpj TEXT,
        legalName TEXT,
        companyAddress TEXT,
        companyStatus TEXT,
        companyActive INTEGER,
        segment TEXT,
        dealValue INTEGER,
        stage TEXT,
        source TEXT,
        closingDate TEXT,
        notes TEXT,
        heatScore INTEGER,
        owner TEXT,
        createdAt TEXT,
        updatedAt TEXT,
        tags TEXT
      )`);

      db.run(`CREATE TABLE IF NOT EXISTS tasks (
        id TEXT PRIMARY KEY,
        title TEXT,
        company TEXT,
        type TEXT,
        date TEXT,
        time TEXT,
        owner TEXT,
        status TEXT,
        leadId TEXT,
        notes TEXT
      )`);

      db.run(`CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT
      )`);

      db.run(`CREATE TABLE IF NOT EXISTS automations (
        id TEXT PRIMARY KEY,
        title TEXT,
        active INTEGER,
        steps TEXT
      )`);

      /* Tabela de usuários — adicionada na auditoria para suportar
         autenticação real (antes o "usuário atual" era um mock fixo no
         frontend, sem nenhuma verificação de identidade). */
      db.run(`CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        name TEXT,
        email TEXT UNIQUE,
        passwordHash TEXT,
        role TEXT,
        initials TEXT,
        color TEXT,
        quota INTEGER
      )`, error => {
        if (error) return reject(error);
        ensureColumns(db, 'leads', {
          cnpj: 'TEXT', legalName: 'TEXT', companyAddress: 'TEXT',
          companyStatus: 'TEXT', companyActive: 'INTEGER',
        }, ensureError => ensureError ? reject(ensureError) : resolve());
      });
    });
  });
}

const DEMO_LEADS = [
  ['l-1', 'Marcos', 'Silva', 'Marcos Silva', 'CEO', 'marcos@techcorp.com', '11999999999', 'TechCorp', 'SaaS', 15000, 'new', 'LinkedIn', null, 85, 'u1', ['t1', 't3']],
  ['l-2', 'Ana', 'Costa', 'Ana Costa', 'Diretora de Vendas', 'ana@fintech.io', '11988888888', 'Fintech.io', 'Fintech', 45000, 'qualified', 'Indicação', null, 95, 'u2', ['t2', 't3']],
  ['l-3', 'João', 'Souza', 'João Souza', 'Gerente de TI', 'joao@logistics.com', '11977777777', 'Logistics BR', 'Logística', 8000, 'proposal', 'Site Orgânico', null, 60, 'u1', ['t4']],
];

const DEMO_SETTINGS = [
  ['theme', 'dark'],
  ['sidebarCollapsed', 'false'],
];

/* Senha de demonstração para os 2 usuários seed — documentada no README.
   Em produção, cada usuário definiria sua própria senha via um fluxo de
   cadastro/convite (fora do escopo deste protótipo). */
const DEMO_PASSWORD = 'demo123';

const DEMO_USERS = [
  ['u1', 'Alex Exemplo', 'demo@example.invalid', 'Executivo de Contas Sr.', 'AE', '#6366f1', 500000],
  ['u2', 'Juliana Andrade', 'juliana@example.invalid', 'Account Executive', 'JA', '#10b981', 480000],
];

function insertLeads(db) {
  return new Promise((resolve, reject) => {
    const stmt = db.prepare(`INSERT INTO leads (id, firstName, lastName, fullName, role, email, phone, company, segment, dealValue, stage, source, closingDate, heatScore, owner, createdAt, updatedAt, tags) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    const now = new Date().toISOString();
    DEMO_LEADS.forEach(([id, firstName, lastName, fullName, role, email, phone, company, segment, dealValue, stage, source, closingDate, heatScore, owner, tags]) => {
      stmt.run(id, firstName, lastName, fullName, role, email, phone, company, segment, dealValue, stage, source, closingDate, heatScore, owner, now, now, JSON.stringify(tags));
    });
    stmt.finalize(err => err ? reject(err) : resolve());
  });
}

function insertSettings(db) {
  return new Promise((resolve, reject) => {
    const stmt = db.prepare(`INSERT INTO settings (key, value) VALUES (?, ?)`);
    DEMO_SETTINGS.forEach(([key, value]) => stmt.run(key, value));
    stmt.finalize(err => err ? reject(err) : resolve());
  });
}

async function insertUsers(db) {
  const stmt = db.prepare(`INSERT INTO users (id, name, email, passwordHash, role, initials, color, quota) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
  for (const [id, name, email, role, initials, color, quota] of DEMO_USERS) {
    const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);
    stmt.run(id, name, email, passwordHash, role, initials, color, quota);
  }
  await new Promise((resolve, reject) => stmt.finalize(err => err ? reject(err) : resolve()));
}

/* Seed inicial — só popula se as tabelas estiverem vazias (idempotente). */
async function seedIfEmpty(db, { allowDemo = true } = {}) {
  if (!allowDemo) {
    console.info('[seed] Dados e usuários demo desativados em produção.');
    return;
  }
  const leadCount = await new Promise((resolve, reject) =>
    db.get("SELECT COUNT(*) as count FROM leads", (err, row) => err ? reject(err) : resolve(row.count)));
  if (leadCount === 0) {
    console.log("Seeding initial leads...");
    await insertLeads(db);
    console.log("Seeding initial settings...");
    await insertSettings(db);
    console.log("Database seeded successfully!");
  } else {
    console.log("Database already has data. Skipping seed.");
  }

  const userCount = await new Promise((resolve, reject) =>
    db.get("SELECT COUNT(*) as count FROM users", (err, row) => err ? reject(err) : resolve(row.count)));
  if (userCount === 0) {
    console.log("Seeding demo users...");
    await insertUsers(db);
    console.log(`Usuários demo criados (senha: "${DEMO_PASSWORD}"): ${DEMO_USERS.map(u => u[2]).join(', ')}`);
  }
}

/**
 * Reset "para dados de demonstração" — usado pelo endpoint
 * POST /api/admin/reset (ver server.js). Apaga leads/tasks/automations e
 * restaura o conjunto de demonstração original; settings voltam ao padrão.
 * A tabela de usuários NUNCA é tocada aqui — resetar os dados de demo não
 * deveria derrubar a sessão de quem está logado nem apagar contas.
 */
async function resetDemoData(db) {
  await new Promise((resolve, reject) => db.run("DELETE FROM leads", err => err ? reject(err) : resolve()));
  await new Promise((resolve, reject) => db.run("DELETE FROM tasks", err => err ? reject(err) : resolve()));
  await new Promise((resolve, reject) => db.run("DELETE FROM automations", err => err ? reject(err) : resolve()));
  await new Promise((resolve, reject) => db.run("DELETE FROM settings", err => err ? reject(err) : resolve()));
  await insertLeads(db);
  await insertSettings(db);
}

module.exports = { initSchema, seedIfEmpty, resetDemoData, DEMO_PASSWORD };
