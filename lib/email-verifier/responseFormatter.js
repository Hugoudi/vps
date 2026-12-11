'use strict';

/**
 * Build a standardised success response.
 * @param {object} data
 * @param {number} [statusCode=200]
 */
function success(data, statusCode = 200) {
  return { statusCode, body: data };
}

/**
 * Build a standardised error response.
 * @param {string} code   - Machine-readable error code (e.g. "RATE_LIMITED")
 * @param {string} message
 * @param {number} status - HTTP status code
 */
function error(code, message, status) {
  return {
    statusCode: status,
    body: { error: true, code, message, status },
  };
}

/**
 * Build the canonical verification result object.
 */
function verificationResult({
  email,
  valid,
  score,
  reason,
  suggestion = null,
  checks,
  processingTimeMs,
}) {
  return {
    email,
    valid,
    score,
    reason,
    suggestion,
    checks: {
      syntax: checks.syntax ?? false,
      mx_found: checks.mx_found ?? false,
      mx_host: checks.mx_host ?? null,
      disposable: checks.disposable ?? false,
      role_based: checks.role_based ?? false,
      catch_all: checks.catch_all ?? false,
      smtp_connectable: checks.smtp_connectable ?? false,
      mailbox_exists: String(checks.mailbox_exists ?? 'unknown'),
    },
    processing_time_ms: processingTimeMs,
  };
}

module.exports = { success, error, verificationResult };
