'use strict';

const net = require('net');

const SMTP_PORT = 25;

function getTimeout() {
  return parseInt(process.env.SMTP_TIMEOUT_MS, 10) || 8000;
}

/**
 * Perform a raw SMTP handshake up to RCPT TO to probe mailbox existence.
 * Never actually delivers mail — always sends QUIT after RCPT TO.
 *
 * @param {string} mxHost - MX hostname to connect to
 * @param {string} email  - The email address to probe
 * @returns {Promise<{
 *   connectable: boolean,
 *   mailboxExists: boolean | 'unknown',
 *   reason?: string
 * }>}
 */
async function smtpPing(mxHost, email) {
  return new Promise((resolve) => {
    const timeout = getTimeout();
    let settled = false;
    let buffer = '';
    let stage = 'connect'; // connect -> banner -> ehlo -> mailfrom -> rcptto -> quit

    function done(result) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        socket.write('QUIT\r\n');
      } catch (_) {
        // ignore write errors on cleanup
      }
      socket.destroy();
      resolve(result);
    }

    const timer = setTimeout(() => {
      done({ connectable: false, mailboxExists: 'unknown', reason: 'smtp_timeout' });
    }, timeout);

    const socket = net.createConnection({ host: mxHost, port: SMTP_PORT });

    socket.setEncoding('ascii');

    socket.on('error', () => {
      done({ connectable: false, mailboxExists: 'unknown', reason: 'smtp_timeout' });
    });

    socket.on('connect', () => {
      // Wait for the banner in the data handler
    });

    socket.on('data', (chunk) => {
      buffer += chunk;

      // SMTP responses end with <code> <text>\r\n (possibly multi-line)
      // Process complete lines
      const lines = buffer.split('\r\n');
      // Keep any incomplete final line in the buffer
      buffer = lines.pop();

      for (const line of lines) {
        if (!line) continue;

        const code = parseInt(line.slice(0, 3), 10);
        const isFinal = line[3] !== '-'; // hyphen means continuation line

        if (!isFinal) continue; // wait for the last line of a multi-line reply

        switch (stage) {
          case 'connect': {
            // Server banner
            if (code === 220) {
              stage = 'ehlo';
              socket.write('EHLO verify.api\r\n');
            } else {
              done({ connectable: false, mailboxExists: 'unknown', reason: 'smtp_unavailable' });
            }
            break;
          }

          case 'ehlo': {
            if (code === 250 || code === 220) {
              stage = 'mailfrom';
              socket.write('MAIL FROM:<verify@verify.api>\r\n');
            } else {
              done({ connectable: false, mailboxExists: 'unknown', reason: 'smtp_unavailable' });
            }
            break;
          }

          case 'mailfrom': {
            if (code === 250) {
              stage = 'rcptto';
              socket.write(`RCPT TO:<${email}>\r\n`);
            } else if ([421, 450, 451, 452].includes(code)) {
              done({ connectable: true, mailboxExists: 'unknown', reason: 'smtp_unavailable' });
            } else {
              done({ connectable: true, mailboxExists: 'unknown', reason: 'smtp_unavailable' });
            }
            break;
          }

          case 'rcptto': {
            if (code === 250 || code === 251) {
              done({ connectable: true, mailboxExists: true });
            } else if ([550, 551, 552, 553, 554].includes(code)) {
              done({ connectable: true, mailboxExists: false });
            } else if ([421, 450, 451, 452].includes(code)) {
              done({ connectable: true, mailboxExists: 'unknown', reason: 'smtp_unavailable' });
            } else {
              done({ connectable: true, mailboxExists: 'unknown', reason: 'smtp_unavailable' });
            }
            break;
          }

          default:
            break;
        }
      }
    });

    socket.on('close', () => {
      if (!settled) {
        done({ connectable: false, mailboxExists: 'unknown', reason: 'smtp_timeout' });
      }
    });
  });
}

/**
 * Probe whether a domain is catch-all by testing a randomly generated address.
 * @param {string} mxHost
 * @param {string} domain
 * @returns {Promise<boolean>}
 */
async function isCatchAll(mxHost, domain) {
  const randomLocal = `_verify_${Math.random().toString(36).slice(2, 12)}_nonexistent`;
  const probe = `${randomLocal}@${domain}`;
  try {
    const result = await smtpPing(mxHost, probe);
    return result.mailboxExists === true;
  } catch (_) {
    return false;
  }
}

module.exports = { smtpPing, isCatchAll };
