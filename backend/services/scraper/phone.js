'use strict';

function normalizePhone(value) {
  const phone = String(value || '').replace(/[\uE000-\uF8FF]/g, '').trim();
  let digits = phone.replace(/\D/g, '');
  if ((digits.length === 12 || digits.length === 13) && digits.startsWith('55')) digits = digits.slice(2);
  const ddd = digits.slice(0, 2);
  const validDdd = /^[1-9][1-9]$/.test(ddd);
  const isMobile = validDdd && /^9\d{8}$/.test(digits.slice(2)) && digits.length === 11;
  const isFixed = validDdd && /^[2-5]\d{7}$/.test(digits.slice(2)) && digits.length === 10;
  return { phone, phoneE164: isMobile || isFixed ? `+55${digits}` : '', isMobile: isMobile ? true : isFixed ? false : null };
}

module.exports = { normalizePhone };
