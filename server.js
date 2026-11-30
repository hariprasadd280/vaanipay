'use strict';
/**
 * Vaani Pay server: zero dependencies, zero API keys.
 * Serves the web app and a local JSON API for NLU, guardrails and the
 * simulated payment flow. The UPI PIN never reaches this server.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { loadConfig } = require('./src/config');
const { Store } = require('./src/store');
const { parse } = require('./src/nlu');
const { ROLES } = require('./src/nlu/lexicon');
const { evaluatePayment, evaluateCollect } = require('./src/guardrails');
const { buildUpiLink, isValidVpa } = require('./src/upi');

const config = loadConfig();
const seed = JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'seed.json'), 'utf8'));
const store = new Store(seed, config);
const PUBLIC = path.join(__dirname, 'public');

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
};

class HttpError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

function sendJson(res, status, body) {
  res.writeHead(status, { 'Content-Type': MIME['.json'], 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > 64 * 1024) {
        reject(new HttpError(413, 'Request too large'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new HttpError(400, 'Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

function publicContact(c) {
  if (!c) return null;
  return {
    id: c.id, role: c.role, roleLabels: (ROLES[c.role] || ROLES.other).labels, upiId: c.upiId, verified: c.verified,
    payCount: c.payCount, typicalAmount: c.typicalAmount, names: c.names, aliases: c.aliases,
  };
}

/** Resolve the payee for a check/pay request: by contact id, or a new UPI ID. */
function resolveTarget(body) {
  if (body.contactId) {
    const contact = store.getContact(String(body.contactId));
    if (!contact) throw new HttpError(404, 'Contact not found');
    return { contact, name: contact.names.en, upiId: contact.upiId };
  }
  const upiId = body.upiId ? String(body.upiId).toLowerCase() : null;
  if (upiId) {
    if (!isValidVpa(upiId)) throw new HttpError(400, 'Invalid UPI ID');
    const contact = store.findByVpa(upiId);
    return { contact, name: contact ? contact.names.en : String(body.name || upiId), upiId };
  }
  return { contact: null, name: String(body.name || '').slice(0, 60), upiId: null };
}

function assess(body) {
  const amount = Number(body.amount);
  const target = resolveTarget(body);
  // Voice can never pay someone who is neither in the book nor identified by a UPI ID.
  if (!target.contact && !target.upiId) {
    return {
      target, amount, upiLink: null,
      guard: { level: 'block', block: true, requireDoubleConfirm: false, riskScore: 100,
        checks: [{ code: 'NOT_IN_BOOK', severity: 'block', params: { name: target.name } }] },
    };
  }
  const guard = evaluatePayment({ contact: target.contact, amount, store, config });
  const upiLink = Number.isFinite(amount) && amount > 0
    ? buildUpiLink({ pa: target.upiId, pn: target.name, am: amount, tn: 'Vaani Pay voice payment' })
    : null;
  return { target, amount, guard, upiLink };
}

function snapshot() {
  return {
    balance: store.balance,
    todayTotal: store.todayTotal(),
    contacts: store.contacts.map(publicContact),
    transactions: store.transactions.slice(0, 12),
    roles: Object.fromEntries(Object.entries(ROLES).map(([k, v]) => [k, v.labels])),
    config: { highAmount: config.highAmount, dailyLimit: config.dailyLimit, upiLimit: config.upiLimit },
  };
}

const routes = {
  'GET /api/health': () => ({ ok: true, service: 'vaani-pay', keysRequired: false }),
  'GET /api/state': () => snapshot(),

  'POST /api/parse': (body) => {
    const result = parse(body.text, { context: body.context || 'idle', contacts: store.contacts });
    return {
      ...result,
      payee: publicContact(result.payee),
      alternatives: result.alternatives.map(publicContact),
    };
  },

  'POST /api/check': (body) => {
    const { target, amount, guard, upiLink } = assess(body);
    return { payee: publicContact(target.contact), name: target.name, upiId: target.upiId, amount, guard, upiLink };
  },

  'POST /api/pay': (body) => {
    if ('pin' in body) throw new HttpError(400, 'PIN must never be sent to the server');
    const { target, amount, guard, upiLink } = assess(body);
    if (guard.block) throw new HttpError(422, 'Payment blocked by safety checks', { guard });
    if (guard.requireDoubleConfirm && body.acknowledged !== true) {
      throw new HttpError(428, 'High-risk payment needs a second confirmation', { guard });
    }
    let contact = target.contact;
    const isNew = !contact;
    const txn = store.recordPayment({ contact, payeeName: target.name, upiId: target.upiId, amount });
    // A first payment to a new UPI ID adds it to the book (unverified) so next time it can be said by name.
    if (isNew) {
      try {
        contact = store.addContact({ name: target.name || target.upiId.split('@')[0], upiId: target.upiId });
        contact.payCount = 1;
        contact.typicalAmount = amount;
        txn.contactId = contact.id;
      } catch { /* already present or invalid name: ignore */ }
    }
    return { receipt: { ...txn, upiLink }, balance: store.balance, payee: publicContact(contact) };
  },

  'POST /api/contacts': (body) => {
    try {
      const aliases = Array.isArray(body.aliases) ? body.aliases : String(body.aliases || '').split(',');
      return { contact: publicContact(store.addContact({ ...body, aliases })) };
    } catch (e) {
      throw new HttpError(400, e.message);
    }
  },

  'POST /api/collect/simulate': (body) => {
    const list = seed.collectScenarios;
    const idx = Number.isInteger(body.scenario) ? Math.abs(body.scenario) % list.length : Math.floor(Math.random() * list.length);
    const request = store.createCollect(list[idx]);
    return { request, guard: evaluateCollect({ request, contacts: store.contacts, config }) };
  },

  'POST /api/reset': () => {
    store.reset();
    return snapshot();
  },
};

// Dynamic route: POST /api/collect/:id/decide
function decideCollect(id, body) {
  const req = store.collects.get(id);
  if (!req) throw new HttpError(404, 'Request not found');
  if (req.status !== 'PENDING') throw new HttpError(409, 'Request already handled');
  if (body.approve !== true) {
    req.status = 'DECLINED';
    return { request: req, reported: true, balance: store.balance };
  }
  if (body.acknowledged !== true) throw new HttpError(428, 'Approving a collect request needs explicit acknowledgement');
  if (req.amount > store.balance) throw new HttpError(422, 'Insufficient balance');
  req.status = 'APPROVED';
  const txn = store.recordPayment({ contact: store.findByVpa(req.vpa), payeeName: req.from, upiId: req.vpa, amount: req.amount, kind: 'collect' });
  return { request: req, receipt: txn, balance: store.balance };
}

function serveStatic(req, res, pathname) {
  const rel = pathname === '/' ? 'index.html' : decodeURIComponent(pathname).replace(/^\/+/, '');
  const file = path.normalize(path.join(PUBLIC, rel));
  if (!file.startsWith(PUBLIC + path.sep)) return sendJson(res, 403, { error: 'Forbidden' });
  fs.readFile(file, (err, data) => {
    if (err) {
      // Unknown paths fall back to the app shell rather than a default server page.
      return fs.readFile(path.join(PUBLIC, 'index.html'), (e2, html) => {
        if (e2) return sendJson(res, 500, { error: 'App files missing' });
        res.writeHead(200, { 'Content-Type': MIME['.html'] });
        res.end(html);
      });
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
}

const server = http.createServer(async (req, res) => {
  const { pathname } = new URL(req.url, 'http://localhost');
  try {
    if (pathname.startsWith('/api/')) {
      const collectMatch = pathname.match(/^\/api\/collect\/([a-f0-9]{6,32})\/decide$/);
      if (req.method === 'POST' && collectMatch) return sendJson(res, 200, decideCollect(collectMatch[1], await readBody(req)));
      const handler = routes[`${req.method} ${pathname}`];
      if (!handler) throw new HttpError(404, 'Not found');
      const body = req.method === 'POST' ? await readBody(req) : {};
      return sendJson(res, 200, await handler(body));
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Method not allowed');
    return serveStatic(req, res, pathname);
  } catch (err) {
    const status = err.status || 500;
    if (status === 500) console.error(err);
    return sendJson(res, status, { error: status === 500 ? 'Internal error' : err.message, ...(err.extra || {}) });
  }
});

if (require.main === module) {
  server.listen(config.port, '0.0.0.0', () => {
    console.log(`Vaani Pay running on http://localhost:${config.port} (no API keys required)`);
  });
}

module.exports = { server, store, config };
