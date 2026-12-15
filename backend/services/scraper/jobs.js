'use strict';
const crypto = require('node:crypto');

function createJobManager({ worker, deadlineMs = 300000, ttlMs = 3600000, maxJobs = 100, maxWaiting = 5, now = Date.now } = {}) {
  const jobs = new Map();
  const queue = [];
  let running = false;
  let closed = false;
  let activeController = null;
  let activeJob = null;

  function collect() {
    for (const [id, job] of jobs) {
      if (job.finishedAt && now() - job.finishedAt >= ttlMs) jobs.delete(id);
    }
  }

  function find(id, userId, teamId) {
    collect();
    const job = jobs.get(id);
    return job && job.userId === userId && job.teamId === teamId ? job : null;
  }

  function view(job) {
    return { jobId: job.id, status: job.status, data: job.data.slice(), progress: job.progress, message: job.message, logs: job.logs.slice(), ...(job.error ? { error: job.error } : {}) };
  }

  function log(job, message) {
    if (typeof message !== 'string' || !message.trim()) return;
    job.message = message.slice(0, 300);
    job.logs.push(job.message);
    if (job.logs.length > 20) job.logs.shift();
  }

  async function run(job) {
    const controller = new AbortController();
    activeController = controller;
    activeJob = job;
    let closed = false;
    let timer;
    let onAbort;
    const aborted = new Promise((_, reject) => {
      onAbort = () => {
        closed = true;
        reject(new Error('Busca cancelada pelo encerramento do serviço.'));
      };
      controller.signal.addEventListener('abort', onAbort, { once: true });
    });
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => {
        closed = true;
        reject(new Error('Tempo limite da busca excedido.'));
        controller.abort();
      }, deadlineMs);
      timer.unref?.();
    });
    try {
      const result = await Promise.race([Promise.resolve().then(() => worker.runMapsJob({
        query: job.query, limit: job.limit, teamId: job.teamId, signal: controller.signal,
        onProgress(progress, message) {
          if (closed) return;
          if (Number.isFinite(progress)) job.progress = Math.max(job.progress, Math.max(0, Math.min(99, Math.round(progress))));
          log(job, message);
        },
        onLead(lead) {
          if (closed || !lead || typeof lead.id !== 'string' || !lead.id) return;
          const index = job.data.findIndex(item => item.id === lead.id);
          if (index < 0) job.data.push(lead);
          else job.data[index] = lead;
        }
      })), timeout, aborted]);
      if (!closed) {
        if (Array.isArray(result)) for (const lead of result) {
          if (!lead || typeof lead.id !== 'string' || !lead.id) continue;
          const index = job.data.findIndex(item => item.id === lead.id);
          if (index < 0) job.data.push(lead);
          else job.data[index] = lead;
        }
        job.status = 'completed';
        job.progress = 100;
        log(job, 'Busca concluída.');
      }
    } catch (error) {
      if (job.cancelled) {
        job.status = 'cancelled';
        job.error = 'Busca cancelada pelo usuário.';
      } else {
        job.status = 'failed';
        const publicErrors = ['Tempo limite da busca excedido.', 'Google Maps solicitou verificação ou negou acesso.'];
        job.error = publicErrors.includes(error?.message) ? error.message : 'Não foi possível concluir a busca.';
      }
      log(job, job.error);
    } finally {
      closed = true;
      clearTimeout(timer);
      controller.signal.removeEventListener('abort', onAbort);
      job.finishedAt = now();
      if (activeController === controller) activeController = null;
      if (activeJob === job) activeJob = null;
    }
  }

  async function drain() {
    if (running) return;
    running = true;
    try {
      while (!closed && queue.length) {
        const job = queue.shift();
        if (!jobs.has(job.id)) continue;
        await run(job);
      }
    } finally { running = false; }
  }

  function create({ query, limit, userId, teamId }) {
    if (closed) throw Object.assign(new Error('Serviço em encerramento.'), { status: 503 });
    collect();
    if ([...jobs.values()].some(job => job.userId === userId && job.teamId === teamId && job.status === 'processing')) {
      throw Object.assign(new Error('Já existe uma busca em andamento.'), { status: 429 });
    }
    if (queue.length >= maxWaiting || jobs.size >= maxJobs) {
      throw Object.assign(new Error('Fila cheia. Tente novamente em instantes.'), { status: 429 });
    }
    const job = { id: crypto.randomUUID(), query, limit, userId, teamId, status: 'processing', progress: 0, message: 'Busca adicionada à fila.', logs: ['Busca adicionada à fila.'], data: [], finishedAt: null };
    jobs.set(job.id, job);
    queue.push(job);
    void drain();
    return job;
  }

  function cancel(job) {
    if (!job || job.status !== 'processing') return false;
    job.cancelled = true;
    job.status = 'cancelled';
    job.error = 'Busca cancelada pelo usuário.';
    log(job, job.error);
    const queuedAt = queue.indexOf(job);
    if (queuedAt >= 0) {
      queue.splice(queuedAt, 1);
      job.finishedAt = now();
      return true;
    }
    if (activeJob === job) activeController?.abort();
    return true;
  }

  function close() {
    closed = true;
    activeController?.abort();
    for (const job of queue.splice(0)) {
      job.status = 'failed';
      job.error = 'Busca cancelada pelo encerramento do serviço.';
      job.finishedAt = now();
    }
  }

  return { create, find, view, cancel, close };
}

module.exports = { createJobManager };
