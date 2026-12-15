'use strict';

document.addEventListener('DOMContentLoaded', async () => {
  const $ = id => document.getElementById(id);
  const form = $('scraper-form');
  const tbody = $('scraper-results');
  const start = $('scraper-start');
  const cancelButton = $('scraper-cancel');
  const exportButton = $('scraper-export');
  const copyButton = $('scraper-copy');
  const selectAll = $('scraper-select-all');
  const message = $('scraper-message');
  const whatsappMessage = $('whatsapp-message');
  const connectButton = $('whatsapp-connect');
  const disconnectButton = $('whatsapp-disconnect');
  const qr = $('whatsapp-qr');
  const filePage = location.protocol === 'file:';
  // IBEX_SCRAPER_API_BASE may be a relative /api path or an absolute URL ending in /api.
  const override = String(window.IBEX_SCRAPER_API_BASE || '').replace(/\/+$/, '').replace(/\/scraper$/, '');
  const isLocal = ['localhost', '127.0.0.1'].includes(location.hostname);
  const localApiBase = filePage ? 'http://localhost:3001/api' : (isLocal ? (location.port === '3001' ? `${location.origin}/api` : 'http://localhost:3001/api') : '/api');
  const apiBase = override || localApiBase;
  let teamId = null;
  let userId = null;
  let cacheKey = null;
  let jobId = null;
  let jobCompleted = false;
  let results = [];
  let selected = new Set();
  let handled = new Set();
  let searching = false;
  let importing = false;
  let searchTimer = null;
  let searchAbort = null;
  let generation = 0;
  let map = null;
  let markers = null;
  let whatsappTimer = null;
  let whatsappAbort = null;
  let whatsappBusy = false;
  let whatsappStatus = 'disconnected';
  let disposed = false;

  function saveResults() {
    if (!cacheKey) return false;
    try {
      sessionStorage.setItem(cacheKey, JSON.stringify({ results, query: $('scraper-query').value, savedAt: Date.now() }));
      return true;
    } catch { return false; }
  }

  function restoreResults() {
    try {
      const cached = JSON.parse(sessionStorage.getItem(cacheKey) || 'null');
      if (!cached || !Array.isArray(cached.results)) return;
      results = cached.results.filter(item => item && typeof item.id === 'string').slice(0, 50);
      $('scraper-query').value = typeof cached.query === 'string' ? cached.query : '';
      if (results.length) { render(); showMessage('Resultados recuperados do cache desta aba.'); }
    } catch { /* Cache ausente ou indisponível não impede novas buscas. */ }
  }

  function safeLink(value) {
    try {
      const url = new URL(value);
      return ['https:', 'http:'].includes(url.protocol) ? url.href : '';
    } catch { return ''; }
  }

  function showMessage(value) {
    message.replaceChildren(document.createTextNode(value || ''));
    if (filePage && value) {
      message.append(' ');
      const link = document.createElement('a');
      link.href = 'http://localhost:3001/utilitarios';
      link.textContent = 'Abrir no servidor local';
      message.append(link);
    }
  }

  function errorMessage(error) {
    if (error?.name === 'AbortError') return '';
    if (error instanceof TypeError && filePage) return 'Não foi possível acessar a API a partir deste arquivo.';
    return error?.message || 'Não foi possível concluir a solicitação.';
  }

  async function request(path, { method = 'GET', body, signal, expectedTeam = teamId } = {}) {
    const current = await window.IbexSupabase.resolveWorkspaceContext({ ensureWorkspace: true });
    const currentTeam = current?.membership?.team_id;
    if (!currentTeam) throw new Error('Selecione uma equipe antes de usar o prospector.');
    if (userId && current?.user?.id !== userId) throw new Error('O usuário ativo mudou. Recarregue a página.');
    if (expectedTeam && currentTeam !== expectedTeam) throw new Error('A equipe ativa mudou. Inicie uma nova busca nesta equipe.');
    const session = await window.IbexSupabase.getSession();
    if (!session?.access_token) throw new Error('Sua sessão expirou. Entre no CRM novamente.');
    const response = await fetch(`${apiBase}${path}`, {
      method, signal,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}`, 'X-Ibex-Team-Id': currentTeam },
      ...(body === undefined ? {} : { body: JSON.stringify(body) })
    });
    let payload;
    try { payload = await response.json(); } catch { payload = {}; }
    if (!response.ok) {
      const detail = typeof payload.error === 'string' ? payload.error : payload.error?.message || payload.message;
      const failure = new Error(response.status === 403 ? (detail || 'Você não tem permissão para esta ação.') : response.status === 401 ? 'Sua sessão expirou. Entre no CRM novamente.' : (detail || `Falha na solicitação (${response.status}).`));
      failure.status = response.status;
      throw failure;
    }
    return payload;
  }

  function addCell(row, value) {
    const cell = row.insertCell();
    cell.textContent = value || '—';
    return cell;
  }

  function addLink(cell, value, label) {
    const href = safeLink(value);
    if (!href) return;
    const link = document.createElement('a');
    link.href = href;
    link.textContent = label;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    if (cell.textContent === '—') cell.textContent = '';
    if (cell.childNodes.length) cell.append(' · ');
    cell.append(link);
  }

  function renderMap() {
    const fallback = $('scraper-map-message');
    if (!window.L) { fallback.hidden = false; return; }
    try {
      if (!map) {
        map = window.L.map('scraper-map').setView([-14.2, -51.9], 4);
        window.L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap' }).addTo(map);
        markers = window.L.layerGroup().addTo(map);
      }
      fallback.hidden = true;
      markers.clearLayers();
      const bounds = [];
      for (const item of results) {
        if (!Number.isFinite(item.latitude) || !Number.isFinite(item.longitude)) continue;
        const popup = document.createElement('span');
        popup.textContent = item.name || 'Empresa';
        window.L.marker([item.latitude, item.longitude]).bindPopup(popup).addTo(markers);
        bounds.push([item.latitude, item.longitude]);
      }
      if (bounds.length) map.fitBounds(bounds, { padding: [24, 24], maxZoom: 14 });
      setTimeout(() => { if (!disposed) map?.invalidateSize(); }, 0);
    } catch {
      fallback.hidden = false;
    }
  }

  function updateSelection() {
    for (const check of tbody.querySelectorAll('.scraper-select')) {
      if (check.checked) selected.add(check.value);
      else selected.delete(check.value);
    }
    const available = results.filter(item => !handled.has(item.id));
    const count = available.filter(item => selected.has(item.id)).length;
    selectAll.checked = Boolean(available.length) && count === available.length;
    selectAll.indeterminate = count > 0 && count < available.length;
    selectAll.disabled = !available.length || searching || importing;
    exportButton.disabled = !results.length || searching || importing;
    copyButton.disabled = !results.length || searching || importing;
  }

  const exportHeaders = ['Empresa', 'Telefone', 'Tipo', 'WhatsApp', 'E-mail', 'Categoria', 'Endereço', 'Site', 'Google Maps'];

  function rowsForExport() {
    const chosen = selected.size ? results.filter(item => selected.has(item.id)) : results;
    return chosen.map(item => [
      item.name || '', item.phone || '',
      item.isMobile === true ? 'Celular' : item.isMobile === false ? 'Fixo' : 'Tipo desconhecido',
      item.whatsapp === 'active' ? 'Confirmado' : item.whatsapp === 'not_found' ? 'Não encontrado' : 'Não verificado',
      item.email || '', item.category || '', item.address || '', safeLink(item.website), safeLink(item.mapsUrl)
    ]);
  }

  function csvValue(value) { return `"${String(value ?? '').replace(/"/g, '""')}"`; }

  function downloadSpreadsheet() {
    const rows = rowsForExport();
    if (!rows.length) return;
    const csv = `\uFEFF${exportHeaders.join(';')}\r\n${rows.map(row => row.map(csvValue).join(';')).join('\r\n')}`;
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `ibex-prospector-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 0);
    showMessage(`${rows.length} empresa(s) adicionada(s) à planilha.`);
  }

  async function copySpreadsheet() {
    const rows = rowsForExport();
    if (!rows.length) return;
    const clean = value => String(value ?? '').replace(/[\t\r\n]+/g, ' ').trim();
    const text = [exportHeaders, ...rows].map(row => row.map(clean).join('\t')).join('\r\n');
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const area = document.createElement('textarea');
      area.value = text; area.setAttribute('readonly', ''); area.style.position = 'fixed'; area.style.opacity = '0';
      document.body.append(area); area.select();
      if (!document.execCommand('copy')) { area.remove(); throw new Error('Não foi possível copiar os dados.'); }
      area.remove();
    }
    showMessage(`${rows.length} empresa(s) copiada(s). Cole no Excel ou Google Sheets.`);
  }

  function render() {
    tbody.replaceChildren();
    $('results-count').textContent = results.length ? `${results.length} empresa(s) encontrada(s). ${selected.size} selecionada(s).` : 'Nenhuma empresa encontrada nesta busca.';
    if (!results.length) {
      const row = tbody.insertRow();
      addCell(row, searching ? 'Buscando empresas…' : 'Nenhum resultado nesta busca.').colSpan = 7;
      row.className = 'utilities-empty';
    }
    for (const item of results) {
      const row = tbody.insertRow();
      const check = document.createElement('input');
      check.type = 'checkbox';
      check.className = 'scraper-select';
      check.value = String(item.id);
      check.checked = selected.has(item.id);
      check.disabled = handled.has(item.id) || importing;
      check.setAttribute('aria-label', `Selecionar ${item.name || 'empresa'}`);
      row.insertCell().append(check);
      addCell(row, item.name);
      const phone = row.insertCell();
      phone.append(document.createTextNode(item.phone || '—'));
      const kind = document.createElement('div');
      kind.className = 'utilities-phone-kind';
      kind.textContent = item.isMobile === true ? 'Celular' : item.isMobile === false && item.phone ? 'Fixo' : 'Tipo desconhecido';
      phone.append(kind);
      const flag = document.createElement('div');
      flag.className = 'utilities-whatsapp';
      flag.dataset.status = item.whatsapp || 'unknown';
      flag.textContent = item.whatsapp === 'active' ? 'WhatsApp confirmado' : item.whatsapp === 'not_found' ? 'WhatsApp não encontrado' : 'WhatsApp não verificado';
      phone.append(flag);
      addCell(row, item.email);
      addCell(row, item.category);
      addCell(row, item.address);
      const site = row.insertCell();
      site.textContent = '—';
      addLink(site, item.website, 'Site');
      addLink(site, item.mapsUrl, 'Maps');
    }
    updateSelection();
    renderMap();
  }

  function cancelSearch() {
    generation++;
    clearTimeout(searchTimer);
    searchTimer = null;
    searchAbort?.abort();
    searchAbort = null;
  }

  function finishSearch() {
    searching = false;
    start.disabled = false;
    start.textContent = '⌕ Buscar Leads';
    cancelButton.hidden = true;
    updateSelection();
  }

  async function cancelActiveSearch() {
    if (!searching) return;
    const currentJob = jobId;
    const currentTeam = teamId;
    cancelSearch();
    jobId = null;
    jobCompleted = false;
    $('scraper-status').textContent = 'Busca cancelada';
    finishSearch();
    render();
    if (!currentJob || !currentTeam) {
      showMessage('Busca cancelada.');
      return;
    }
    try {
      await request(`/scraper/jobs/${encodeURIComponent(currentJob)}/cancel`, { method: 'POST', expectedTeam: currentTeam });
      showMessage('Busca cancelada. Nenhum resultado foi gravado fora do cache desta aba.');
    } catch (error) {
      if (error?.status === 404 || error?.status === 409) {
        showMessage('A busca já havia terminado. Os resultados disponíveis continuam no cache desta aba.');
        return;
      }
      showMessage(`A busca foi interrompida nesta tela, mas não foi possível confirmar o cancelamento no servidor: ${errorMessage(error)}`);
    }
  }

  async function pollJob(currentGeneration, currentJob, currentTeam, retryCount = 0) {
    if (disposed || currentGeneration !== generation) return;
    searchAbort = new AbortController();
    try {
      const job = await request(`/scraper/status/${encodeURIComponent(currentJob)}`, { signal: searchAbort.signal, expectedTeam: currentTeam });
      if (disposed || currentGeneration !== generation) return;
      results = Array.isArray(job.data) ? job.data : [];
      const cached = saveResults();
      selected = new Set([...selected].filter(id => results.some(item => item.id === id)));
      const percent = Math.max(0, Math.min(100, Number(job.progress) || 0));
      $('scraper-bar').value = percent;
      $('scraper-percent').textContent = `${percent}%`;
      $('scraper-status').textContent = job.status === 'completed' ? 'Busca concluída' : job.status === 'failed' ? 'Busca interrompida' : 'Busca em andamento';
      $('scraper-logs').replaceChildren(...(Array.isArray(job.logs) ? job.logs : []).map(line => {
        const li = document.createElement('li');
        li.textContent = String(line);
        return li;
      }));
      render();
      if (job.status === 'completed') {
        jobCompleted = true;
        finishSearch();
        showMessage(results.length ? `${results.length} empresa(s) encontrada(s). ${cached ? 'Salvas no cache desta aba.' : 'Não foi possível guardar no cache; copie ou baixe antes de fechar.'}` : 'Nenhuma empresa encontrada. Tente outro segmento ou cidade.');
      } else if (job.status === 'failed') {
        jobCompleted = false;
        finishSearch();
        showMessage(job.error || job.message || 'Não foi possível concluir a busca. Tente novamente.');
      } else if (job.status === 'cancelled') {
        jobId = null;
        jobCompleted = false;
        finishSearch();
        showMessage('Busca cancelada.');
      } else if (job.status === 'processing') {
        searchTimer = setTimeout(() => pollJob(currentGeneration, currentJob, currentTeam, 0), 2000);
      } else {
        throw new Error('Estado da busca desconhecido. Tente novamente.');
      }
    } catch (error) {
      if (disposed || currentGeneration !== generation || error?.name === 'AbortError') return;
      if (/equipe ativa mudou/i.test(error.message)) {
        finishSearch(); jobId = null; jobCompleted = false; results = []; selected.clear(); render(); showMessage(errorMessage(error));
        return;
      }
      const retryable = error instanceof TypeError || !error.status || error.status === 429 || error.status >= 500;
      if (retryable && retryCount < 3) {
        showMessage(`Conexão instável. Retentando consulta (${retryCount + 1}/3)…`);
        searchTimer = setTimeout(() => pollJob(currentGeneration, currentJob, currentTeam, retryCount + 1), Math.min(4000, 1000 * (2 ** retryCount)));
        return;
      }
      finishSearch();
      showMessage(errorMessage(error));
    } finally {
      if (currentGeneration === generation) searchAbort = null;
    }
  }

  function renderWhatsapp(state) {
    whatsappStatus = state?.status || 'error';
    const text = { disconnected: 'WhatsApp desconectado.', connecting: 'Aguardando QR Code ou conexão…', qr: 'Leia o QR Code no WhatsApp do celular.', connected: 'WhatsApp conectado.', error: 'Falha na conexão do WhatsApp.' };
    whatsappMessage.textContent = state?.message || text[whatsappStatus] || 'Status desconhecido.';
    const source = String(state?.qrDataUrl || '');
    qr.hidden = whatsappStatus !== 'qr' || !/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(source);
    qr.removeAttribute('src');
    if (!qr.hidden) qr.src = source;
    connectButton.disabled = whatsappBusy || !['disconnected', 'error'].includes(whatsappStatus);
    disconnectButton.disabled = whatsappBusy || whatsappStatus === 'disconnected';
  }

  async function refreshWhatsapp() {
    if (disposed || whatsappBusy) return;
    clearTimeout(whatsappTimer);
    whatsappAbort?.abort();
    whatsappAbort = new AbortController();
    try {
      const state = await request('/scraper/whatsapp/status', { signal: whatsappAbort.signal });
      if (disposed) return;
      renderWhatsapp(state);
      if (['connecting', 'qr'].includes(whatsappStatus)) whatsappTimer = setTimeout(refreshWhatsapp, 5000);
    } catch (error) {
      if (disposed || error?.name === 'AbortError') return;
      renderWhatsapp({ status: 'error', message: errorMessage(error) });
    } finally { whatsappAbort = null; }
  }

  async function changeWhatsapp(action) {
    if (whatsappBusy) return;
    whatsappBusy = true;
    connectButton.disabled = true;
    disconnectButton.disabled = true;
    clearTimeout(whatsappTimer);
    whatsappAbort?.abort();
    try {
      const state = await request(`/scraper/whatsapp/${action}`, { method: 'POST' });
      renderWhatsapp(state);
      if (['connecting', 'qr'].includes(whatsappStatus)) whatsappTimer = setTimeout(refreshWhatsapp, 5000);
    } catch (error) { renderWhatsapp({ status: 'error', message: errorMessage(error) }); }
    finally { whatsappBusy = false; renderWhatsapp({ status: whatsappStatus, message: whatsappMessage.textContent, qrDataUrl: qr.src }); }
  }

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (searching || importing || !form.reportValidity()) return;
    const query = $('scraper-query').value.trim();
    const limit = Number($('scraper-limit').value);
    if (query.length < 3 || ![10, 20, 50].includes(limit)) { showMessage('Informe um segmento e escolha 10, 20 ou 50 resultados.'); return; }
    cancelSearch();
    const currentGeneration = generation;
    searching = true;
    jobId = null;
    jobCompleted = false;
    results = [];
    selected.clear();
    handled.clear();
    $('scraper-progress').hidden = false;
    $('scraper-bar').value = 0;
    $('scraper-percent').textContent = '0%';
    $('scraper-status').textContent = 'Preparando busca…';
    $('scraper-logs').replaceChildren();
    showMessage('Iniciando busca…');
    start.disabled = true;
    start.textContent = 'Buscando…';
    cancelButton.hidden = false;
    render();
    try {
      const context = await window.IbexSupabase.resolveWorkspaceContext({ ensureWorkspace: true });
      if (!context?.membership?.team_id || !context?.user?.id) throw new Error('Selecione uma equipe e entre no CRM antes de usar o prospector.');
      teamId = context.membership.team_id;
      userId = context.user.id;
      cacheKey = `ibex_prospector_session_v1_${userId}_${teamId}`;
      const job = await request('/scraper/search', { method: 'POST', body: { query, limit }, expectedTeam: teamId });
      if (disposed || currentGeneration !== generation) return;
      jobId = job.jobId;
      if (!jobId) throw new Error('A busca não retornou um identificador. Tente novamente.');
      await pollJob(currentGeneration, jobId, teamId);
    } catch (error) {
      if (disposed || currentGeneration !== generation) return;
      finishSearch();
      showMessage(errorMessage(error));
    }
  });

  tbody.addEventListener('change', event => { if (event.target.matches('.scraper-select')) { updateSelection(); $('results-count').textContent = `${results.length} empresa(s) encontrada(s). ${selected.size} selecionada(s).`; } });
  selectAll.addEventListener('change', () => {
    for (const check of tbody.querySelectorAll('.scraper-select:not(:disabled)')) check.checked = selectAll.checked;
    updateSelection();
    $('results-count').textContent = `${results.length} empresa(s) encontrada(s). ${selected.size} selecionada(s).`;
  });
  exportButton.addEventListener('click', downloadSpreadsheet);
  copyButton.addEventListener('click', () => { void copySpreadsheet().catch(error => showMessage(errorMessage(error))); });
  cancelButton.addEventListener('click', () => { void cancelActiveSearch(); });
  window.addEventListener('pagehide', () => {
    disposed = true;
    cancelSearch();
    map?.remove();
  });

  renderMap();
  try {
    const context = await window.IbexSupabase.resolveWorkspaceContext({ ensureWorkspace: true });
    if (!context?.membership?.team_id || !context?.user?.id) throw new Error('Selecione uma equipe e entre no CRM antes de usar o prospector.');
    teamId = context.membership.team_id;
    userId = context.user.id;
    cacheKey = `ibex_prospector_session_v1_${userId}_${teamId}`;
    restoreResults();
  } catch (error) {
    showMessage(errorMessage(error));
    start.disabled = true;
  }
});
