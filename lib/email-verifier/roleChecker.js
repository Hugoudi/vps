'use strict';

const ROLE_ADDRESSES = new Set([
  'admin',
  'noreply',
  'no-reply',
  'support',
  'info',
  'help',
  'contact',
  'sales',
  'billing',
  'abuse',
  'postmaster',
  'webmaster',
  'hostmaster',
  'root',
  'mailer-daemon',
  'marketing',
  'newsletter',
  'notification',
  'notifications',
  'donotreply',
  'do-not-reply',
  'bounce',
  'bounces',
  'security',
  'privacy',
  'legal',
  'press',
  'media',
  'feedback',
  'careers',
  'jobs',
  'hr',
  'it',
  'devnull',
  'noemail',
]);

/**
 * Check whether the local part of an email is a known role-based address.
 * @param {string} local - The local part (before @)
 * @returns {boolean}
 */
function isRoleBased(local) {
  return ROLE_ADDRESSES.has(local.toLowerCase());
}

module.exports = { isRoleBased };
