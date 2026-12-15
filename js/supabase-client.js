/**
 * IBEX CRM — adaptador Supabase.
 *
 * O arquivo só é ativado depois de configurar `window.IBEX_SUPABASE_CONFIG`
 * abaixo. A chave pública anon é segura para o navegador; nunca coloque uma
 * service_role key neste arquivo.
 */
'use strict';

window.IBEX_SUPABASE_CONFIG = window.IBEX_SUPABASE_CONFIG || {
  // Chave pública (publishable): pode ficar no navegador porque RLS protege os dados.
  url: '',
  anonKey: '',
  /* P0: mantenha falso até publicar o executor completo e validar o cron. */
  automationEngineEnabled: false,
};

window.IbexSupabase = (() => {
  const config = window.IBEX_SUPABASE_CONFIG;
  const enabled = Boolean(config.url && config.anonKey);
  let client = null;
  let workspaceResolver = null;
  let observedAuthUserId = null;
  let contextRevision = 0;
  const ACTIVE_TEAM_KEY_PREFIX = 'ibex_active_team_v1_';

  function activeTeamKey(userId) {
    return `${ACTIVE_TEAM_KEY_PREFIX}${userId}`;
  }

  function readActiveTeamId(userId) {
    try { return localStorage.getItem(activeTeamKey(userId)); } catch { return null; }
  }

  function rememberActiveTeam(userId, teamId) {
    try {
      if (teamId) localStorage.setItem(activeTeamKey(userId), teamId);
      else localStorage.removeItem(activeTeamKey(userId));
    } catch {}
  }

  function invalidateWorkspaceContext({ userId = null } = {}) {
    contextRevision++;
    workspaceResolver?.invalidate(userId);
  }

  function syncObservedAuthUser(nextUserId) {
    if (observedAuthUserId && observedAuthUserId !== nextUserId) {
      invalidateWorkspaceContext({ userId: observedAuthUserId });
      document.dispatchEvent(new CustomEvent('ibex:auth-user-changed', { detail: { userId: nextUserId || null } }));
    }
    observedAuthUserId = nextUserId || null;
  }

  const ready = enabled
    ? import('https://esm.sh/@supabase/supabase-js@2')
      .then(({ createClient }) => {
        client = createClient(config.url, config.anonKey, {
          auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
        });
        client.auth.onAuthStateChange((event, session) => {
          const nextUserId = session?.user?.id || null;
          syncObservedAuthUser(nextUserId);
        });
        return client;
      })
    : Promise.resolve(null);

  async function getClient() {
    const result = await ready;
    if (!result) throw new Error('Supabase não configurado. Preencha url e anonKey em js/supabase-client.js.');
    return result;
  }

  async function getSession() {
    const db = await getClient();
    const { data, error } = await db.auth.getSession();
    if (error) throw error;
    syncObservedAuthUser(data.session?.user?.id || null);
    return data.session;
  }

  async function loadWorkspaceContext({ user }) {
    const db = await getClient();
    const { data: profile, error: profileError } = await db
      .from('profiles').select('id, full_name, avatar_url, is_platform_admin').eq('id', user.id).single();
    if (profileError) throw profileError;
    const { data: memberships, error: memberError } = await db
      .from('team_members')
      .select('team_id, role, joined_at, teams(id, name, slug)')
      .eq('user_id', user.id)
      .eq('status', 'active')
      .order('joined_at', { ascending: true });
    if (memberError) throw memberError;
    const preferredTeamId = readActiveTeamId(user.id);
    const membership = memberships?.find(item => item.team_id === preferredTeamId) || memberships?.[0] || null;
    if (membership) rememberActiveTeam(user.id, membership.team_id);
    else rememberActiveTeam(user.id, null);
    return { user, profile, membership, memberships: memberships || [] };
  }

  async function acceptInvitationForUser({ user, invitationToken }) {
    const db = await getClient();
    const { data, error } = await db.rpc('accept_team_invitation', { p_token: invitationToken });
    if (error) throw error;
    if (data) rememberActiveTeam(user.id, data);
    return data;
  }

  async function createTeamForUser({ user, name, slug }) {
    const db = await getClient();
    const { data, error } = await db.rpc('create_team', { p_name: name.trim(), p_slug: slug.trim().toLowerCase() });
    if (error) throw error;
    const createdTeam = Array.isArray(data) ? data[0] : data;
    if (createdTeam?.id) rememberActiveTeam(user.id, createdTeam.id);
    return data;
  }

  async function createDefaultWorkspaceForUser({ user, context }) {
    const seed = context?.profile?.full_name || user.email?.split('@')[0] || 'Minha equipe';
    const base = seed.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
      .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'equipe';
    return createTeamForUser({
      user,
      name: `${seed} — Workspace`,
      slug: `${base}-${user.id.slice(0, 8)}`,
    });
  }

  function getWorkspaceResolver() {
    if (workspaceResolver) return workspaceResolver;
    const createWorkspaceResolver = window.IbexWorkspaceContext?.createWorkspaceResolver;
    if (!createWorkspaceResolver) throw new Error('Inicialização do contexto de workspace indisponível. Atualize a página e tente novamente.');
    workspaceResolver = createWorkspaceResolver({
      readContext: loadWorkspaceContext,
      acceptInvitation: acceptInvitationForUser,
      createWorkspace: createDefaultWorkspaceForUser,
    });
    return workspaceResolver;
  }

  async function resolveWorkspaceContext({ ensureWorkspace = false, invitationToken = null } = {}) {
    const session = await getSession();
    if (!session?.user) return null;
    const revision = contextRevision;
    const context = await getWorkspaceResolver().resolve({ user: session.user, ensureWorkspace, invitationToken });
    if (revision !== contextRevision || observedAuthUserId !== session.user.id) {
      throw new Error('O contexto da equipe ou sessão mudou. Tente novamente.');
    }
    return context;
  }

  async function getCurrentContext() {
    return resolveWorkspaceContext();
  }

  async function setActiveTeam(teamId) {
    const context = await getCurrentContext();
    if (!context?.user) throw new Error('Sessão não encontrada.');
    const membership = context.memberships.find(item => item.team_id === teamId);
    if (!membership) throw new Error('Você não pertence a esta equipe.');
    rememberActiveTeam(context.user.id, teamId);
    invalidateWorkspaceContext({ userId: context.user.id });
    document.dispatchEvent(new CustomEvent('ibex:active-team-changed', { detail: { teamId, userId: context.user.id } }));
    return { ...context, membership };
  }

  async function requirePermission(permission, teamId) {
    const db = await getClient();
    const { data, error } = await db.rpc('has_team_permission', { p_team_id: teamId, p_permission: permission });
    if (error) throw error;
    if (!data) throw new Error('Você não tem permissão para esta ação.');
    return true;
  }

  async function inviteMember({ teamId, email, role = 'member', fullName = '', jobTitle = '', department = 'sales', phone = '', monthlyQuota = 0, admissionDate = null }) {
    const db = await getClient();
    await requirePermission('team.members.invite', teamId);
    const { data, error } = await db.rpc('create_team_invitation_v2', {
      p_team_id: teamId,
      p_email: email.trim().toLowerCase(),
      p_role: role,
      p_full_name: fullName.trim() || null,
      p_job_title: jobTitle.trim() || null,
      p_department: department || 'sales',
      p_phone: phone.trim() || null,
      p_monthly_quota: Number(monthlyQuota) || 0,
      p_admission_date: admissionDate || null,
    });
    if (error) throw error;
    return data;
  }

  async function createTeam({ name, slug }) {
    const session = await getSession();
    if (!session?.user) throw new Error('Sessão não encontrada. Entre novamente para criar uma equipe.');
    const data = await createTeamForUser({ user: session.user, name, slug });
    invalidateWorkspaceContext({ userId: session.user.id });
    const team = Array.isArray(data) ? data[0] : data;
    if (team?.id) document.dispatchEvent(new CustomEvent('ibex:active-team-changed', { detail: { teamId: team.id, userId: session.user.id } }));
    return data;
  }

  async function ensureWorkspace({ invitationToken = null } = {}) {
    return resolveWorkspaceContext({ ensureWorkspace: true, invitationToken });
  }

  async function acceptInvitation(token) {
    const session = await getSession();
    if (!session?.user) throw new Error('Sessão não encontrada. Entre novamente para aceitar o convite.');
    const teamId = await acceptInvitationForUser({ user: session.user, invitationToken: token });
    invalidateWorkspaceContext({ userId: session.user.id });
    if (teamId) document.dispatchEvent(new CustomEvent('ibex:active-team-changed', { detail: { teamId, userId: session.user.id } }));
    return teamId;
  }

  async function getTeamMembers(teamId, { includeInactive = false } = {}) {
    const db = await getClient();
    const { data, error } = await db.rpc('get_team_roster', { p_team_id: teamId });
    if (error) throw error;
    return (data || []).filter(m => includeInactive || m.status === 'active').map(m => ({
      id: m.user_id,
      name: m.full_name || 'Colaborador',
      email: m.email || '',
      avatarUrl: m.avatar_url,
      accessRole: m.role,
      role: m.job_title || ({ admin:'Administrador', manager:'Gerente', member:'Membro' }[m.role] || 'Membro'),
      status: m.status,
      joinedAt: m.joined_at,
      department: m.department || 'sales',
      phone: m.phone || '',
      quota: Number(m.monthly_quota || 0),
      admissionDate: m.admission_date || '',
    }));
  }

  async function getTeamInvitations(teamId) {
    const db = await getClient();
    const { data, error } = await db.rpc('get_team_pending_invitations', { p_team_id: teamId });
    if (error) throw error;
    return data || [];
  }

  async function updateTeamMember({ teamId, userId, role = null, status = null, jobTitle = null, department = null, phone = null, monthlyQuota = null, admissionDate = null }) {
    const db = await getClient();
    const { error } = await db.rpc('update_team_member', {
      p_team_id: teamId,
      p_user_id: userId,
      p_role: role,
      p_status: status,
      p_job_title: jobTitle,
      p_department: department,
      p_phone: phone,
      p_monthly_quota: monthlyQuota,
      p_admission_date: admissionDate,
    });
    if (error) throw error;
    return true;
  }

  async function getTeamRolePermissions(teamId) {
    const db = await getClient();
    const { data, error } = await db.rpc('get_team_role_permissions', { p_team_id: teamId });
    if (error) throw error;
    return data || [];
  }

  async function setTeamRolePermission({ teamId, role, permission, enabled: permissionEnabled }) {
    const db = await getClient();
    const { error } = await db.rpc('set_team_role_permission', {
      p_team_id: teamId,
      p_role: role,
      p_permission: permission,
      p_enabled: Boolean(permissionEnabled),
    });
    if (error) throw error;
    return true;
  }

  async function getAdminOverview(teamId) {
    const db = await getClient();
    const { data, error } = await db.rpc('get_team_admin_overview', { p_team_id: teamId });
    if (error) throw error;
    return data || {};
  }

  async function getAuditLogs(teamId, { limit = 100, action = null } = {}) {
    const db = await getClient();
    let query = db.from('audit_logs')
      .select('id,actor_id,action,entity_type,entity_id,metadata,created_at')
      .eq('team_id', teamId)
      .order('created_at', { ascending: false })
      .limit(Math.max(1, Math.min(Number(limit) || 100, 250)));
    if (action) query = query.eq('action', action);
    const { data, error } = await query;
    if (error) throw error;
    return data || [];
  }

  async function getSettingsProfile(teamId) {
    const db = await getClient();
    const context = await getCurrentContext();
    const [{ data: profile, error: profileError }, { data: membership, error: memberError }] = await Promise.all([
      db.from('profiles').select('full_name,phone,bio,linkedin_url').eq('id', context.user.id).single(),
      db.from('team_members').select('job_title,department').eq('team_id', teamId).eq('user_id', context.user.id).single(),
    ]);
    if (profileError) throw profileError;
    if (memberError) throw memberError;
    return { ...profile, ...membership, email: context.user.email };
  }

  async function updateSettingsProfile({ teamId, fullName, phone = '', bio = '', linkedinUrl = '', jobTitle = '', department = '' }) {
    const db = await getClient();
    const { error } = await db.rpc('update_my_crm_profile', {
      p_team_id: teamId, p_full_name: fullName, p_phone: phone || null,
      p_bio: bio || null, p_linkedin_url: linkedinUrl || null,
      p_job_title: jobTitle || null, p_department: department || null,
    });
    if (error) throw error;
  }

  async function getWorkspaceSettings(teamId) {
    const db = await getClient();
    const [{ data: team, error: teamError }, { data: rows, error: settingsError }] = await Promise.all([
      db.from('teams').select('id,name,slug').eq('id', teamId).single(),
      db.from('team_settings').select('key,value').eq('team_id', teamId),
    ]);
    if (teamError) throw teamError;
    if (settingsError) throw settingsError;
    return { team, settings: Object.fromEntries((rows || []).map(row => [row.key, row.value])) };
  }

  async function updateWorkspaceSettings({ teamId, name, settings }) {
    const db = await getClient();
    const { error } = await db.rpc('update_workspace_settings', { p_team_id: teamId, p_name: name, p_settings: settings });
    if (error) throw error;
  }

  async function getUserPreferences() {
    const db = await getClient();
    const context = await getCurrentContext();
    const { data, error } = await db.from('user_preferences').select('key,value').eq('user_id', context.user.id);
    if (error) throw error;
    return Object.fromEntries((data || []).map(row => [row.key, row.value]));
  }

  async function setUserPreference(key, value) {
    const db = await getClient();
    const context = await getCurrentContext();
    const { error } = await db.from('user_preferences').upsert({ user_id: context.user.id, key, value }, { onConflict: 'user_id,key' });
    if (error) throw error;
  }

  async function purgeTeamData(teamId, scope = 'sales') {
    const db = await getClient();
    const { data, error } = await db.rpc('purge_team_crm_data', { p_team_id: teamId, p_scope: scope });
    if (error) throw error;
    return data;
  }

  async function getNotifications() {
    const scope = await getCurrentContext();
    if (!scope?.membership?.team_id || !scope.user?.id) return [];
    const revision = contextRevision;
    const db = await getClient();
    const { data, error } = await db.from('notifications').select('*')
      .eq('team_id',scope.membership.team_id).eq('recipient_id',scope.user.id)
      .order('created_at', { ascending: false }).limit(40);
    if (revision !== contextRevision) return [];
    if (error) throw error;
    return data;
  }

  async function markNotificationRead(id) {
    const scope = await getCurrentContext();
    if (!scope?.membership?.team_id || !scope.user?.id) throw new Error('Equipe indisponível.');
    const db = await getClient();
    let query = db.from('notifications').update({ read_at: new Date().toISOString() })
      .eq('team_id',scope.membership.team_id).eq('recipient_id',scope.user.id);
    if (Array.isArray(id) && !id.length) return;
    query = Array.isArray(id) ? query.in('id',id) : query.eq('id',id);
    const { data, error } = await query.select('id');
    if (error) throw error;
    if (!data?.length) throw new Error('Notificação indisponível.');
  }

  async function getChatMessages(teamId, recipientId = null) {
    const db = await getClient();
    let query = db.from('chat_messages').select('*').eq('team_id', teamId).order('created_at', { ascending: true }).limit(100);
    if (recipientId) query = query.or(`and(sender_id.eq.${recipientId},recipient_id.eq.${(await getCurrentContext()).user.id}),and(sender_id.eq.${(await getCurrentContext()).user.id},recipient_id.eq.${recipientId})`);
    else query = query.is('recipient_id', null);
    const { data, error } = await query;
    if (error) throw error;
    return data;
  }

  async function sendChatMessage({ teamId, content, recipientId = null }) {
    const db = await getClient();
    const { data, error } = await db.rpc('send_chat_message', { p_team_id: teamId, p_content: content, p_recipient_id: recipientId });
    if (error) throw error;
    return data;
  }

  async function transferLead({ leadId, closerId, notes, recordingUrl, stage = 'qualified' }) {
    const db = await getClient();
    const { data, error } = await db.rpc('transfer_lead', { p_lead_id: leadId, p_to_user_id: closerId, p_notes: notes || '', p_recording_url: recordingUrl || null, p_new_stage: stage });
    if (error) throw error;
    return data;
  }

  async function getLeadTransfers(leadId) {
    const db = await getClient();
    const { data, error } = await db.from('lead_transfers').select('*').eq('lead_id', leadId).order('created_at', { ascending: false });
    if (error) throw error;
    return data;
  }

  async function getAutomationExecutionLogs(automationId) {
    const db = await getClient();
    const context = await resolveWorkspaceContext({ ensureWorkspace:false });
    const teamId = context?.membership?.team_id;
    if (!teamId) throw new Error('Selecione uma equipe.');
    const { data, error } = await db.from('automation_execution_logs').select('*').eq('team_id',teamId).eq('automation_id', automationId).order('started_at', { ascending: false }).limit(100);
    const current = await resolveWorkspaceContext({ ensureWorkspace:false });
    if (teamId !== current?.membership?.team_id || context.user?.id !== current?.user?.id) return [];
    if (error) throw error;
    return data;
  }

  async function logAutomationExecution({ automationId, leadId = null, nodeId = null, status = 'pending', message = null, payload = {} }) {
    const db = await getClient();
    const { data, error } = await db.rpc('log_automation_execution', { p_automation_id: automationId, p_lead_id: leadId, p_node_id: nodeId, p_status: status, p_message: message, p_payload: payload });
    if (error) throw error;
    return data;
  }

  /** Persiste um delay no Supabase; a retomada é responsabilidade do worker
      agendado, portanto não depende de o navegador permanecer aberto. */
  async function enqueueAutomationDelay({ automationId, leadId = null, nodeId, resumeAt, payload = {} }) {
    const db = await getClient();
    const { data, error } = await db.rpc('enqueue_automation_delay', {
      p_automation_id: automationId, p_lead_id: leadId, p_node_id: nodeId,
      p_resume_at: resumeAt, p_payload: payload,
    });
    if (error) throw error;
    return data;
  }

  async function lookupCnpj(cnpj, { provider = 'cnpja' } = {}) {
    const normalizedCnpj = String(cnpj || '').replace(/\D/g, '');
    if (normalizedCnpj.length !== 14) throw new Error('CNPJ deve conter 14 dígitos.');
    if (!['cnpja', 'puxaapenas'].includes(provider)) throw new Error('Provedor de consulta inválido.');

    /* Cache de sessão evita repetir consultas durante cadastro/edição do
       mesmo Lead. Dados cadastrais são públicos e expiram em 24 horas. */
    const cacheKey = `ibex_cnpj_v2_${provider}_${normalizedCnpj}`;
    try {
      const cached = JSON.parse(sessionStorage.getItem(cacheKey) || 'null');
      if (cached?.expiresAt > Date.now() && cached?.value) return cached.value;
    } catch {}

    let result = null;
    try {
      const db = await getClient();
      const { data, error } = await db.functions.invoke('company-lookup', { body: { cnpj: normalizedCnpj, provider } });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      result = data;
    } catch (edgeFunctionError) {
      if (provider === 'puxaapenas') {
        let details = null;
        try {
          details = await edgeFunctionError?.context?.json?.();
        } catch {}
        if (details?.error) throw new Error(details.error);
        if (edgeFunctionError instanceof Error && edgeFunctionError.message && !/non-2xx status code/i.test(edgeFunctionError.message)) {
          throw edgeFunctionError;
        }
        throw new Error('Consulta CNPJ v2 indisponível. Verifique a configuração do servidor.');
      }
      /* Fallback operacional: permite usar o CRM local antes do primeiro
         deploy da Edge Function sem expor a chave comercial. O endpoint
         público aceita CORS, possui limite próprio e não recebe secrets. */
      let response;
      try {
        response = await fetch(`https://open.cnpja.com/office/${normalizedCnpj}`, {
          headers: { Accept: 'application/json' },
          signal: AbortSignal.timeout ? AbortSignal.timeout(8000) : undefined,
        });
      } catch {
        throw new Error('Não foi possível conectar à consulta de CNPJ. Tente novamente.');
      }
      if (response.status === 404) throw new Error('CNPJ não encontrado.');
      if (response.status === 429) throw new Error('Limite temporário de consultas atingido. Aguarde um minuto.');
      if (!response.ok) throw new Error('Consulta de CNPJ temporariamente indisponível.');
      const raw = await response.json();
      const address = raw?.address || {};
      const street = [address.street, address.number].filter(Boolean).join(', ');
      const location = [address.district, address.city, address.state].filter(Boolean).join(' - ');
      const zip = address.zip ? `CEP ${address.zip}` : '';
      const phone = raw?.phones?.[0];
      const registrationStatus = raw?.status?.text || raw?.status?.name || '';
      result = {
        cnpj: normalizedCnpj,
        tradeName: raw?.alias || '',
        legalName: raw?.company?.name || '',
        address: [street, location, zip].filter(Boolean).join(', '),
        phone: phone?.number ? `${phone.area ? `(${phone.area}) ` : ''}${phone.number}` : '',
        status: registrationStatus,
        active: /^ativa$/i.test(registrationStatus),
        updatedAt: raw?.updated || null,
        founded: raw?.founded || null,
        headOffice: typeof raw?.head === 'boolean' ? raw.head : null,
        statusDate: raw?.statusDate || null,
        statusReason: raw?.reason?.text || '',
        legalNature: raw?.company?.nature?.text || '',
        companySize: raw?.company?.size?.text || raw?.company?.size?.acronym || '',
        equity: Number(raw?.company?.equity || 0),
        simplesOptant: raw?.company?.simples?.optant === true,
        simeiOptant: raw?.company?.simei?.optant === true,
        email: raw?.emails?.[0]?.address || '',
        emails: (raw?.emails || []).map(item => item?.address).filter(Boolean),
        phones: (raw?.phones || []).map(item => item?.number ? `${item.area ? `(${item.area}) ` : ''}${item.number}` : '').filter(Boolean),
        mainActivity: raw?.mainActivity ? { code: String(raw.mainActivity.id || ''), text: raw.mainActivity.text || '' } : null,
        sideActivities: (raw?.sideActivities || []).map(item => ({ code: String(item?.id || ''), text: item?.text || '' })),
        members: (raw?.company?.members || []).map(item => ({
          name: item?.person?.name || '', role: item?.role?.text || '', since: item?.since || null,
        })).filter(item => item.name),
        source: 'cnpja-public-fallback',
      };
      console.warn('[IbexSupabase] Edge Function company-lookup indisponível; usando fallback público.', edgeFunctionError?.message || 'erro desconhecido');
    }

    try { sessionStorage.setItem(cacheKey, JSON.stringify({ value: result, expiresAt: Date.now() + 86400000 })); } catch {}
    return result;
  }

  async function sendFollowUpEmail(payload) {
    const db = await getClient();
    const { data, error } = await db.functions.invoke('send-followup', { body: payload });
    if (error) throw new Error(data?.error || error.message || 'Falha ao enviar follow-up.');
    if (data?.error) throw new Error(data.error);
    return data;
  }

  // Load only after the authenticated app bootstrap; telemetry never blocks it.
  document.addEventListener?.('ibex:ready', () => {
    if (!enabled) return;
    import('./access-audit.js').then(() => window.IbexAccessAudit?.record()).catch(() => {});
  }, { once: true });

  return { enabled, ready, getClient, getSession, getCurrentContext, resolveWorkspaceContext, invalidateWorkspaceContext, setActiveTeam, ensureWorkspace, requirePermission, inviteMember, createTeam, acceptInvitation, getTeamMembers, getTeamInvitations, updateTeamMember, getTeamRolePermissions, setTeamRolePermission, getAdminOverview, getAuditLogs, getSettingsProfile, updateSettingsProfile, getWorkspaceSettings, updateWorkspaceSettings, getUserPreferences, setUserPreference, purgeTeamData, getNotifications, markNotificationRead, getChatMessages, sendChatMessage, transferLead, getLeadTransfers, getAutomationExecutionLogs, logAutomationExecution, enqueueAutomationDelay, lookupCnpj, sendFollowUpEmail };
})();
