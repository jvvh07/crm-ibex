/**
 * IBEX CRM — Login
 * Página independente e deliberadamente simples: não carrega storage.js
 * nem state.js (que assumem uma sessão já autenticada e tentariam redirecionar
 * de volta para cá, causando loop). Fala com a API de autenticação direto.
 */
'use strict';

(function () {
  const API_BASE = 'http://localhost:3000/api';
  const AUTH_KEYS = window.IBEX_AUTH_KEYS || { TOKEN: 'ibex_auth_token', USER: 'ibex_auth_user' };

  const form       = document.getElementById('login-form');
  const emailEl    = document.getElementById('login-email');
  const passEl     = document.getElementById('login-password');
  const errorEl    = document.getElementById('login-error');
  const submitBtn  = document.getElementById('login-submit');
  const fillDemoBtn = document.getElementById('login-fill-demo');
  const demoCredentials = document.getElementById('login-demo-credentials');
  const resetPasswordBtn = document.getElementById('login-reset-password');
  const signUpBtn = document.getElementById('login-sign-up');
  let submitting = false;

  /* Credenciais conhecidas pertencem exclusivamente ao backend local de
     demonstração e nunca devem ser anunciadas no login Supabase. */
  if (window.IbexSupabase?.enabled && demoCredentials) demoCredentials.hidden = true;
  let recoveryMode = /(?:^|[&#?])type=recovery(?:&|$)/.test(`${location.search}${location.hash}`);

  function activateRecoveryMode() {
    recoveryMode = true;
    emailEl.closest('.form-group')?.classList.add('hidden');
    passEl.setAttribute('autocomplete', 'new-password');
    passEl.placeholder = 'Nova senha (mínimo de 8 caracteres)';
    submitBtn.textContent = 'Atualizar senha';
    resetPasswordBtn?.classList.add('hidden');
    signUpBtn?.classList.add('hidden');
  }
  if (recoveryMode) activateRecoveryMode();

  async function supabaseClient() {
    if (!window.IbexSupabase?.enabled) return null;
    return window.IbexSupabase.getClient();
  }

  async function ensureSupabaseWorkspace() {
    const invitationToken = new URLSearchParams(window.location.search).get('invite');
    return window.IbexSupabase.ensureWorkspace({ invitationToken });
  }

  /**
   * Se já existe um token salvo, tenta usá-lo direto em vez de forçar
   * login de novo — evita pedir credenciais toda vez que alguém abre
   * login.html com uma sessão ainda válida (ex: aba antiga, bookmark).
   */
  (async function redirectIfAlreadyLoggedIn() {
    const supabase = await supabaseClient();
    if (supabase) {
      const { data: { session } } = await supabase.auth.getSession();
      if (session && !recoveryMode) {
        try {
          await ensureSupabaseWorkspace();
          window.location.href = getRedirectTarget();
        } catch (error) {
          showError(error.message || 'Não foi possível preparar seu workspace.');
        }
      }
      return;
    }
    const token = localStorage.getItem(AUTH_KEYS.TOKEN);
    if (!token) return;
    try {
      const resp = await fetch(`${API_BASE}/auth/me`, { headers: { Authorization: `Bearer ${token}` } });
      if (resp.ok) {
        window.location.href = getRedirectTarget();
      } else {
        localStorage.removeItem(AUTH_KEYS.TOKEN);
        localStorage.removeItem(AUTH_KEYS.USER);
      }
    } catch {
      /* backend fora do ar — deixa a pessoa na tela de login normalmente,
         sem travar em uma checagem que nunca vai responder. */
    }
  })();

  function getRedirectTarget() {
    const params = new URLSearchParams(window.location.search);
    const target = params.get('redirect');
    /* Só aceita nomes de arquivo .html simples, sem barras ou protocolo —
       evita que um parâmetro malicioso na URL (?redirect=https://...)
       redirecione para fora do app. */
    if (target && /^[a-z0-9_-]+\.html$/i.test(target)) return target;
    return 'index.html';
  }

  function showError(message) {
    errorEl.textContent = message;
    errorEl.classList.add('visible');
  }

  function hideError() {
    errorEl.classList.remove('visible');
  }

  function setLoading(loading) {
    submitBtn.disabled = loading;
    submitBtn.textContent = loading ? (recoveryMode ? 'Atualizando…' : 'Entrando…') : (recoveryMode ? 'Atualizar senha' : 'Entrar');
  }

  function signInErrorMessage(error) {
    if (error?.status === 429 || error?.code === 'over_request_rate_limit') {
      return 'Muitas tentativas. Aguarde um momento e tente novamente.';
    }
    if (error?.status >= 500 || !error?.status) {
      return 'O serviço de autenticação está indisponível. Verifique sua conexão e tente novamente.';
    }
    if (error?.code === 'invalid_credentials') return 'E-mail ou senha incorretos.';
    return 'Não foi possível entrar. Verifique seus dados e tente novamente.';
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (submitting) return;
    hideError();

    const email = emailEl.value.trim();
    const password = passEl.value;
    if (recoveryMode) {
      if (password.length < 8) { showError('Use uma nova senha com pelo menos 8 caracteres.'); return; }
      submitting = true;
      setLoading(true);
      try {
        const supabase = await supabaseClient();
        const { error } = await supabase.auth.updateUser({ password });
        if (error) throw error;
        await ensureSupabaseWorkspace();
        window.location.href = getRedirectTarget();
      } catch (error) {
        showError(error.message || 'Não foi possível atualizar a senha. Solicite um novo link.');
      } finally { submitting = false; setLoading(false); }
      return;
    }
    if (!email || !password) {
      showError('Preencha e-mail e senha.');
      return;
    }

    submitting = true;
    setLoading(true);
    try {
      const supabase = await supabaseClient();
      if (supabase) {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) { showError(signInErrorMessage(error)); return; }
        await ensureSupabaseWorkspace();
        window.location.href = getRedirectTarget();
        return;
      }
      const resp = await fetch(`${API_BASE}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const data = await resp.json().catch(() => ({}));

      if (!resp.ok) {
        showError(data.error || 'Não foi possível entrar. Tente novamente.');
        return;
      }

      localStorage.setItem(AUTH_KEYS.TOKEN, data.token);
      localStorage.setItem(AUTH_KEYS.USER, JSON.stringify(data.user));
      window.location.href = getRedirectTarget();
    } catch (err) {
      /* Backend fora do ar / rede indisponível — mensagem distinta de
         "credenciais erradas" para não confundir o usuário sobre a causa. */
      showError(window.IbexSupabase?.enabled
        ? 'Não foi possível conectar ao serviço de autenticação. Verifique sua conexão e tente novamente.'
        : 'Não foi possível conectar ao servidor. Verifique se o backend está rodando.');
    } finally {
      submitting = false;
      setLoading(false);
    }
  });

  fillDemoBtn?.addEventListener('click', () => {
    emailEl.value = 'demo@example.invalid';
    passEl.value = 'demo123';
    emailEl.focus();
  });

  resetPasswordBtn?.addEventListener('click', async () => {
    const email = emailEl.value.trim();
    if (!email) { showError('Informe seu e-mail para redefinir a senha.'); emailEl.focus(); return; }
    try {
      const supabase = await supabaseClient();
      if (!supabase) { showError('A redefinição de senha requer a configuração do Supabase.'); return; }
      const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${location.origin}${location.pathname}` });
      if (error) throw error;
      showError('Se existir uma conta para este e-mail, enviaremos as instruções de redefinição.');
    } catch { showError('Não foi possível solicitar a redefinição agora. Tente novamente.'); }
  });

  signUpBtn?.addEventListener('click', async () => {
    const email = emailEl.value.trim();
    const password = passEl.value;
    if (!email || !password) { showError('Informe e-mail e senha para criar a conta.'); return; }
    try {
      const supabase = await supabaseClient();
      if (!supabase) { showError('O cadastro requer a configuração do Supabase.'); return; }
      const invite = new URLSearchParams(window.location.search).get('invite');
      const callback = `${location.origin}${location.pathname}${invite ? `?invite=${encodeURIComponent(invite)}` : ''}`;
      const { error } = await supabase.auth.signUp({ email, password, options: { emailRedirectTo: callback } });
      if (error) throw error;
      showError('Conta criada. Confira seu e-mail para confirmar o acesso.');
    } catch (error) { showError(error.message || 'Não foi possível criar a conta.'); }
  });

  supabaseClient().then(supabase => {
    supabase?.auth.onAuthStateChange(event => {
      if (event === 'PASSWORD_RECOVERY') activateRecoveryMode();
    });
  }).catch(() => {});
})();
