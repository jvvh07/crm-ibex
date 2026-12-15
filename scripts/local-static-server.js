'use strict';

const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const CONTENT_TYPES = Object.freeze({
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
});

function resolveFile(root, requestUrl) {
  const pathname = decodeURIComponent(new URL(requestUrl, 'http://localhost').pathname);
  const requested = pathname === '/' ? '/index.html' : pathname;
  const file = path.resolve(root, `.${requested}`);
  const isInsideRoot = file === root || file.startsWith(`${root}${path.sep}`);
  return isInsideRoot ? file : null;
}

function createStaticServer({ root = path.resolve(__dirname, '..') } = {}) {
  return http.createServer((request, response) => {
    if (!['GET', 'HEAD'].includes(request.method)) {
      response.writeHead(405, { Allow: 'GET, HEAD' });
      response.end();
      return;
    }

    let file;
    try {
      file = resolveFile(root, request.url || '/');
    } catch {
      response.writeHead(400);
      response.end('Bad request');
      return;
    }
    if (!file) {
      response.writeHead(403);
      response.end('Forbidden');
      return;
    }

    fs.stat(file, (statError, stat) => {
      if (statError || !stat.isFile()) {
        response.writeHead(404);
        response.end('Not found');
        return;
      }
      response.writeHead(200, {
        'Content-Length': stat.size,
        'Content-Type': CONTENT_TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream',
        'Cache-Control': 'no-store',
      });
      if (request.method === 'HEAD') return response.end();
      fs.createReadStream(file).on('error', () => response.destroy()).pipe(response);
    });
  });
}

if (require.main === module) {
  const port = Number.parseInt(process.env.PORT || '3002', 10) || 3002;
  const server = createStaticServer();
  server.listen(port, () => console.log(`IBEX CRM frontend running at http://localhost:${port}`));
}

module.exports = { createStaticServer };
