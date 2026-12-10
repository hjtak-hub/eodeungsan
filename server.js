// 어등산 근무·휴무 관리 서버. 의존성 없음 (Node 22.13+ 의 내장 sqlite 사용).
const http = require('node:http');
const fs = require('node:fs');
const crypto = require('node:crypto');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const DATA = process.env.DATA_DIR || path.join(__dirname, 'data');
const HOST = process.env.HOST || '127.0.0.1';
const PORT = Number(process.env.PORT || 3000);

// 공휴일. 새 해나 임시공휴일은 docs/holidays.json 에 추가하고 서버를 다시 켠다.
const holidays = require('./docs/holidays.json');
const holidayYears = new Set(Object.keys(holidays).map((d) => d.slice(0, 4)));

const rosterFile = path.join(DATA, 'roster.json');
if (!fs.existsSync(rosterFile)) {
  console.error('명단이 없습니다. 먼저 실행하세요: python3 import_roster.py 어등산휴무양식.xlsx');
  process.exit(1);
}
const members = JSON.parse(fs.readFileSync(rosterFile, 'utf8')).sort((a, b) => a.localeCompare(b, 'ko'));

// 공용 비밀번호 하나. 바꾸려면 data/password.txt 를 고치고 서버를 다시 켠다 (기존 로그인은 모두 풀림).
const passwordFile = path.join(DATA, 'password.txt');
const PASSWORD = (process.env.PASSWORD || (fs.existsSync(passwordFile) ? fs.readFileSync(passwordFile, 'utf8') : '')).trim();
if (!PASSWORD) {
  console.error('비밀번호가 없습니다. data/password.txt 에 적어 주세요.');
  process.exit(1);
}
const keyFile = path.join(DATA, 'session.key');
if (!fs.existsSync(keyFile)) fs.writeFileSync(keyFile, crypto.randomBytes(32).toString('hex'), { mode: 0o600 });
const TOKEN = crypto.createHmac('sha256', fs.readFileSync(keyFile)).update(PASSWORD).digest('hex');

const same = (a, b) => {
  const [x, y] = [Buffer.from(a), Buffer.from(b)];
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};
const loggedIn = (req) => (req.headers.cookie || '').split(';').some((c) => same(c.trim(), `session=${TOKEN}`));

// shortcut: 접속자 구분 없이 10분에 10번 틀리면 모두의 새 로그인을 잠근다. 불편해지면 IP별로 나눈다.
let failures = [];
const lockedOut = () => {
  failures = failures.filter((t) => Date.now() - t < 10 * 60 * 1000);
  return failures.length >= 10;
};

const HTML = 'text/html; charset=utf-8';
const loginPage = (message = '') => `<!doctype html>
<html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>어등산 근무표</title>
<style>
  body { font:16px -apple-system, sans-serif; max-width:320px; margin:20vh auto; padding:0 16px; text-align:center; }
  input, button { box-sizing:border-box; width:100%; min-height:48px; margin-top:10px; padding:0 12px; font:inherit; border:1px solid #ccc; border-radius:10px; }
  button { background:#1f7a4d; border-color:#1f7a4d; color:#fff; font-weight:700; }
  p { color:#c62f2f; }
</style>
<h1>어등산 근무표</h1>
<form method="post" action="/login">
  <input type="password" name="password" placeholder="비밀번호" aria-label="비밀번호" required>
  <button>들어가기</button>
</form>
<p role="alert">${message}</p>
</html>`;

const db = new DatabaseSync(path.join(DATA, 'attendance.db'));
db.exec(`
  CREATE TABLE IF NOT EXISTS entries (date TEXT, name TEXT, PRIMARY KEY (date, name));
`);
// type: 'off'(휴무) 또는 'house'(하우스 근무). 한 사람은 하루에 하나만. 예전 기록은 모두 휴무.
if (!db.prepare('PRAGMA table_info(entries)').all().some((c) => c.name === 'type')) {
  db.exec("ALTER TABLE entries ADD COLUMN type TEXT NOT NULL DEFAULT 'off'");
}

const isMonth = (s) => typeof s === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
const isDate = (s) => {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(s);
};

function monthData(month) {
  const [y, m] = month.split('-').map(Number);
  const total = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const days = [];
  for (let i = 1; i <= total; i++) {
    const date = `${month}-${String(i).padStart(2, '0')}`;
    days.push({ date, weekday: new Date(date + 'T00:00:00Z').getUTCDay(), holiday: holidays[date] || '' });
  }
  return {
    month,
    members,
    holidaysKnown: holidayYears.has(String(y)),
    days,
    entries: db.prepare('SELECT date, name, type FROM entries WHERE date LIKE ? ORDER BY rowid').all(month + '-%'),
  };
}

// 쓰기 API. 잘못된 입력이면 false.
const actions = {
  'POST /api/entry': ({ date, name, type = 'off' }) => {
    if (!isDate(date) || !members.includes(name) || !['off', 'house'].includes(type)) return false;
    db.prepare('INSERT INTO entries VALUES (?, ?, ?) ON CONFLICT (date, name) DO UPDATE SET type = excluded.type').run(date, name, type);
    return true;
  },
  'DELETE /api/entry': ({ date, name }) => {
    if (!isDate(date) || typeof name !== 'string') return false;
    db.prepare('DELETE FROM entries WHERE date = ? AND name = ?').run(date, name);
    return true;
  },
};

function send(res, status, body, type = 'application/json; charset=utf-8') {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

// 너무 크면 null.
async function readBody(req) {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 2000) return null;
  }
  return raw;
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (req.method === 'POST' && url.pathname === '/login') {
      const raw = await readBody(req);
      if (raw === null) return send(res, 413, { error: '요청이 너무 큼' });
      if (lockedOut()) return send(res, 429, loginPage('여러 번 틀렸습니다. 10분 뒤에 다시 해 주세요'), HTML);
      if (!same(new URLSearchParams(raw).get('password') || '', PASSWORD)) {
        failures.push(Date.now());
        return send(res, 401, loginPage('비밀번호가 틀렸습니다'), HTML);
      }
      const secure = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
      res.writeHead(303, { Location: '/', 'Set-Cookie': `session=${TOKEN}; Path=/; HttpOnly; SameSite=Lax; Max-Age=7776000${secure}` });
      return res.end();
    }
    if (!loggedIn(req)) {
      if (req.method === 'GET' && url.pathname === '/') return send(res, 200, loginPage(), HTML);
      return send(res, 401, { error: '로그인 필요' });
    }
    if (req.method === 'GET' && url.pathname === '/') {
      return send(res, 200, fs.readFileSync(path.join(__dirname, 'public', 'index.html')), 'text/html; charset=utf-8');
    }
    if (req.method === 'GET' && url.pathname === '/api/month') {
      const m = url.searchParams.get('m');
      return isMonth(m) ? send(res, 200, monthData(m)) : send(res, 400, { error: '잘못된 월' });
    }
    const action = actions[`${req.method} ${url.pathname}`];
    if (!action) return send(res, 404, { error: '없는 주소' });
    // JSON 만 받아서 다른 사이트의 폼 전송을 막는다.
    if (!req.headers['content-type']?.startsWith('application/json')) return send(res, 415, { error: 'JSON 필요' });
    const raw = await readBody(req);
    if (raw === null) return send(res, 413, { error: '요청이 너무 큼' });
    let body;
    try {
      body = JSON.parse(raw);
    } catch {
      return send(res, 400, { error: '잘못된 JSON' });
    }
    return body && action(body) ? send(res, 200, { ok: true }) : send(res, 400, { error: '잘못된 입력' });
  } catch (err) {
    console.error(err);
    return send(res, 500, { error: '서버 오류' });
  }
});

server.listen(PORT, HOST, () => console.log(`http://${HOST}:${server.address().port}  (명단 ${members.length}명)`));
