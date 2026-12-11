'use strict';

/**
 * Calculate a deliverability score (0–100) based on verification checks.
 *
 * @param {object} checks
 * @param {boolean} checks.syntax
 * @param {boolean} checks.mx_found
 * @param {boolean} checks.disposable
 * @param {boolean} checks.role_based
 * @param {boolean} checks.catch_all
 * @param {boolean|'unknown'} checks.mailbox_exists
 * @returns {number}
 */
function calculateScore(checks) {
  if (!checks.syntax || !checks.mx_found) {
    return 0;
  }

  let score = 100;

  if (checks.disposable) {
    score -= 40;
  }

  if (checks.role_based) {
    score -= 10;
  }

  if (checks.mailbox_exists === false) {
    score -= 50;
  } else if (checks.mailbox_exists === 'unknown') {
    score -= 15;
  }

  if (checks.catch_all) {
    score -= 10;
  }

  // Clamp to [0, 100]
  return Math.max(0, Math.min(100, score));
}

/**
 * Derive a human-readable reason from the checks.
 * @param {object} checks
 * @param {object} opts
 * @param {boolean} opts.syntaxValid
 * @param {boolean} opts.mxFound
 * @returns {string}
 */
function deriveReason(checks, { syntaxValid, mxFound }) {
  if (!syntaxValid) return 'invalid_syntax';
  if (!mxFound) return 'no_mx_records';
  if (checks.mailbox_exists === false) return 'mailbox_not_found';
  if (checks.mailbox_exists === 'unknown') {
    return checks.smtp_connectable ? 'smtp_unverifiable' : 'smtp_timeout';
  }
  return 'deliverable';
}

module.exports = { calculateScore, deriveReason };
