'use strict';

/** Sand Blast — motor isolado da página 404. Sem dependências externas. */
(function () {
  const WIDTH = 520, HEIGHT = 650;
  const BOARD = { x: 68, y: 32, size: 384 };
  // A grelha visual é 8x8; cada célula contém 8x8 partículas físicas.
  const GRID = 64, PIXEL = BOARD.size / GRID, LOGICAL = 8, CELL = BOARD.size / LOGICAL;
  const HIGH_SCORE_KEY = 'ibex_crm_sandblast_highscore';
  const COLORS = ['#000000', '#6366f1', '#22c55e', '#eab308', '#ef4444', '#38bdf8', '#d946ef'];
  const SHAPES = [
    { name: 'Bloco', cells: [[0, 0], [1, 0], [0, 1], [1, 1]] },
    { name: 'Barra', cells: [[0, 0], [1, 0], [2, 0]] },
    { name: 'Barra alta', cells: [[0, 0], [0, 1], [0, 2]] },
    { name: 'L', cells: [[0, 0], [0, 1], [0, 2], [1, 2]] },
    { name: 'T', cells: [[0, 0], [1, 0], [2, 0], [1, 1]] },
    { name: 'Canto', cells: [[0, 0], [1, 0], [0, 1]] },
    { name: 'Ponto', cells: [[0, 0]] },
    { name: 'Z', cells: [[0, 0], [1, 0], [1, 1], [2, 1]] }
  ];
  const POWERS = { bomb: { icon: '💣', label: 'BOMBA' }, acid: { icon: '🧪', label: 'ÁCIDO' }, fire: { icon: '🔥', label: 'FOGO' } };

  class SandBlastGame {
    constructor(canvas, onScore) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d', { alpha: false });
      this.onScore = onScore;
      this.cells = new Uint8Array(GRID * GRID);
      this.powerCells = new Uint8Array(GRID * GRID);
      this.sparks = [];
      this.tray = [];
      this.drag = null;
      this.selectedPiece = -1;
      this.score = 0;
      this.highScore = this.readHighScore();
      this.gameOver = false;
      this.frame = 0;
      this.lastTime = 0;
      this.accumulator = 0;
      this.raf = 0;
      this.running = false;
      this.bindings = [];
      this.configureCanvas();
      this.bindInput();
      this.reset();
      this.start();
    }

    configureCanvas() {
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      this.canvas.width = WIDTH * ratio;
      this.canvas.height = HEIGHT * ratio;
      this.canvas.style.aspectRatio = `${WIDTH}/${HEIGHT}`;
      this.ratio = ratio;
    }

    listen(target, name, handler, options) {
      target.addEventListener(name, handler, options);
      this.bindings.push(() => target.removeEventListener(name, handler, options));
    }

    bindInput() {
      this.listen(this.canvas, 'pointerdown', event => this.pointerDown(event));
      this.listen(this.canvas, 'pointermove', event => this.pointerMove(event));
      this.listen(this.canvas, 'pointerup', event => this.pointerUp(event));
      this.listen(this.canvas, 'pointercancel', () => { this.drag = null; });
    }

    point(event) {
      const rect = this.canvas.getBoundingClientRect();
      return { x: (event.clientX - rect.left) * WIDTH / rect.width, y: (event.clientY - rect.top) * HEIGHT / rect.height };
    }

    pointerDown(event) {
      if (this.gameOver) return;
      const point = this.point(event);
      const index = this.tray.findIndex(piece => !piece.used && this.inside(point, piece.bounds));
      const chosen = index >= 0 ? index : this.selectedPiece;
      if (chosen < 0) return;
      event.preventDefault();
      this.canvas.setPointerCapture?.(event.pointerId);
      this.drag = { index: chosen, startedInTray: index >= 0, x: point.x, y: point.y, col: -1, row: -1, valid: false };
      this.updateDrag(point);
    }

    pointerMove(event) {
      if (!this.drag) return;
      event.preventDefault();
      this.updateDrag(this.point(event));
    }

    updateDrag(point) {
      const piece = this.tray[this.drag.index];
      const size = this.shapeSize(piece);
      const col = Math.round((point.x - BOARD.x) / CELL - size.w / 2);
      const row = Math.round((point.y - BOARD.y) / CELL - size.h / 2);
      Object.assign(this.drag, point, { col, row, valid: this.canPlace(piece, col, row) });
    }

    pointerUp(event) {
      if (!this.drag) return;
      this.updateDrag(this.point(event));
      const drag = this.drag;
      this.drag = null;
      if (drag.valid) {
        this.selectedPiece = -1;
        this.place(this.tray[drag.index], drag.col, drag.row);
      } else if (drag.startedInTray) {
        this.selectedPiece = this.selectedPiece === drag.index ? -1 : drag.index;
      }
    }

    inside(point, rect) {
      return rect && point.x >= rect.x && point.x <= rect.x + rect.w && point.y >= rect.y && point.y <= rect.y + rect.h;
    }

    shapeSize(piece) {
      return { w: Math.max(...piece.cells.map(c => c[0])) + 1, h: Math.max(...piece.cells.map(c => c[1])) + 1 };
    }

    canPlace(piece, col, row) {
      if (!piece || piece.used) return false;
      return piece.cells.every(([cx, cy]) => {
        const logicalX = col + cx, logicalY = row + cy;
        if (logicalX < 0 || logicalY < 0 || logicalX >= LOGICAL || logicalY >= LOGICAL) return false;
        let occupied = 0;
        const startX = logicalX * 8, startY = logicalY * 8;
        for (let y = startY + 1; y < startY + 7; y += 1) for (let x = startX + 1; x < startX + 7; x += 1) occupied += this.cells[y * GRID + x] ? 1 : 0;
        return occupied < 9;
      });
    }

    place(piece, col, row) {
      let specialIndex = -1;
      piece.cells.forEach(([cx, cy], blockIndex) => {
        const startX = (col + cx) * 8 + 1, startY = (row + cy) * 8 + 1;
        for (let y = startY; y < startY + 6; y += 1) for (let x = startX; x < startX + 6; x += 1) {
          const index = y * GRID + x;
          if (!this.cells[index]) {
            this.cells[index] = piece.color;
            if (piece.special && blockIndex === 0 && x === startX + 3 && y === startY + 3) specialIndex = index;
          }
        }
      });
      if (specialIndex >= 0) this.powerCells[specialIndex] = piece.special === 'bomb' ? 1 : piece.special === 'acid' ? 2 : 3;
      piece.used = true;
      this.selectedPiece = -1;
      this.addScore(piece.cells.length * 5);
      if (this.tray.every(item => item.used)) this.generateTray();
      window.setTimeout(() => this.checkGameOver(), 450);
    }

    generateTray() {
      const specials = ['bomb', 'acid', 'fire'];
      this.tray = Array.from({ length: 3 }, (_, index) => {
        const special = Math.random() < .16 ? specials[Math.floor(Math.random() * specials.length)] : null;
        const source = special ? SHAPES[6] : SHAPES[Math.floor(Math.random() * SHAPES.length)];
        return { ...source, cells: source.cells.map(cell => [...cell]), color: 1 + Math.floor(Math.random() * (COLORS.length - 1)), special, used: false, bounds: null, slot: index };
      });
    }

    reset() {
      this.cells.fill(0);
      this.powerCells.fill(0);
      this.sparks.length = 0;
      this.score = 0;
      this.gameOver = false;
      this.selectedPiece = -1;
      this.generateTray();
      this.emitScore();
    }

    start() {
      if (this.running) return;
      this.running = true;
      this.lastTime = performance.now();
      const loop = time => {
        if (!this.running) return;
        const elapsed = Math.min(50, time - this.lastTime);
        this.lastTime = time;
        this.accumulator += elapsed;
        while (this.accumulator >= 16.67) {
          this.update();
          this.accumulator -= 16.67;
        }
        this.draw();
        this.raf = requestAnimationFrame(loop);
      };
      this.raf = requestAnimationFrame(loop);
    }

    pause() {
      this.running = false;
      cancelAnimationFrame(this.raf);
    }

    destroy() {
      this.pause();
      this.bindings.splice(0).forEach(remove => remove());
    }

    update() {
      this.frame += 1;
      if (!this.gameOver) {
        this.simulateSand();
        this.simulateSand();
        if (this.frame % 5 === 0) this.clearWallConnections();
        if (this.frame % 90 === 0) this.checkGameOver();
      }
      this.sparks = this.sparks.filter(spark => {
        spark.x += spark.vx; spark.y += spark.vy; spark.vy += .04; spark.life -= 1;
        return spark.life > 0;
      });
    }

    simulateSand() {
      // Atualização de baixo para cima evita que o mesmo grão caia várias linhas no mesmo passo.
      const reverse = this.frame % 2 === 0;
      for (let y = GRID - 2; y >= 0; y -= 1) {
        for (let step = 0; step < GRID; step += 1) {
          const x = reverse ? GRID - 1 - step : step;
          const index = y * GRID + x;
          if (!this.cells[index]) continue;
          const below = index + GRID;
          if (!this.cells[below]) { this.moveParticle(index, below); continue; }
          const directions = Math.random() < .5 ? [-1, 1] : [1, -1];
          let moved = false;
          for (const direction of directions) {
            const nx = x + direction;
            if (nx < 0 || nx >= GRID) continue;
            const diagonal = below + direction;
            if (!this.cells[diagonal]) { this.moveParticle(index, diagonal); moved = true; break; }
          }
          if (!moved && this.powerCells[index]) this.activatePower(index, this.powerCells[index]);
        }
      }
    }

    moveParticle(from, to) {
      this.cells[to] = this.cells[from]; this.cells[from] = 0;
      this.powerCells[to] = this.powerCells[from]; this.powerCells[from] = 0;
    }

    activatePower(index, type) {
      const x = index % GRID, y = Math.floor(index / GRID), color = this.cells[index];
      this.powerCells[index] = 0;
      if (type === 1) {
        for (let dy = -10; dy <= 10; dy += 1) for (let dx = -10; dx <= 10; dx += 1) if (dx * dx + dy * dy <= 100) this.erase(x + dx, y + dy, color);
        this.addScore(75);
      } else if (type === 2) {
        for (let yy = y; yy < GRID; yy += 1) for (let dx = -1; dx <= 1; dx += 1) this.erase(x + dx, yy, color);
        this.addScore(60);
      } else {
        const queue = [[x, y]], visited = new Set();
        while (queue.length && visited.size < 90) {
          const [fx, fy] = queue.shift(), id = fy * GRID + fx;
          if (fx < 0 || fy < 0 || fx >= GRID || fy >= GRID || visited.has(id) || !this.cells[id]) continue;
          visited.add(id); this.erase(fx, fy, this.cells[id]);
          [[1,0],[-1,0],[0,1],[0,-1]].forEach(([dx,dy]) => queue.push([fx+dx,fy+dy]));
        }
        this.addScore(80);
      }
    }

    erase(x, y, color) {
      if (x < 0 || y < 0 || x >= GRID || y >= GRID) return;
      const index = y * GRID + x;
      if (!this.cells[index]) return;
      this.cells[index] = 0; this.powerCells[index] = 0;
      if (Math.random() < .18) this.spark(x, y, color);
    }

    clearWallConnections() {
      /* Cada componente é analisado isoladamente. Um grupo desaparece apenas
         quando partículas da mesma cor, realmente conectadas entre si,
         alcançam as paredes esquerda e direita. Ilhas da mesma cor ficam. */
      const visited = new Uint8Array(this.cells.length);
      const completed = [];
      const neighbours = [[-1,-1],[0,-1],[1,-1],[-1,0],[1,0],[-1,1],[0,1],[1,1]];

      for (let start = 0; start < this.cells.length; start += 1) {
        const color = this.cells[start];
        if (!color || visited[start]) continue;

        const queue = [start], component = [];
        let cursor = 0, touchesLeft = false, touchesRight = false;
        visited[start] = 1;

        while (cursor < queue.length) {
          const index = queue[cursor++];
          const x = index % GRID, y = Math.floor(index / GRID);
          component.push(index);
          if (x === 0) touchesLeft = true;
          if (x === GRID - 1) touchesRight = true;

          neighbours.forEach(([dx, dy]) => {
            const nx = x + dx, ny = y + dy;
            if (nx < 0 || ny < 0 || nx >= GRID || ny >= GRID) return;
            const next = ny * GRID + nx;
            if (!visited[next] && this.cells[next] === color) {
              visited[next] = 1;
              queue.push(next);
            }
          });
        }

        if (touchesLeft && touchesRight) completed.push({ color, component });
      }

      if (!completed.length) return;
      completed.forEach(({ color, component }) => component.forEach((index, particleIndex) => {
        const x = index % GRID, y = Math.floor(index / GRID);
        this.cells[index] = 0;
        this.powerCells[index] = 0;
        if (particleIndex % 5 === 0) this.spark(x, y, color);
      }));

      // Dois grupos simultâneos rendem 300 pontos; três rendem 600, e assim por diante.
      this.addScore(100 * completed.length * (completed.length + 1) / 2);
    }

    spark(x, y, color) {
      this.sparks.push({ x: BOARD.x + (x + .5) * PIXEL, y: BOARD.y + (y + .5) * PIXEL, vx: (Math.random() - .5) * 2.4, vy: -Math.random() * 2.2, color: COLORS[color] || '#fff', life: 20 + Math.random() * 24 });
    }

    checkGameOver() {
      if (this.gameOver) return;
      let top = 0;
      for (let y = 0; y < 3; y += 1) for (let x = 0; x < GRID; x += 1) top += this.cells[y * GRID + x] ? 1 : 0;
      const available = this.tray.filter(piece => !piece.used);
      const anyFits = available.some(piece => {
        const size = this.shapeSize(piece);
        for (let row = 0; row <= LOGICAL - size.h; row += 1) for (let col = 0; col <= LOGICAL - size.w; col += 1) if (this.canPlace(piece, col, row)) return true;
        return false;
      });
      if (top > GRID * 2.4 || (available.length && !anyFits)) this.gameOver = true;
    }

    addScore(points) {
      this.score += Math.round(points);
      if (this.score > this.highScore) {
        this.highScore = this.score;
        try { localStorage.setItem(HIGH_SCORE_KEY, String(this.highScore)); } catch (_) {}
      }
      this.emitScore();
    }

    readHighScore() {
      try { return Math.max(0, Number.parseInt(localStorage.getItem(HIGH_SCORE_KEY) || '0', 10) || 0); } catch (_) { return 0; }
    }

    emitScore() { this.onScore?.(this.score, this.highScore); }

    roundRect(ctx, x, y, w, h, radius) {
      ctx.beginPath(); ctx.roundRect(x, y, w, h, radius); return ctx;
    }

    draw() {
      const ctx = this.ctx;
      ctx.setTransform(this.ratio, 0, 0, this.ratio, 0, 0);
      ctx.clearRect(0, 0, WIDTH, HEIGHT);
      ctx.fillStyle = '#060a12'; ctx.fillRect(0, 0, WIDTH, HEIGHT);
      this.drawBoard(ctx);
      this.drawTray(ctx);
      if (this.drag) this.drawPreview(ctx);
      this.drawSparks(ctx);
      if (this.gameOver) this.drawGameOver(ctx);
    }

    drawBoard(ctx) {
      ctx.save();
      this.roundRect(ctx, BOARD.x - 9, BOARD.y - 9, BOARD.size + 18, BOARD.size + 18, 12).fillStyle = '#0b1220'; ctx.fill();
      ctx.strokeStyle = '#253147'; ctx.lineWidth = 1; ctx.stroke();
      ctx.fillStyle = '#07101d'; ctx.fillRect(BOARD.x, BOARD.y, BOARD.size, BOARD.size);
      ctx.strokeStyle = 'rgba(148,163,184,.09)';
      for (let i = 0; i <= LOGICAL; i += 1) { const p = i * CELL; ctx.beginPath(); ctx.moveTo(BOARD.x + p, BOARD.y); ctx.lineTo(BOARD.x + p, BOARD.y + BOARD.size); ctx.stroke(); ctx.beginPath(); ctx.moveTo(BOARD.x, BOARD.y + p); ctx.lineTo(BOARD.x + BOARD.size, BOARD.y + p); ctx.stroke(); }
      for (let y = 0; y < GRID; y += 1) for (let x = 0; x < GRID; x += 1) {
        const value = this.cells[y * GRID + x]; if (!value) continue;
        ctx.fillStyle = COLORS[value]; ctx.globalAlpha = .88 + ((x * 7 + y * 3) % 5) * .025;
        ctx.fillRect(BOARD.x + x * PIXEL, BOARD.y + y * PIXEL, PIXEL + .35, PIXEL + .35);
      }
      ctx.globalAlpha = 1; ctx.restore();
    }

    drawTray(ctx) {
      ctx.fillStyle = '#64748b'; ctx.font = '600 10px ui-monospace, monospace'; ctx.textAlign = 'left'; ctx.fillText('BANDEJA — ARRASTE PARA A ARENA', BOARD.x, 458);
      const centers = [116, 260, 404];
      this.tray.forEach((piece, index) => {
        const size = this.shapeSize(piece), unit = 17, w = Math.max(108, size.w * unit + 34), h = 112, x = centers[index] - w / 2, y = 478;
        piece.bounds = { x, y, w, h };
        this.roundRect(ctx, x, y, w, h, 10).fillStyle = piece.used ? '#080d16' : '#0e1726'; ctx.fill();
        ctx.strokeStyle = piece.used ? '#172033' : this.selectedPiece === index ? '#818cf8' : '#27344a'; ctx.lineWidth = this.selectedPiece === index ? 2 : 1; ctx.stroke(); ctx.lineWidth = 1;
        if (piece.used) { ctx.fillStyle = '#334155'; ctx.textAlign = 'center'; ctx.font = '10px ui-monospace, monospace'; ctx.fillText('USADA', centers[index], y + 59); return; }
        const shapeX = centers[index] - size.w * unit / 2, shapeY = y + 46 - size.h * unit / 2;
        piece.cells.forEach(([cx, cy]) => { this.roundRect(ctx, shapeX + cx * unit, shapeY + cy * unit, unit - 2, unit - 2, 3).fillStyle = COLORS[piece.color]; ctx.fill(); });
        if (piece.special) { ctx.fillStyle = '#fff'; ctx.font = '15px "Segoe UI Emoji", sans-serif'; ctx.textAlign = 'center'; ctx.fillText(POWERS[piece.special].icon, centers[index], y + 51); ctx.fillStyle = COLORS[piece.color]; ctx.font = '700 8px ui-monospace, monospace'; ctx.fillText(POWERS[piece.special].label, centers[index], y + 91); }
        else { ctx.fillStyle = '#64748b'; ctx.font = '9px ui-monospace, monospace'; ctx.textAlign = 'center'; ctx.fillText(piece.name.toUpperCase(), centers[index], y + 91); }
      });
      ctx.fillStyle = '#334155'; ctx.font = '9px ui-monospace, monospace'; ctx.textAlign = 'center'; ctx.fillText('Conecte a mesma cor entre as paredes • Poderes surgem aleatoriamente', WIDTH / 2, 625);
    }

    drawPreview(ctx) {
      const piece = this.tray[this.drag.index], valid = this.drag.valid;
      ctx.save(); ctx.globalAlpha = .44; ctx.fillStyle = valid ? COLORS[piece.color] : '#ef4444';
      piece.cells.forEach(([cx, cy]) => { const x = BOARD.x + (this.drag.col + cx) * CELL, y = BOARD.y + (this.drag.row + cy) * CELL; this.roundRect(ctx, x + 3, y + 3, CELL - 6, CELL - 6, 7); ctx.fill(); });
      ctx.restore();
    }

    drawSparks(ctx) {
      this.sparks.forEach(spark => { ctx.globalAlpha = Math.min(1, spark.life / 18); ctx.fillStyle = spark.color; ctx.fillRect(spark.x, spark.y, 3, 3); }); ctx.globalAlpha = 1;
    }

    drawGameOver(ctx) {
      ctx.fillStyle = 'rgba(3,7,18,.78)'; ctx.fillRect(BOARD.x, BOARD.y, BOARD.size, BOARD.size);
      ctx.textAlign = 'center'; ctx.fillStyle = '#fff'; ctx.font = '800 31px ui-monospace, monospace'; ctx.fillText('GAME OVER', WIDTH / 2, 206);
      ctx.fillStyle = '#94a3b8'; ctx.font = '12px ui-monospace, monospace'; ctx.fillText(`Pontuação final: ${this.score}`, WIDTH / 2, 236);
      ctx.fillStyle = '#818cf8'; ctx.fillText('Use “Reiniciar Partida” para tentar novamente', WIDTH / 2, 262);
    }
  }

  const route = document.getElementById('missing-route');
  const currentRoute = `${location.pathname || '/'}${location.search}${location.hash}`;
  route.textContent = currentRoute.endsWith('/404.html') ? '/crm/Leads/unknown-page' : currentRoute;
  const score = document.getElementById('score-label');
  const highScore = document.getElementById('high-score-label');
  const game = new SandBlastGame(document.getElementById('sandblast-canvas'), (value, high) => { score.textContent = `Pontos: ${value}`; highScore.textContent = `Recorde: ${high}`; });
  document.getElementById('restart-game').addEventListener('click', () => game.reset());
  requestAnimationFrame(() => document.getElementById('game-loading').classList.add('is-hidden'));
  // Suspende a simulação fora da aba e encerra o RAF definitivamente ao desmontar a página.
  document.addEventListener('visibilitychange', () => document.hidden ? game.pause() : game.start());
  window.addEventListener('pagehide', () => game.destroy(), { once: true });
})();
