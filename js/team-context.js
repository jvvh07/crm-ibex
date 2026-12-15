'use strict';

(function exposeTeamContext(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.IbexTeamContext = api;
})(typeof window !== 'undefined' ? window : globalThis, () => ({
  requireActiveTeamId(context) {
    const teamId = context?.membership?.team_id;
    if (!teamId) throw new Error('Selecione uma equipe ativa antes de convidar um colaborador.');
    return teamId;
  }
}));
