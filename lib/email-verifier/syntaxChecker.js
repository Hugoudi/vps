'use strict';

// RFC 5322-compliant regex (practical subset — covers >99.9% of real addresses)
const EMAIL_REGEX =
  /^(?:[a-zA-Z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-zA-Z0-9!#$%&'*+/=?^_`{|}~-]+)*|"(?:[\x01-\x08\x0b\x0c\x0e-\x1f\x21\x23-\x5b\x5d-\x7f]|\\[\x01-\x09\x0b\x0c\x0e-\x7f])*")@(?:(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]*[a-zA-Z0-9])?\.)+[a-zA-Z]{2,}|(?:\[(?:(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\.){3}(?:25[0-5]|2[0-4]\d|[01]?\d\d?|[a-zA-Z0-9-]*[a-zA-Z0-9]:(?:[\x01-\x08\x0b\x0c\x0e-\x1f\x21-\x5a\x53-\x7f]|\\[\x01-\x09\x0b\x0c\x0e-\x7f])+)\]))$/;

/**
 * Check email syntax.
 * @param {string} email
 * @returns {{ valid: boolean, local?: string, domain?: string }}
 */
function checkSyntax(email) {
  if (typeof email !== 'string' || email.length === 0) {
    return { valid: false };
  }

  // Total length
  if (email.length > 320) {
    return { valid: false };
  }

  const atIndex = email.lastIndexOf('@');
  if (atIndex === -1) {
    return { valid: false };
  }

  const local = email.slice(0, atIndex);
  const domain = email.slice(atIndex + 1);

  // Part lengths
  if (local.length === 0 || local.length > 64) {
    return { valid: false };
  }
  if (domain.length === 0 || domain.length > 255) {
    return { valid: false };
  }

  if (!EMAIL_REGEX.test(email)) {
    return { valid: false };
  }

  return { valid: true, local, domain };
}

module.exports = { checkSyntax };
