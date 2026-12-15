'use strict';

// Shared normalization for explicit CRM contact saves; never infer a phone from a LID.
(function (root) {
  function phone(value) {
    const raw = String(value || '').trim();
    if (!raw || /[^\d\s()+.-]/.test(raw)) return null;
    let digits = raw.replace(/\D/g, '');
    if (!raw.startsWith('+') && (digits.length === 10 || digits.length === 11)) digits = '55' + digits;
    return /^[1-9]\d{6,14}$/.test(digits) ? '+' + digits : null;
  }
  function match(rows, candidate, teamId) {
    if (!teamId) return null;
    const number = phone(candidate.phone);
    const email = String(candidate.email || '').trim().toLowerCase();
    return rows.find(row => (row.team_id || row.teamId) === teamId &&
      ((number && phone(row.phone) === number) || (email && String(row.email || '').trim().toLowerCase() === email))) || null;
  }
  function validate(input) {
    const name = String(input.name || '').trim();
    const number = phone(input.phone);
    if (!name || name.length > 180) throw new Error('Informe um nome com até 180 caracteres.');
    if (!number) throw new Error('Informe um telefone válido com DDD ou código internacional.');
    if (!['contact', 'lead'].includes(input.destination)) throw new Error('Escolha Contato ou Lead.');
    const company = String(input.company || '').trim();
    const email = String(input.email || '').trim();
    if (company.length > 200 || email.length > 254 || (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) throw new Error('Revise a empresa e o e-mail informado.');
    return { name, phone: number, company, email, destination: input.destination };
  }
  const api = { phone, match, validate };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.IbexWhatsAppContacts = api;
})(typeof window === 'undefined' ? globalThis : window);
