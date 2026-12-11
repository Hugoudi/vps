'use strict';

const TOP_PROVIDERS = [
  'gmail.com',
  'yahoo.com',
  'outlook.com',
  'hotmail.com',
  'icloud.com',
  'protonmail.com',
  'live.com',
  'msn.com',
  'me.com',
  'aol.com',
  'ymail.com',
  'mail.com',
  'zoho.com',
  'fastmail.com',
  'gmx.com',
  'rediffmail.com',
  'yandex.com',
  'tutanota.com',
  'pm.me',
  'hey.com',
  'proton.me',
  'gmx.net',
  'gmx.de',
  'web.de',
  'mail.ru',
  'inbox.com',
  'yahoo.co.uk',
  'yahoo.co.in',
  'hotmail.co.uk',
  'outlook.co.uk',
];

/**
 * Compute the Levenshtein edit distance between two strings.
 */
function levenshtein(a, b) {
  const m = a.length;
  const n = b.length;
  // Use a single row rolling approach to save memory
  const dp = Array.from({ length: n + 1 }, (_, i) => i);

  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const temp = dp[j];
      if (a[i - 1] === b[j - 1]) {
        dp[j] = prev;
      } else {
        dp[j] = 1 + Math.min(prev, dp[j], dp[j - 1]);
      }
      prev = temp;
    }
  }
  return dp[n];
}

/**
 * Suggest a correction if the domain looks like a typo of a well-known provider.
 * @param {string} local   - local part of the email
 * @param {string} domain  - domain of the email
 * @returns {string|null}  - full suggested email, or null
 */
function suggestTypoFix(local, domain) {
  const d = domain.toLowerCase();

  // Skip if already an exact match
  if (TOP_PROVIDERS.includes(d)) {
    return null;
  }

  let bestDist = Infinity;
  let bestProvider = null;

  for (const provider of TOP_PROVIDERS) {
    const dist = levenshtein(d, provider);
    if (dist < bestDist) {
      bestDist = dist;
      bestProvider = provider;
    }
  }

  if (bestDist <= 2 && bestProvider !== null) {
    return `${local}@${bestProvider}`;
  }

  return null;
}

module.exports = { suggestTypoFix };
