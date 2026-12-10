// 어등산 근무표 저장소 (Google Apps Script). 설치 순서는 README 참고.
// 시트 3개: 설정(B1 = 비밀번호), 명단(A열 이름), 기록(날짜, 이름, 구분)
const TYPES = { off: '휴무', house: '근무' };

// 편집기에서 한 번 실행하면 시트 3개를 만든다. 이미 있으면 건드리지 않는다.
function setup() {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  [['설정', ['비밀번호', '']], ['명단', ['이름']], ['기록', ['날짜', '이름', '구분']]].forEach(([title, header]) => {
    if (book.getSheetByName(title)) return;
    const sheet = book.insertSheet(title);
    sheet.getRange('A:C').setNumberFormat('@'); // 날짜나 0으로 시작하는 비밀번호가 바뀌지 않게
    sheet.appendRow(header);
  });
}

function doPost(e) {
  let result;
  try {
    result = handle_(JSON.parse(e.postData.contents));
  } catch (err) {
    console.error(err);
    result = { error: 'server' };
  }
  return ContentService.createTextOutput(JSON.stringify(result)).setMimeType(ContentService.MimeType.JSON);
}

function handle_(req) {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  const password = book.getSheetByName('설정').getRange('B1').getDisplayValue().trim();
  if (!password) return { error: 'setup' };
  const token = sign_(password);
  if (req.action === 'login') return locked_(() => login_(String(req.password || ''), password, token));
  if (req.token !== token) return { error: 'auth' };

  const members = rows_(book, '명단').map((r) => r[0].trim()).filter(Boolean);
  if (req.action === 'month') {
    return /^\d{4}-\d{2}$/.test(req.month) ? monthData_(book, members, req.month) : { error: 'input' };
  }

  const adding = req.action === 'add';
  if (!adding && req.action !== 'remove') return { error: 'input' };
  if (!isDate_(req.date)) return { error: 'input' };
  if (adding && (!members.includes(req.name) || !['off', 'house'].includes(req.type))) return { error: 'input' };

  locked_(() => {
    const sheet = book.getSheetByName('기록');
    const rows = rows_(book, '기록');
    // 같은 날 같은 사람의 줄은 지우고 다시 쓴다. rows[0] 은 시트의 2번째 줄.
    for (let i = rows.length - 1; i >= 0; i--) {
      if (rows[i][0] === req.date && rows[i][1] === req.name) sheet.deleteRow(i + 2);
    }
    if (adding) {
      sheet.getRange(sheet.getLastRow() + 1, 1, 1, 3).setNumberFormat('@').setValues([[req.date, req.name, TYPES[req.type]]]);
    }
    SpreadsheetApp.flush();
  });
  return monthData_(book, members, req.date.slice(0, 7));
}

// 10번 틀리면 10분 동안 새 로그인을 막는다. 이미 로그인한 사람(token)은 영향 없음.
function login_(given, password, token) {
  const cache = CacheService.getScriptCache();
  const failures = Number(cache.get('failures') || 0);
  if (failures >= 10) return { error: 'locked' };
  if (given !== password) {
    cache.put('failures', String(failures + 1), 600);
    return { error: 'wrong' };
  }
  return { token };
}

// 비밀번호를 바꾸면 token 도 바뀌어 모두 다시 로그인한다.
function sign_(password) {
  const props = PropertiesService.getScriptProperties();
  let key = props.getProperty('key');
  if (!key) {
    key = Utilities.getUuid() + Utilities.getUuid();
    props.setProperty('key', key);
  }
  return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(password, key));
}

function locked_(work) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    return work();
  } finally {
    lock.releaseLock();
  }
}

// 제목 줄을 뺀 나머지.
function rows_(book, title) {
  return book.getSheetByName(title).getDataRange().getDisplayValues().slice(1);
}

function monthData_(book, members, month) {
  const entries = rows_(book, '기록')
    .filter((r) => r[0].startsWith(month + '-'))
    .map((r) => ({ date: r[0], name: r[1], type: r[2] === TYPES.house ? 'house' : 'off' }));
  return { members, entries };
}

function isDate_(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + 'T00:00:00Z');
  return !isNaN(d.getTime()) && d.toISOString().startsWith(s);
}
