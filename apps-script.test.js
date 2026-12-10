// 가짜 구글 시트 위에서 apps-script/Code.gs 와 docs/index.html 을 함께 돌려 본다.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');

const read = (file) => fs.readFileSync(path.join(__dirname, file), 'utf8');

function fakeGoogle() {
  const sheets = new Map();
  const makeSheet = () => {
    const rows = [];
    const set = (r, c, v) => {
      while (rows.length < r) rows.push([]);
      rows[r - 1][c - 1] = v;
    };
    return {
      rows,
      set,
      appendRow: (row) => rows.push([...row]),
      deleteRow: (n) => rows.splice(n - 1, 1),
      getLastRow: () => rows.length,
      getDataRange: () => ({ getDisplayValues: () => rows.map((r) => [0, 1, 2].map((i) => String(r[i] ?? ''))) }),
      getRange(a, col) {
        const range = {
          setNumberFormat: () => range,
          setValues: (values) => values.forEach((row, i) => row.forEach((v, j) => set(a + i, col + j, v))),
          getDisplayValue: () => String(rows[0]?.[1] ?? ''), // B1 만 쓴다
        };
        return range;
      },
    };
  };
  const book = { getSheetByName: (n) => sheets.get(n) || null, insertSheet: (n) => sheets.set(n, makeSheet()).get(n) };
  const store = new Map();
  const kv = { get: (k) => store.get(k) ?? null, put: (k, v) => store.set(k, v), getProperty: (k) => store.get(k) ?? null, setProperty: (k, v) => store.set(k, v) };
  const context = vm.createContext({
    console,
    SpreadsheetApp: { getActiveSpreadsheet: () => book, flush() {} },
    CacheService: { getScriptCache: () => kv },
    PropertiesService: { getScriptProperties: () => kv },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    Utilities: {
      getUuid: () => crypto.randomUUID(),
      computeHmacSha256Signature: (v, k) => crypto.createHmac('sha256', k).update(v).digest(),
      base64EncodeWebSafe: (b) => b.toString('base64url'),
    },
    ContentService: { MimeType: {}, createTextOutput: (text) => ({ setMimeType: () => text }) },
  });
  vm.runInContext(read('apps-script/Code.gs'), context);
  const post = (body) => JSON.parse(context.doPost({ postData: { contents: JSON.stringify(body) } }));
  return { context, sheets, post };
}

function ready() {
  const google = fakeGoogle();
  google.context.setup();
  google.sheets.get('설정').set(1, 2, 'test-password');
  google.sheets.get('명단').appendRow(['가나다']);
  google.sheets.get('명단').appendRow(['라마바']);
  return google;
}

test('구글 저장소: 로그인, 등록, 변경, 취소, 입력 검증, 잠금', () => {
  const { post, sheets } = ready();
  assert.deepStrictEqual(post({ action: 'month', month: '2026-12' }), { error: 'auth' });
  assert.deepStrictEqual(post({ action: 'login', password: 'nope' }), { error: 'wrong' });
  const { token } = post({ action: 'login', password: 'test-password' });
  assert.ok(token);

  const entry = { token, date: '2026-12-12', name: '가나다' };
  post({ ...entry, action: 'add', type: 'off' });
  const changed = post({ ...entry, action: 'add', type: 'house' });
  assert.deepStrictEqual(changed.entries, [{ date: '2026-12-12', name: '가나다', type: 'house' }]);
  assert.deepStrictEqual(sheets.get('기록').rows[1], ['2026-12-12', '가나다', '근무']);
  assert.deepStrictEqual(post({ ...entry, action: 'remove' }).entries, []);

  assert.deepStrictEqual(post({ ...entry, action: 'add', type: 'x' }), { error: 'input' });
  assert.deepStrictEqual(post({ ...entry, action: 'add', type: 'off', name: '=1+1' }), { error: 'input' });
  assert.deepStrictEqual(post({ ...entry, action: 'add', type: 'off', date: '2026-02-30' }), { error: 'input' });

  for (let i = 0; i < 9; i++) post({ action: 'login', password: 'nope' });
  assert.deepStrictEqual(post({ action: 'login', password: 'test-password' }), { error: 'locked' });
  assert.ok(post({ token, action: 'month', month: '2026-12' }).members, '로그인한 사람은 계속 사용');
});

test('화면: 로그인 후 휴무를 등록하면 구글 저장소에 남고 개수가 오른다', async () => {
  const { post, sheets } = ready();
  const ids = {};
  const node = () => ({
    children: [], dataset: {}, value: '', textContent: '', className: '', hidden: false, open: false,
    append(...c) { this.children.push(...c); }, replaceChildren(...c) { this.children = c; },
    setAttribute() {}, showModal() { this.open = true; }, close() { this.open = false; },
  });
  const storage = new Map([['me', '가나다']]);
  const page = vm.createContext({
    document: { getElementById: (id) => (ids[id] ??= node()), createElement: node, body: node(), addEventListener() {}, hidden: false },
    localStorage: { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v), removeItem: (k) => storage.delete(k) },
    fetch: async (url, options) => ({ json: async () => (url === 'holidays.json' ? JSON.parse(read('docs/holidays.json')) : post(JSON.parse(options.body))) }),
    setInterval() {}, setTimeout: () => 0, clearTimeout() {},
  });
  const script = read('docs/index.html').split('<script>')[1].split('</script>')[0];
  vm.runInContext(script.replace(/const API_URL = '[^']*';/, "const API_URL = 'fake';"), page);
  assert.strictEqual(ids.login.hidden, false, '처음엔 로그인 화면');

  page.document.getElementById('password').value = 'test-password';
  await ids.login.onsubmit({ preventDefault() {} });
  assert.strictEqual(ids.app.hidden, false);

  const month = vm.runInContext('month', page);
  vm.runInContext(`openDay('${month}-15')`, page);
  await ids.action.onclick();
  assert.strictEqual(sheets.get('기록').rows.length, 2);
  const counts = ids.stats.children.map((s) => Number.parseInt(s.children[1].textContent, 10));
  assert.strictEqual(counts.reduce((a, b) => a + b), 1);
});
