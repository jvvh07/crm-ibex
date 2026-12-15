module.exports = {
  apps: [{
    name: 'ibex-prospector',
    cwd: __dirname,
    script: 'server.js',
    interpreter_args: '--env-file=../.env',
    env: { SCRAPER_ONLY: 'true' }
  }, {
    name: 'ibex-whatsapp-worker',
    cwd: __dirname,
    script: 'whatsapp-worker.js',
    interpreter_args: '--env-file=../.env',
    autorestart: true,
    max_restarts: 10
  }]
};
