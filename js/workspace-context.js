'use strict';

(function exposeWorkspaceContext(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.IbexWorkspaceContext = api;
})(typeof window !== 'undefined' ? window : globalThis, () => {
  function createCoordinator() {
    const pending = new Map();

    function entryKey(userId, key) {
      if (!userId) throw new Error('Usuário é obrigatório para resolver o workspace.');
      if (!key) throw new Error('Opções de resolução são obrigatórias.');
      return `${userId}::${key}`;
    }

    function run({ userId, key, resolve }) {
      if (typeof resolve !== 'function') throw new Error('Resolver de workspace inválido.');
      const id = entryKey(userId, key);
      if (pending.has(id)) return pending.get(id);

      const operation = Promise.resolve()
        .then(resolve)
        .finally(() => { if (pending.get(id) === operation) pending.delete(id); });

      pending.set(id, operation);
      return operation;
    }

    function invalidate(userId = null, exceptKey = null) {
      const prefix = userId ? `${userId}::` : '';
      const protectedEntry = userId && exceptKey ? entryKey(userId, exceptKey) : null;
      for (const id of pending.keys()) {
        if ((!prefix || id.startsWith(prefix)) && id !== protectedEntry) pending.delete(id);
      }
    }

    return { run, invalidate };
  }

  function createWorkspaceResolver({
    coordinator = createCoordinator(),
    readContext,
    acceptInvitation,
    createWorkspace,
  }) {
    if (typeof readContext !== 'function') throw new Error('Leitura de contexto de workspace inválida.');
    if (typeof acceptInvitation !== 'function') throw new Error('Aceite de convite de workspace inválido.');
    if (typeof createWorkspace !== 'function') throw new Error('Criação de workspace inválida.');

    function resolutionKey({ ensureWorkspace, invitationToken }) {
      return `workspace:ensure:${ensureWorkspace ? '1' : '0'}:invite:${invitationToken || ''}`;
    }

    async function resolve({ user, ensureWorkspace = false, invitationToken = null } = {}) {
      if (!user?.id) return null;
      const key = resolutionKey({ ensureWorkspace, invitationToken });
      return coordinator.run({
        userId: user.id,
        key,
        resolve: async () => {
          let acceptedTeamId = null;
          if (invitationToken) {
            acceptedTeamId = await acceptInvitation({ user, invitationToken });
            coordinator.invalidate(user.id, key);
          }

          let context = await readContext({ user });
          if (!context?.membership && ensureWorkspace) {
            await createWorkspace({ user, context });
            coordinator.invalidate(user.id, key);
            context = await readContext({ user });
          }

          if (acceptedTeamId && context?.memberships?.length) {
            const invitationMembership = context.memberships.find(item => item.team_id === acceptedTeamId);
            if (invitationMembership) context = { ...context, membership: invitationMembership };
          }
          return context;
        },
      });
    }

    return { resolve, invalidate: coordinator.invalidate };
  }

  return { createCoordinator, createWorkspaceResolver };
});
