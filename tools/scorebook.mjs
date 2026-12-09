// Local scorebook. Same HTTP handler as the Cloudflare function, plus the replay
// the free worker cannot run (a hole is ~16–32ms; Workers Free allows 10ms).
//   node tools/scorebook.mjs
// Listens on 127.0.0.1:8787. Data: server/data/scorebook.sqlite
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import RAPIER from '../vendor/rapier.mjs';
import { handle } from '../src/scorebook.js';
import { verifyRound } from '../src/verify.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = process.env.FAIRWAY_DATA || path.join(root, 'server', 'data');
const dbPath = path.join(dataDir, 'scorebook.sqlite');

export function openDatabase(file = dbPath) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  const schema = fs.readFileSync(path.join(root, 'worker', 'schema.sql'), 'utf8');
  db.exec(schema);
  return db;
}

export function adapt(db) {
  return {
    prepare(sql) {
      return {
        bind(...args) {
          return {
            _sql: sql,
            _args: args,
            first: () => Promise.resolve(db.prepare(sql).get(...args) ?? null),
            all: () => Promise.resolve({ results: db.prepare(sql).all(...args) }),
            run: () => Promise.resolve(db.prepare(sql).run(...args)),
          };
        },
      };
    },
    async batch(stmts) {
      db.exec('BEGIN');
      try {
        for (const s of stmts) db.prepare(s._sql).run(...s._args);
        db.exec('COMMIT');
      } catch (e) {
        try { db.exec('ROLLBACK'); } catch (e2) { /* ignore */ }
        throw e;
      }
    },
  };
}

export async function ready() {
  await RAPIER.init();
  return { db: adapt(openDatabase()), verify: (round) => verifyRound(RAPIER, round) };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const { db, verify } = await ready();
  const port = Number(process.env.PORT || 8787);
  const ownerToken = process.env.OWNER_TOKEN || '';
  if (!ownerToken) {
    console.error('Set OWNER_TOKEN before starting the scorebook. The owner book stays shut without it.');
    process.exit(1);
  }
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks);
    const headers = { 'content-type': req.headers['content-type'] || 'application/json' };
    if (req.headers.authorization) headers.authorization = req.headers.authorization;
    if (req.headers.origin) headers.origin = req.headers.origin;
    const request = new Request(`http://127.0.0.1:${port}${req.url}`, {
      method: req.method,
      headers,
      body: req.method === 'GET' || req.method === 'HEAD' ? undefined : body,
    });
    const response = await handle(request, db, { verify, ownerToken });
    res.statusCode = response.status;
    response.headers.forEach((v, k) => res.setHeader(k, v));
    res.end(Buffer.from(await response.arrayBuffer()));
  });
  server.listen(port, '127.0.0.1', () => {
    console.log(`scorebook on http://127.0.0.1:${port}  (replay on, sqlite ${dbPath})`);
    console.log(`owner book http://127.0.0.1:${port}/owner  (key is OWNER_TOKEN, not printed)`);
  });
}
