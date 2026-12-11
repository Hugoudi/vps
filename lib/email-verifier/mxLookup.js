'use strict';

const dns = require('dns').promises;

// Simple in-memory cache: domain -> { records, expiresAt }
const cache = new Map();

function getCacheTtl() {
  return parseInt(process.env.MX_CACHE_TTL_MS, 10) || 600_000; // 10 min default
}

/**
 * Look up MX records for a domain, with caching.
 * @param {string} domain
 * @returns {{ found: boolean, host?: string, records?: object[] }}
 */
async function lookupMx(domain) {
  const now = Date.now();

  // Check cache
  const cached = cache.get(domain);
  if (cached && cached.expiresAt > now) {
    return cached.result;
  }

  try {
    const records = await dns.resolveMx(domain);

    if (!records || records.length === 0) {
      const result = { found: false };
      cache.set(domain, { result, expiresAt: now + getCacheTtl() });
      return result;
    }

    // Sort by priority (lower = higher priority)
    records.sort((a, b) => a.priority - b.priority);
    const host = records[0].exchange;

    const result = { found: true, host, records };
    cache.set(domain, { result, expiresAt: now + getCacheTtl() });
    return result;
  } catch (err) {
    // ENOTFOUND, ENODATA, ESERVFAIL, etc.
    const result = { found: false };
    cache.set(domain, { result, expiresAt: now + getCacheTtl() });
    return result;
  }
}

/** Expose cache for testing / cache-busting. */
function clearCache() {
  cache.clear();
}

module.exports = { lookupMx, clearCache };
