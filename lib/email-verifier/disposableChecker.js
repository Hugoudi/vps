'use strict';

const { DISPOSABLE_DOMAINS } = require('./disposableDomains');

// Load into a Set once at startup for O(1) lookups
const disposableSet = new Set(DISPOSABLE_DOMAINS);

/**
 * Strip the first subdomain label if present and return the root domain.
 * e.g. "mail.mailinator.com" -> "mailinator.com"
 */
function rootDomain(domain) {
  const parts = domain.split('.');
  if (parts.length > 2) {
    return parts.slice(parts.length - 2).join('.');
  }
  return domain;
}

/**
 * Check whether a domain belongs to a known disposable-email provider.
 * @param {string} domain
 * @returns {boolean}
 */
function isDisposable(domain) {
  const d = domain.toLowerCase();
  return disposableSet.has(d) || disposableSet.has(rootDomain(d));
}

module.exports = { isDisposable };
