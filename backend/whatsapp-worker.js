'use strict';
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { createClient } = require('@supabase/supabase-js');
const { createProviderAdapter } = require('./services/whatsapp/provider');
const { createSessionManager } = require('./services/whatsapp/session-manager');
const { createInboundHandler } = require('./services/whatsapp/inbound');
const { createOutboxWorker } = require('./services/whatsapp/outbox');
const { createWhatsappWorkerRepository } = require('./services/whatsapp/repository');
const { startWhatsappWorker } = require('./services/whatsapp/worker');
const { createControlServer } = require('./services/whatsapp/control');

async function startRuntime({
  env = process.env,
  createClient: makeClient = createClient,
  createRepository = createWhatsappWorkerRepository,
  createProvider = createProviderAdapter,
  createInbound = createInboundHandler,
  createSessions = createSessionManager,
  createOutbox = createOutboxWorker,
  startWorker = startWhatsappWorker,
  createControl = createControlServer
} = {}) {
  const url = env.SUPABASE_URL; const key = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required');
  const workerId = env.WHATSAPP_WORKER_ID || randomUUID();
  let worker = null;
  let control = null;
  try {
    const serviceClient = makeClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    const repository = createRepository({ serviceClient });
    const provider = createProvider();
    const inbound = createInbound({ repository });
    const sessions = createSessions({ provider, repository, workerId, onMessage: inbound, sessionRoot: env.WHATSAPP_SESSION_ROOT || path.join(__dirname, '.whatsapp-sessions') });
    const outbox = createOutbox({ repository, provider, workerId });
    worker = startWorker({ repository, sessions, outbox, workerId, pollMs: Number(env.WHATSAPP_POLL_MS || 1000) });
    control = env.WHATSAPP_CONTROL_TOKEN ? await createControl({ sessions, token: env.WHATSAPP_CONTROL_TOKEN, host: env.WHATSAPP_CONTROL_HOST || '127.0.0.1', port: Number(env.WHATSAPP_CONTROL_PORT || 3011) }) : null;
    await worker.ready;
  } catch (error) {
    await control?.close().catch(() => {});
    await worker?.close().catch(() => {});
    throw error;
  }
  return {
    close: async () => { await control?.close(); await worker.close(); }
  };
}

async function main() {
  const runtime = await startRuntime();
  console.info('[whatsapp-worker] ready');
  let closing = false;
  const close = async () => { if (closing) return; closing = true; await runtime.close(); };
  process.once('SIGINT', () => void close().finally(() => process.exit(0)));
  process.once('SIGTERM', () => void close().finally(() => process.exit(0)));
}

if (require.main === module) main().catch(error => { console.error('[whatsapp-worker] startup failed', { code: error.code || 'STARTUP_ERROR', message: error.message }); process.exitCode = 1; });
module.exports = { main, startRuntime };
