'use strict';

function errorCode(error) { return String(error?.code || 'COMMAND_ERROR').slice(0, 80); }
function createLoopTimer(fn, delay) { const timer = setTimeout(fn, delay); timer.unref?.(); return timer; }

function startWhatsappWorker({ repository, sessions, outbox, workerId, pollMs = 1000, autoLoop = true, logger = console }) {
  if (!repository || !sessions || !outbox || !workerId) throw new TypeError('repository, sessions, outbox and workerId are required');
  let stopped = false; let timer = null; let running = null; let closed = null;
  const ready = Promise.resolve().then(() => sessions.startConfigured()).then(() => { if (autoLoop && !stopped) schedule(); });
  async function processCommands() {
    const commands = await repository.leaseCommands(workerId, 20);
    for (const command of commands || []) {
      if (stopped) break;
      try {
        if (command.action === 'connect') await sessions.connect(command.connection_id);
        else if (command.action === 'disconnect') await sessions.disconnect(command.connection_id, { logout: !!command.payload?.logout });
        else if (command.action === 'delete') { await sessions.disconnect(command.connection_id, { logout: true }); await repository.deleteConnection(command.connection_id); continue; }
        else throw Object.assign(new Error('Unsupported WhatsApp command'), { code: 'UNSUPPORTED_COMMAND' });
        await repository.completeCommand(command.id, workerId);
      } catch (error) {
        await repository.failCommand(command.id, workerId, errorCode(error));
        logger.warn?.('[whatsapp-worker] command failed', { commandId: command.id, code: errorCode(error) });
      }
    }
  }
  async function execute() { await processCommands(); return outbox.runOnce(); }
  async function runOnce() {
    if (stopped) return 0;
    if (!running) running = execute().finally(() => { running = null; });
    return running;
  }
  function schedule() {
    timer = createLoopTimer(async () => {
      timer = null;
      try { await runOnce(); } catch (error) { logger.error?.('[whatsapp-worker] cycle failed', { code: errorCode(error) }); }
      if (!stopped) schedule();
    }, pollMs);
  }
  async function close() {
    if (closed) return closed;
    stopped = true; if (timer) clearTimeout(timer);
    closed = (async () => { await ready.catch(() => {}); await running?.catch(() => {}); await outbox.close(); await sessions.closeAll(); })();
    return closed;
  }
  return { ready, runOnce, close };
}

module.exports = { startWhatsappWorker };
