// js/inbox.js

/**
 * BUGFIX (auditoria de segurança): esta função não existia neste arquivo.
 * name/subject/preview/body das mensagens vêm de dados de leads (editáveis
 * pelo usuário via formulário) ou futuramente de integrações reais
 * (WhatsApp/Email) — sem escape, um nome de lead como "<img src=x onerror=...>"
 * executaria como HTML/JS ao ser renderizado. Corrigido aplicando esc() em
 * todo campo de texto livre inserido via innerHTML abaixo.
 */
function escInbox(s) {
  return String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

/**
 * BUGFIX CRÍTICO: este arquivo chamava this._storage._read()/_write(), que
 * NUNCA existiram em storage.js (o padrão real lá é lsRead()/lsWrite(),
 * funções de módulo, não métodos da instância). Toda vez que a Inbox
 * carregava, o construtor de InboxController lançava TypeError logo na
 * primeira linha executada (_loadOrGenerateMessages), o que interrompia
 * a construção do controller inteiro — _bindEvents() e _renderList() nunca
 * chegavam a rodar. A página de Caixa de Entrada nunca funcionou desde que
 * foi escrita. Corrigido com helpers próprios e autocontidos, seguindo o
 * mesmo padrão seguro (try/catch) já usado em team.js/pipeline-builder.js.
 */
function readInboxStorage(key, fallback = []) {
  if (window.IbexSupabase?.enabled) return fallback;
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch { return fallback; }
}

class InboxController {
  constructor(app) {
    this._app = app;
    this._state = app.state;
    this._storage = app.storage;

    this._filter = 'all'; // all, unread
    this._messages = this._loadOrGenerateMessages();
    this._activeMsgId = null;
    this._inboxAddresses = [];
    this._inboxConnectionFormGuard = null;

    this._bindEvents();
    this._bindInboxConnection();
    this._renderList();
    this._loadInboxConnection();
    this._setupDeliveryRealtime();
  }

  _loadOrGenerateMessages() {
    const stored = this._storage.getInboxThreads?.() || readInboxStorage('ibex_inbox');
    if (stored && stored.length > 0) return stored;
    // Lista vazia é válida no Supabase; dados reais nunca são fabricados.
    if (window.IbexSupabase?.enabled) return [];

    // Otherwise generate mock messages based on existing leads
    const leads = this._storage.getLeads() || [];
    if (!leads.length) return [];

    const subjects = [
      'Re: Proposta Comercial',
      'Dúvida sobre implementação',
      'Podemos agendar uma call?',
      'Encaminhando contrato assinado',
      'Feedback sobre a demonstração',
      'Preciso de ajuda com a integração',
      'Atualização de status do projeto'
    ];

    const now = new Date();
    const messages = [];

    for (let i = 0; i < Math.min(leads.length, 12); i++) {
      const l = leads[i];
      const date = new Date(now.getTime() - Math.random() * 7 * 24 * 60 * 60 * 1000);

      let timeStr = '';
      if (date.toDateString() === now.toDateString()) {
        timeStr = date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
      } else if (date.toDateString() === new Date(now.getTime() - 86400000).toDateString()) {
        timeStr = 'Ontem';
      } else {
        timeStr = date.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' });
      }

      messages.push({
        id: `msg-${i}-${Date.now()}`,
        leadId: l.id,
        name: l.fullName,
        email: l.email,
        company: l.company,
        subject: subjects[i % subjects.length],
        preview: 'Olá Alex, estive analisando os materiais que você me enviou e...',
        // BUGFIX (auditoria): l.fullName/l.role/l.company são escapados aqui porque
        // este template já contém HTML legítimo (<br>, <strong>) misturado com dados
        // do lead — escapar no momento do render quebraria a formatação de quebra de
        // linha. A escapagem precisa acontecer na origem, só nos dados do usuário.
        body: `Olá Alex,<br><br>Estive analisando os materiais que você me enviou e acho que a solução se encaixa muito bem no que estamos buscando para o nosso próximo trimestre.<br><br>Gostaria de entender melhor como funciona a fase de implementação e se existe algum custo adicional de setup.<br><br>Você tem disponibilidade para uma rápida call na próxima terça-feira?<br><br>Aguardo seu retorno.<br><br>Atenciosamente,<br><strong>${escInbox(l.fullName)}</strong><br>${escInbox(l.role)} | ${escInbox(l.company)}`,
        time: timeStr,
        timestamp: date.getTime(),
        unread: i < 4,
        avatar: (l.fullName || '?').charAt(0).toUpperCase(),
        messages: [{ id:`seed-${i}`, direction:'inbound', body:`Olá Alex,\n\nEstive analisando os materiais que você me enviou e acho que a solução se encaixa muito bem no que estamos buscando para o nosso próximo trimestre.\n\nGostaria de entender melhor como funciona a fase de implementação e se existe algum custo adicional de setup.\n\nVocê tem disponibilidade para uma rápida call na próxima terça-feira?`, senderName:l.fullName, senderEmail:l.email, createdAt:date.toISOString() }]
      });
    }

    // Sort by timestamp descending
    messages.sort((a, b) => b.timestamp - a.timestamp);
    this._storage.replaceLocalInbox?.(messages);
    return messages;
  }

  _bindEvents() {
    const filters = document.querySelectorAll('.inbox-filters .btn');
    filters.forEach((btn, idx) => {
      btn.addEventListener('click', (e) => {
        filters.forEach(b => b.classList.remove('active', 'btn-primary'));
        filters.forEach(b => b.classList.add('btn-secondary'));

        e.target.classList.remove('btn-secondary');
        e.target.classList.add('active', 'btn-primary');

        this._filter = idx === 0 ? 'all' : 'unread';
        this._renderList();
      });
    });

    const btnReply = document.getElementById('btn-reply');
    if (btnReply) {
      btnReply.addEventListener('click', () => {
        if (!this._activeMsgId) {
          this._state.toastInfo('Selecione uma conversa', 'Abra uma mensagem antes de responder.');
          return;
        }
        const textarea = document.querySelector('.thread-reply textarea');
        textarea?.focus();
        textarea?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      });
    }

    const sendReplyButton = document.querySelector('.thread-reply-actions .btn-primary');
    if (sendReplyButton) {
      sendReplyButton.addEventListener('click', async () => {
        const textarea = document.querySelector('.thread-reply textarea');
        if (!textarea.value.trim()) {
          this._state.toastError('Erro', 'A mensagem não pode estar vazia.');
          return;
        }
        if (!this._activeMsgId) return;
        sendReplyButton.disabled = true;
        try {
          const sent = await this._storage.sendInboxReply(this._activeMsgId, textarea.value);
          this._messages = [...this._storage.getInboxThreads()];
          const thread = this._messages.find(item => item.id === this._activeMsgId);
          textarea.value = '';
          this._renderList();
          if (thread) this._renderThread(thread);
          this._state.toastSuccess(sent.deliveryStatus === 'sent' ? 'E-mail enviado' : 'Resposta salva', sent.deliveryStatus === 'sent' ? 'A resposta foi enviada pelo Resend e registrada na conversa.' : 'A resposta foi registrada no histórico interno.');
        } catch (error) {
          this._state.toastError('Não foi possível responder', error.message || 'Tente novamente.');
        } finally { sendReplyButton.disabled = false; }
      });
    }

    const btnMarkRead = document.getElementById('btn-mark-read');
    if (btnMarkRead) {
      btnMarkRead.addEventListener('click', async () => {
        await this._toggleActiveThreadRead(btnMarkRead);
      });
    }
  }

  async _toggleActiveThreadRead(button) {
    const msg = this._messages.find(item => item.id === this._activeMsgId);
    if (!msg || button?.disabled) return false;

    if (button) {
      button.disabled = true;
      button.setAttribute('aria-busy', 'true');
    }
    try {
      await this._storage.setInboxThreadRead(msg.id, msg.unread);
      this._renderList();
      this._renderThread(msg);
      return true;
    } catch (error) {
      this._state.toastError?.('Falha ao atualizar leitura', error.message || 'Tente novamente.');
      return false;
    } finally {
      if (button) {
        button.disabled = false;
        button.removeAttribute('aria-busy');
      }
    }
  }

  _renderList() {
    const list = document.getElementById('inbox-list');
    if (!list) return;

    list.innerHTML = '';

    let msgs = this._messages;
    if (this._filter === 'unread') {
      msgs = msgs.filter(m => m.unread);
    }

    if (msgs.length === 0) {
      list.innerHTML = `<div style="padding: 40px 24px; text-align: center; color: var(--text-tertiary);">Nenhuma mensagem encontrada.</div>`;
      return;
    }

    msgs.forEach(msg => {
      const el = document.createElement('div');
      el.className = `inbox-item ${msg.unread ? 'unread' : ''} ${msg.id === this._activeMsgId ? 'active' : ''}`;

      el.innerHTML = `
        <div class="inbox-item-avatar">${escInbox(msg.avatar)}</div>
        <div class="inbox-item-content">
          <div class="inbox-item-top">
            <span class="inbox-item-name">${escInbox(msg.name)}</span>
            <span class="inbox-item-time">${escInbox(this._formatTime(msg))}</span>
          </div>
          <div class="inbox-item-subject">${escInbox(msg.subject)}</div>
          <div class="inbox-item-preview">${escInbox(msg.preview)}</div>
        </div>
      `;

      el.addEventListener('click', async () => {
        this._activeMsgId = msg.id;
        if (msg.unread) {
          try { await this._storage.setInboxThreadRead(msg.id, true); }
          catch (error) { this._state.toastError?.('Falha ao atualizar leitura', error.message); }
        }
        this._renderList(); // update active state
        this._renderThread(msg);
      });

      list.appendChild(el);
    });
  }

  _renderThread(msg) {
    document.getElementById('empty-thread').classList.add('hidden');
    const threadContent = document.getElementById('thread-content');
    threadContent.classList.remove('hidden');

    // Animate thread entrance
    threadContent.style.animation = 'none';
    threadContent.offsetHeight; /* trigger reflow */
    threadContent.style.animation = 'fade-in 0.3s ease-out forwards';

    // We recreate the header dynamically to match the premium CSS
    const headerHtml = `
      <div class="thread-header-main">
        <div class="thread-avatar">${escInbox(msg.avatar)}</div>
        <div>
          <h2 id="thread-subject">${escInbox(msg.subject)}</h2>
          <div id="thread-sender">
            <strong>${escInbox(msg.name)}</strong> &lt;${escInbox(msg.email)}&gt; · ${escInbox(msg.company)}
          </div>
        </div>
      </div>
      <div class="thread-actions">
        <button class="btn btn-secondary btn-sm" id="btn-mark-read">${msg.unread ? 'Marcar como lido' : 'Marcar como não lido'}</button>
      </div>
    `;

    const threadHeader = document.querySelector('.thread-header');
    threadHeader.innerHTML = headerHtml;

    // Re-bind the mark as read button since we replaced the HTML
    const markReadButton = document.getElementById('btn-mark-read');
    markReadButton.addEventListener('click', async () => {
      await this._toggleActiveThreadRead(markReadButton);
    });

    /* O corpo contém somente o subconjunto de HTML gerado internamente.
       Mensagens persistidas ou importadas são tratadas como texto para
       impedir XSS armazenado. */
    const threadBody = document.getElementById('thread-body');
    const messages = Array.isArray(msg.messages) && msg.messages.length
      ? msg.messages
      : [{ direction:'inbound', body:String(msg.body||'').replace(/<br\s*\/?>/gi,'\n').replace(/<\/?strong>/gi,''), senderName:msg.name, createdAt:msg.date }];
    threadBody.replaceChildren(...messages.map(message => {
      const wrapper=document.createElement('article');
      wrapper.className=`thread-body-msg ${message.direction==='outbound'?'thread-body-msg--outbound':''}`;
      const meta=document.createElement('div'); meta.className='thread-message-meta';
      meta.textContent=`${message.direction==='outbound'?'Você':(message.senderName||msg.name||'Contato')} · ${this._formatTime({timestamp:new Date(message.createdAt).getTime()})}`;
      if (message.direction==='outbound') {
        const statusLabels={internal:'Interno',sent:'Enviado',delivered:'Entregue',delayed:'Atrasado',bounced:'Rejeitado',failed:'Falhou'};
        const status=document.createElement('span');
        status.className=`thread-delivery-status thread-delivery-status--${message.deliveryStatus||'internal'}`;
        status.textContent=statusLabels[message.deliveryStatus]||'Pendente';
        if (message.deliveryError) {
          status.title=message.deliveryError;
          status.setAttribute('aria-label',`${status.textContent}: ${message.deliveryError}`);
        }
        meta.append(' · ',status);
      }
      const text=document.createElement('div'); text.className='thread-message-text'; text.textContent=message.body||'';
      wrapper.append(meta,text); return wrapper;
    }));
  }

  _bindInboxConnection() {
    const modal = document.getElementById('modal-inbox-connection');
    const openButton = document.getElementById('inbox-connection-btn');
    const form = document.getElementById('inbox-connection-form');
    const removeButton = document.getElementById('remove-inbox-address');
    const copyButton = document.getElementById('copy-inbox-webhook');
    if (!modal || !openButton || !form) return;

    this._inboxConnectionFormGuard = window.IbexDirtyFormGuard?.attach(form) || null;
    const close = async () => {
      if (this._inboxConnectionFormGuard && !await this._inboxConnectionFormGuard.confirmDiscard()) return;
      modal.hidden = true;
    };
    openButton.addEventListener('click', () => {
      modal.hidden = false;
      document.getElementById('inbox-receiving-address')?.focus();
    });
    modal.querySelectorAll('[data-inbox-connection-close]').forEach(button => button.addEventListener('click', async event => {
      event.preventDefault();
      await close();
    }));
    modal.addEventListener('keydown', async event => {
      if (event.key === 'Escape') {
        event.preventDefault();
        await close();
      }
    });

    const projectUrl = String(window.IBEX_SUPABASE_CONFIG?.url || '').replace(/\/$/, '');
    const webhookUrl = projectUrl ? `${projectUrl}/functions/v1/resend-inbound` : 'Configure o Supabase para gerar a URL';
    const webhookElement = document.getElementById('inbox-webhook-url');
    if (webhookElement) webhookElement.textContent = webhookUrl;
    copyButton?.addEventListener('click', async () => {
      if (!projectUrl) return this._state.toastError('URL indisponível', 'Configure o Supabase primeiro.');
      try {
        if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(webhookUrl);
        else {
          const helper = Object.assign(document.createElement('textarea'), { value:webhookUrl });
          helper.setAttribute('readonly',''); helper.style.position='fixed'; helper.style.opacity='0';
          document.body.appendChild(helper);
          try {
            helper.select();
            if (!document.execCommand('copy')) throw new Error('Clipboard indisponível');
          } finally { helper.remove(); }
        }
        this._state.toastSuccess('URL copiada', 'Cole este endereço no webhook email.received da Resend.');
      } catch {
        this._state.toastError('Não foi possível copiar', 'Selecione e copie a URL manualmente.');
      }
    });

    form.addEventListener('submit', async event => {
      event.preventDefault();
      const address = document.getElementById('inbox-receiving-address')?.value || '';
      const label = document.getElementById('inbox-receiving-label')?.value || '';
      const saveButton = document.getElementById('save-inbox-address');
      saveButton.disabled = true;
      try {
        await this._storage.saveInboxAddress({ id:this._inboxAddresses[0]?.id, address, label, isActive:true });
        await this._loadInboxConnection();
        this._inboxConnectionFormGuard?.markClean();
        await close();
        this._state.toastSuccess('Endereço salvo', 'O endereço receptor foi vinculado à equipe atual.');
      } catch (error) {
        const permission = /row-level security|permission|policy/i.test(error.message || '');
        this._state.toastError('Não foi possível salvar', permission ? 'Somente administradores podem alterar esta conexão.' : (error.message || 'Tente novamente.'));
      } finally { saveButton.disabled = false; }
    });

    removeButton?.addEventListener('click', async () => {
      const current = this._inboxAddresses[0];
      if (!current) return;
      const confirmed = await window.ibexConfirm?.({
        title:'Desconectar recebimento',
        message:'Novos e-mails deixarão de aparecer nesta Caixa de Entrada. As conversas existentes serão preservadas.',
        confirmLabel:'Desconectar',
        isDanger:true,
      });
      if (!confirmed) return;
      removeButton.disabled = true;
      try {
        await this._storage.deleteInboxAddress(current.id);
        await this._loadInboxConnection();
        this._inboxConnectionFormGuard?.markClean();
        await close();
        this._state.toastSuccess('Caixa desconectada', 'O histórico de conversas foi mantido.');
      } catch (error) {
        this._state.toastError('Não foi possível desconectar', error.message || 'Tente novamente.');
      } finally { removeButton.disabled = false; }
    });
  }

  async _loadInboxConnection() {
    const button = document.getElementById('inbox-connection-btn');
    const label = document.getElementById('inbox-connection-label');
    const state = document.getElementById('inbox-connection-state');
    const addressInput = document.getElementById('inbox-receiving-address');
    const labelInput = document.getElementById('inbox-receiving-label');
    const removeButton = document.getElementById('remove-inbox-address');
    if (!button || !label || !state) return;
    button.classList.remove('is-connected','is-error');
    label.textContent = 'Verificando…';
    try {
      this._inboxAddresses = await this._storage.getInboxAddresses();
      const current = this._inboxAddresses[0] || null;
      if (addressInput) addressInput.value = current?.address || '';
      if (labelInput) labelInput.value = current?.label || 'Vendas';
      if (removeButton) removeButton.hidden = !current;
      if (current) {
        button.classList.add('is-connected');
        label.textContent = 'Endereço cadastrado';
        state.className = 'inbox-connection-state is-connected';
        state.innerHTML = `<span class="inbox-connection-state-icon" aria-hidden="true">✓</span><div><strong>Endereço cadastrado</strong><p>${escInbox(current.address)} está vinculado a esta equipe. O recebimento começa após publicar o webhook e adicionar as chaves.</p></div>`;
      } else {
        label.textContent = window.IbexSupabase?.enabled ? 'Configurar e-mail' : 'Supabase necessário';
        state.className = 'inbox-connection-state';
        state.innerHTML = '<span class="inbox-connection-state-icon" aria-hidden="true">●</span><div><strong>Aguardando configuração</strong><p>Cadastre o endereço receptor para começar.</p></div>';
      }
    } catch (error) {
      this._inboxAddresses = [];
      button.classList.add('is-error');
      label.textContent = 'Configuração pendente';
      state.className = 'inbox-connection-state is-error';
      state.innerHTML = '<span class="inbox-connection-state-icon" aria-hidden="true">!</span><div><strong>Atualização necessária</strong><p>Execute a migration 010 para habilitar o recebimento de e-mails.</p></div>';
      console.warn('[Inbox] Configuração receptora indisponível:', error.message);
    }
  }

  async _setupDeliveryRealtime() {
    if (!window.IbexSupabase?.enabled) return;
    try {
      const [db,context]=await Promise.all([
        window.IbexSupabase.getClient(),
        window.IbexSupabase.resolveWorkspaceContext({ ensureWorkspace: true }),
      ]);
      const teamId=context?.membership?.team_id;
      if (!teamId) return;
      this._deliveryChannel=db.channel(`inbox-delivery-${teamId}`)
        .on('postgres_changes',{
          event:'UPDATE',schema:'public',table:'inbox_messages',filter:`team_id=eq.${teamId}`,
        },async payload=>{
          if (payload.old?.delivery_status===payload.new?.delivery_status) return;
          this._messages=await this._storage.refreshInbox();
          this._renderList();
          const active=this._messages.find(item=>item.id===this._activeMsgId);
          if (active) this._renderThread(active);
        })
        .subscribe();
      window.addEventListener('beforeunload',()=>db.removeChannel(this._deliveryChannel),{once:true});
    } catch (error) {
      console.warn('[Inbox] Atualização em tempo real indisponível:',error.message);
    }
  }

  _formatTime(msg) {
    if (msg.time) return msg.time;
    const date = new Date(msg.timestamp || msg.date || Date.now()), now = new Date();
    if (date.toDateString() === now.toDateString()) return date.toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'});
    const yesterday = new Date(now); yesterday.setDate(now.getDate()-1);
    if (date.toDateString() === yesterday.toDateString()) return 'Ontem';
    return date.toLocaleDateString('pt-BR',{day:'2-digit',month:'short'});
  }
}

Ibex.register((app) => {
  if (app.state.getCurrentPage() === 'inbox') {
    new InboxController(app);
  }
});
