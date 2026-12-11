'use strict';

const { checkSyntax } = require('./syntaxChecker');
const { lookupMx } = require('./mxLookup');
const { isDisposable } = require('./disposableChecker');
const { isRoleBased } = require('./roleChecker');
const { suggestTypoFix } = require('./typoSuggester');
const { smtpPing, isCatchAll } = require('./smtpPing');
const { calculateScore, deriveReason } = require('./scoreCalculator');
const { verificationResult } = require('./responseFormatter');

/**
 * Run the full verification pipeline for a single email address.
 * Each step only runs if the previous one passed (fail-fast).
 *
 * @param {string} email
 * @returns {Promise<object>} - Formatted verification result
 */
async function verifyEmail(email) {
  const startedAt = Date.now();

  const checks = {
    syntax: false,
    mx_found: false,
    mx_host: null,
    disposable: false,
    role_based: false,
    catch_all: false,
    smtp_connectable: false,
    mailbox_exists: 'unknown',
  };

  // ── 1. Syntax check ──────────────────────────────────────────────────────
  const syntax = checkSyntax(email);
  if (!syntax.valid) {
    return verificationResult({
      email,
      valid: false,
      score: 0,
      reason: 'invalid_syntax',
      suggestion: null,
      checks,
      processingTimeMs: Date.now() - startedAt,
    });
  }
  checks.syntax = true;
  const { local, domain } = syntax;

  // ── 2. MX record lookup ───────────────────────────────────────────────────
  const mx = await lookupMx(domain);
  if (!mx.found) {
    return verificationResult({
      email,
      valid: false,
      score: 0,
      reason: 'no_mx_records',
      suggestion: suggestTypoFix(local, domain),
      checks,
      processingTimeMs: Date.now() - startedAt,
    });
  }
  checks.mx_found = true;
  checks.mx_host = mx.host;

  // ── 3. Disposable email check ─────────────────────────────────────────────
  checks.disposable = isDisposable(domain);

  // ── 4. Role-based address check ───────────────────────────────────────────
  checks.role_based = isRoleBased(local);

  // ── 5. Typo suggestion ────────────────────────────────────────────────────
  const suggestion = suggestTypoFix(local, domain);

  // ── 6. SMTP mailbox ping ──────────────────────────────────────────────────
  try {
    // First, check for catch-all
    const catchAll = await isCatchAll(mx.host, domain);
    checks.catch_all = catchAll;

    if (!catchAll) {
      const smtp = await smtpPing(mx.host, email);
      checks.smtp_connectable = smtp.connectable;
      checks.mailbox_exists = smtp.mailboxExists;
    } else {
      // For catch-all domains we can still determine SMTP connectivity
      checks.smtp_connectable = true;
      checks.mailbox_exists = 'unknown';
    }
  } catch (_) {
    checks.smtp_connectable = false;
    checks.mailbox_exists = 'unknown';
  }

  // ── 7. Score ──────────────────────────────────────────────────────────────
  const score = calculateScore(checks);
  const reason = deriveReason(checks, {
    syntaxValid: checks.syntax,
    mxFound: checks.mx_found,
  });

  // valid = syntax ok + mx found + mailbox NOT definitively false
  const valid = checks.syntax && checks.mx_found && checks.mailbox_exists !== false;

  return verificationResult({
    email,
    valid,
    score,
    reason,
    suggestion,
    checks,
    processingTimeMs: Date.now() - startedAt,
  });
}

module.exports = { verifyEmail };
