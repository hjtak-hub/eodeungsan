// node --test  (가짜 명단과 임시 폴더를 써서 실제 데이터는 건드리지 않는다)
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { DatabaseSync } = require('node:sqlite');

test('등록, 중복, 취소, 공휴일, 입력 검증', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eod-'));
  fs.writeFileSync(path.join(dir, 'roster.json'), JSON.stringify(['가나다', '라마바']));
  // 하우스 기능 이전의 DB 로 시작해서 기존 기록이 휴무로 남는지 본다.
  const old = new DatabaseSync(path.join(dir, 'attendance.db'));
  old.exec("CREATE TABLE entries (date TEXT, name TEXT, PRIMARY KEY (date, name)); INSERT INTO entries VALUES ('2026-11-02', '가나다')");
  old.close();
  const proc = spawn(process.execPath, [path.join(__dirname, 'server.js')], { env: { ...process.env, DATA_DIR: dir, PORT: '0', PASSWORD: 'test-pw' } });
  t.after(() => {
    proc.kill();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const base = await new Promise((resolve, reject) => {
    proc.stdout.on('data', (d) => resolve(String(d).split(' ')[0]));
    proc.on('exit', () => reject(new Error('server exited')));
  });

  const login = (password) => fetch(base + '/login', { method: 'POST', body: new URLSearchParams({ password }), redirect: 'manual' });
  let cookie = '';
  const get = (url) => fetch(base + url, { headers: { Cookie: cookie } });
  const call = (method, url, body, type = 'application/json') =>
    fetch(base + url, { method, headers: { 'Content-Type': type, Cookie: cookie }, body: JSON.stringify(body) }).then((r) => r.status);
  const month = () => get('/api/month?m=2026-12').then((r) => r.json());

  // 로그인 전에는 명단도 기록도 안 보이고 못 고친다.
  assert.strictEqual((await get('/api/month?m=2026-12')).status, 401);
  assert.strictEqual(await call('POST', '/api/entry', { date: '2026-12-12', name: '가나다' }), 401);
  assert.match(await (await get('/')).text(), /action="\/login"/);
  assert.strictEqual((await login('wrong')).status, 401);
  const ok = await login('test-pw');
  assert.strictEqual(ok.status, 303);
  cookie = ok.headers.get('set-cookie').split(';')[0];
  const entry = { date: '2026-12-12', name: '가나다' };

  assert.strictEqual(await call('POST', '/api/entry', entry), 200);
  assert.strictEqual(await call('POST', '/api/entry', entry), 200);
  assert.deepStrictEqual((await month()).entries, [{ ...entry, type: 'off' }], '두 번 눌러도 한 건');

  assert.strictEqual(await call('POST', '/api/entry', { ...entry, type: 'house' }), 200);
  assert.deepStrictEqual((await month()).entries, [{ ...entry, type: 'house' }], '하루에 휴무/하우스 중 하나');
  assert.strictEqual(await call('POST', '/api/entry', { ...entry, type: 'x' }), 400);
  const november = await get('/api/month?m=2026-11').then((r) => r.json());
  assert.deepStrictEqual(november.entries, [{ date: '2026-11-02', name: '가나다', type: 'off' }]);

  assert.strictEqual(await call('DELETE', '/api/entry', entry), 200);
  assert.deepStrictEqual((await month()).entries, []);

  assert.strictEqual(await call('POST', '/api/entry', { date: '2026-12-12', name: '없는사람' }), 400);
  assert.strictEqual(await call('POST', '/api/entry', { date: '2026-02-30', name: '가나다' }), 400);
  assert.strictEqual(await call('POST', '/api/entry', entry, 'text/plain'), 415);

  const { days, holidaysKnown } = await month();
  assert.strictEqual(days.length, 31);
  assert.strictEqual(days[24].holiday, '성탄절');
  assert.strictEqual(days[23].holiday, '');
  assert.strictEqual(holidaysKnown, true);

  for (let i = 0; i < 9; i++) await login('wrong'); // 앞의 1번과 합쳐 10번
  assert.strictEqual((await login('test-pw')).status, 429, '많이 틀리면 잠금');
  assert.strictEqual((await get('/api/month?m=2026-12')).status, 200, '이미 로그인한 사람은 계속 사용');
});
