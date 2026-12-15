/** IBEX CRM — tela independente de consulta CNPJ. */
'use strict';

(function () {
  const onlyDigits = value => String(value || '').replace(/\D/g, '').slice(0, 14);
  const formatCnpj = value => onlyDigits(value).replace(/^(\d{2})(\d)/, '$1.$2').replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3').replace(/\.(\d{3})(\d)/, '.$1/$2').replace(/(\/\d{4})(\d)/, '$1-$2');
  const setText = (id, value) => { const element = document.getElementById(id); if (element) element.textContent = value || 'Não informado'; };
  const formatDate = value => {
    if (!value) return 'Não informado';
    const date = new Date(`${String(value).slice(0, 10)}T12:00:00`);
    return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleDateString('pt-BR');
  };
  const formatMoney = value => Number(value || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

  function renderDetails(containerId, items, emptyMessage) {
    const container = document.getElementById(containerId);
    if (!container) return;
    container.replaceChildren();
    if (!items.length) {
      const empty = document.createElement('div');
      empty.className = 'cnpj-detail-empty'; empty.textContent = emptyMessage;
      container.appendChild(empty); return;
    }
    items.forEach(item => {
      const row = document.createElement('div'); row.className = 'cnpj-detail-item';
      const title = document.createElement('strong'); title.textContent = item.title || 'Não informado';
      const meta = document.createElement('span'); meta.textContent = item.meta || '';
      row.append(title, meta); container.appendChild(row);
    });
  }

  function initialize(app) {
    const form = document.getElementById('cnpj-search-form');
    const input = document.getElementById('cnpj-input');
    const providerInput = document.getElementById('cnpj-provider');
    const button = document.getElementById('cnpj-submit');
    const result = document.getElementById('cnpj-result');
    const empty = document.getElementById('cnpj-empty');
    const statusMessage = document.getElementById('cnpj-form-status');
    let lastCompany = null;
    let searching = false;

    input?.addEventListener('input', () => { input.value = formatCnpj(input.value); statusMessage.textContent = ''; });

    form?.addEventListener('submit', async event => {
      event.preventDefault();
      if (searching) return;
      const cnpj = onlyDigits(input.value);
      const provider = providerInput?.value === 'puxaapenas' ? 'puxaapenas' : 'cnpja';
      if (cnpj.length !== 14) {
        statusMessage.textContent = 'Informe um CNPJ com 14 dígitos.';
        input.focus();
        return;
      }

      searching = true;
      button.disabled = true;
      input.disabled = true;
      statusMessage.textContent = '';
      const loaderToken = window.IbexLoader?.show('Buscando dados oficiais e validando a situação cadastral…', { title: 'Consultando CNPJ', timeout: 12000 });
      try {
        lastCompany = await app.storage.lookupCnpj(cnpj, { provider });
        setText('cnpj-result-title', lastCompany.tradeName || lastCompany.legalName);
        setText('cnpj-result-legal-name', lastCompany.legalName);
        setText('cnpj-result-document', formatCnpj(lastCompany.cnpj || cnpj));
        setText('cnpj-result-phone', lastCompany.phone);
        setText('cnpj-result-email', lastCompany.email);
        setText('cnpj-result-address', lastCompany.address);
        setText('cnpj-result-founded', formatDate(lastCompany.founded));
        setText('cnpj-result-unit-type', lastCompany.headOffice === true ? 'Matriz' : lastCompany.headOffice === false ? 'Filial' : 'Não informado');
        setText('cnpj-result-size', lastCompany.companySize);
        setText('cnpj-result-nature', lastCompany.legalNature);
        setText('cnpj-result-equity', formatMoney(lastCompany.equity));
        setText('cnpj-result-status-date', formatDate(lastCompany.statusDate));
        setText('cnpj-result-status-reason', lastCompany.statusReason || 'Sem motivo informado');
        setText('cnpj-result-simples', lastCompany.simplesOptant === true ? 'Optante' : 'Não optante');
        setText('cnpj-result-simei', lastCompany.simeiOptant === true ? 'Optante' : 'Não optante');
        const companyStatus = document.getElementById('cnpj-result-status');
        companyStatus.textContent = lastCompany.status || (lastCompany.active ? 'Ativa' : 'Situação não informada');
        companyStatus.classList.toggle('is-inactive', lastCompany.active === false);
        const activities = [lastCompany.mainActivity, ...(lastCompany.sideActivities || [])].filter(Boolean).map((activity, index) => ({
          title: activity.text, meta: `${index === 0 ? 'Principal' : 'Secundária'} · CNAE ${activity.code || 'não informado'}`,
        }));
        const members = (lastCompany.members || []).map(member => ({
          title: member.name, meta: [member.role, member.since ? `desde ${formatDate(member.since)}` : ''].filter(Boolean).join(' · '),
        }));
        renderDetails('cnpj-activities-list', activities, 'Nenhuma atividade econômica informada.');
        renderDetails('cnpj-members-list', members, 'Nenhum integrante informado na fonte consultada.');
        setText('cnpj-activities-count', `${activities.length} ${activities.length === 1 ? 'CNAE' : 'CNAEs'}`);
        setText('cnpj-members-count', `${members.length} ${members.length === 1 ? 'integrante' : 'integrantes'}`);
        result.hidden = false;
        empty.hidden = true;
        result.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'nearest' });
        app.toastSuccess?.('Empresa encontrada', 'Os dados cadastrais foram carregados com sucesso.');
      } catch (error) {
        result.hidden = true;
        empty.hidden = false;
        statusMessage.textContent = error.message || 'Não foi possível consultar agora. Tente novamente.';
        app.toastError?.('Falha na consulta', statusMessage.textContent);
      } finally {
        searching = false;
        button.disabled = false;
        input.disabled = false;
        window.IbexLoader?.hide(loaderToken);
      }
    });

    document.getElementById('cnpj-new-search')?.addEventListener('click', () => {
      lastCompany = null;
      form.reset();
      result.hidden = true;
      empty.hidden = false;
      statusMessage.textContent = '';
      input.focus();
    });

    document.getElementById('cnpj-create-lead')?.addEventListener('click', () => {
      if (!lastCompany) return;
      try { sessionStorage.setItem('ibex_cnpj_prefill', JSON.stringify(lastCompany)); } catch {}
    });

    const user = app.storage.getCurrentUser?.();
    if (user) {
      setText('sidebar-user-name', user.name);
      setText('sidebar-user-role', user.role);
      const initials = user.initials || window.getInitials?.(user.name) || 'IB';
      setText('sidebar-avatar', initials); setText('topbar-avatar', initials);
    }
  }

  window.Ibex?.register(initialize);
})();
