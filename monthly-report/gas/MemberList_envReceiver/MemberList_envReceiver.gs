// CRPC AI活用 メンバー一覧の受け口（Apps Script の Web アプリ）。
// 各端末の envcheck.mjs（monthly-report/）が送る端末の環境の点検を受け取り、「メンバー」タブの氏名の行の自動の列だけを書く。
// 一覧のスプレッドシートに紐づけたスクリプトとして置き、持ち主（一覧の編集権限がある人）の権限で動く。
// 公開の手順は monthly-report/README.md「受け口の公開（オーナー）」。
//
// 受け取る本文（JSON）：{ token, report: { schema: 1, name, host, checkedAt, entryMonth, values: { 列名: 値 } } }
// 返す本文（JSON）：{ ok: true, written: [列名], skipped: [列名] } か { ok: false, error }
//
// 書き方の規則
// - 合言葉（スクリプト プロパティ TOKEN）が合わなければ何もしない
// - 書くのは COLUMNS の列だけ。人が選ぶ列（Claude席・利用段階・支援の担当など）と確認日は書かない
// - 値は Master タブのその列の選択肢にあるものだけを受け付ける。無い値はその列を書かずに skipped で返す
// - 氏名の行が無ければ行を足さずに断る
// - 端末ごとの最新の値をスクリプト プロパティに持ち、同じ氏名の端末を合わせてから書く（合わせ方は mergeDevices の上）
// - 合わせた値が「未確認」・空なら書かない。「Claude Code（種別未確認）」「接続あり（経路未確認）」は、セルに値があれば上書きしない

var TAB = 'メンバー';
var MASTER = 'Master';
var NAME_COLUMN = '氏名';
var UNKNOWN = '未確認';
// 書く列と、その選択肢がある Master タブの見出し（null は形で確かめる）
var COLUMNS = {
  'OS': 'OS',
  '主な入口': '主な入口',
  'ClaudeCode導入': '済・未',
  'Google接続': 'Google接続',
  'Box接続': 'Box接続',
  'crpc-tools導入': '済・未',
  'Orca導入': '済・未',
  '月次報告_直近提出月': null
};
var MONTH_RE = /^\d{4}\/\d{2}$/;
var HOST_RE = /^[A-Za-z0-9-]{1,40}$/;
var WEAK = ['Claude Code（種別未確認）', '接続あり（経路未確認）'];
var DEVICE_TTL_DAYS = 120; // これより前に点検した端末は合わせない（使わなくなった端末）
var RANK = {
  'Google接続': ['自前MCP', '組織コネクタ', '接続あり（経路未確認）', '無'],
  'Box接続': ['box（claude-toolkit）', '旧Box CLI', '組織コネクタ', '接続あり（経路未確認）', '無']
};

function doGet() {
  return json_({ ok: true, service: 'crpc-envcheck' });
}

function doPost(e) {
  var body;
  try {
    body = JSON.parse((e && e.postData && e.postData.contents) || '');
  } catch (err) {
    return json_({ ok: false, error: '本文が JSON でない' });
  }
  var token = PropertiesService.getScriptProperties().getProperty('TOKEN');
  if (!token) return json_({ ok: false, error: '受け口に合言葉が設定されていない' });
  if (!body || body.token !== token) return json_({ ok: false, error: '合言葉が違う' });
  var r = body.report || {};
  var name = String(r.name || '').replace(/[\s　]/g, '');
  if (r.schema !== 1 || !name || !HOST_RE.test(String(r.host || '')) || !r.values || typeof r.values !== 'object' || isNaN(Date.parse(r.checkedAt))) {
    return json_({ ok: false, error: '点検の形が違う' });
  }
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    return json_(write_(name, String(r.host), r));
  } finally {
    lock.releaseLock();
  }
}

function write_(name, host, r) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var choices = masterChoices_(ss.getSheetByName(MASTER));
  var sheet = ss.getSheetByName(TAB);
  var data = sheet.getDataRange().getValues();
  var shown = sheet.getDataRange().getDisplayValues();
  var head = data[0].map(String);
  var nameIdx = head.indexOf(NAME_COLUMN);
  var row = -1;
  for (var i = 1; i < data.length; i++) {
    if (String(data[i][nameIdx]).replace(/[\s　]/g, '') === name) { row = i; break; }
  }
  if (row < 0) return { ok: false, error: '一覧に氏名の行が無い' };

  // この端末の値のうち、選択肢にあるものだけを残す
  var skipped = [];
  var values = {};
  Object.keys(COLUMNS).forEach(function (col) {
    var v = r.values[col];
    if (v === undefined || v === null || v === '') return;
    if (!valid_(col, v, choices)) { skipped.push(col); return; }
    values[col] = v;
  });

  // 端末ごとの最新を持ち、同じ氏名の端末を合わせる
  var props = PropertiesService.getScriptProperties();
  var key = 'dev\t' + name + '\t' + host;
  var prev = JSON.parse(props.getProperty(key) || 'null');
  if (!prev || String(prev.checkedAt) <= String(r.checkedAt)) {
    props.setProperty(key, JSON.stringify({ checkedAt: r.checkedAt, values: values }));
  }
  var limit = new Date(Date.now() - DEVICE_TTL_DAYS * 86400000).toISOString();
  var all = props.getProperties();
  var devs = Object.keys(all).filter(function (k) { return k.indexOf('dev\t' + name + '\t') === 0; })
    .map(function (k) { return JSON.parse(all[k]); })
    .filter(function (d) { return String(d.checkedAt) >= limit; });
  var merged = mergeDevices_(devs);

  var written = [];
  Object.keys(COLUMNS).forEach(function (col) {
    var c = head.indexOf(col);
    if (c < 0) return;
    var v = merged[col];
    if (v === undefined || v === null || v === '' || v === UNKNOWN) return;
    var cur = shown[row][c];
    if (WEAK.indexOf(v) >= 0 && cur !== '' && cur !== UNKNOWN) return;
    if (cur === v) return;
    var cell = sheet.getRange(row + 1, c + 1);
    if (col === '月次報告_直近提出月') {
      // 年月は文字のまま書く（日付に読み替えられないように）。セルが日付ならその月の1日の日付で書く
      var p = v.split('/');
      cell.setValue(data[row][c] instanceof Date ? new Date(Number(p[0]), Number(p[1]) - 1, 1) : "'" + v);
    } else {
      cell.setValue(v);
    }
    written.push(col);
  });
  return { ok: true, written: written, skipped: skipped };
}

// Master タブの見出しごとの選択肢
function masterChoices_(master) {
  var v = master.getDataRange().getDisplayValues();
  var out = {};
  for (var c = 0; c < v[0].length; c++) {
    var list = [];
    for (var i = 1; i < v.length; i++) if (v[i][c] !== '') list.push(v[i][c]);
    out[v[0][c]] = list;
  }
  return out;
}

function valid_(col, v, choices) {
  if (typeof v !== 'string') return false;
  var m = COLUMNS[col];
  if (m === null) return MONTH_RE.test(v);
  return (choices[m] || []).indexOf(v) >= 0;
}

// 同じ氏名の端末を合わせる
// OS：端末の OS を合わせる（Mac と Windows の両方なら「Mac・Windows」）
// 導入の列：どれかの端末で「済」なら済、すべて「未」なら未、それ以外は未確認
// 主な入口：「未確認」「Claude Code（種別未確認）」でない値のうち、最も新しく点検した端末のもの。無ければ種別未確認、それも無ければ未確認
// Google接続・Box接続：RANK の順で最も上の値。無ければ未確認
// 月次報告_直近提出月：最も新しい月
function mergeDevices_(devs) {
  devs = devs.slice().sort(function (a, b) { return String(b.checkedAt).localeCompare(String(a.checkedAt)); });
  var vals = function (k) { return devs.map(function (d) { return (d.values || {})[k]; }).filter(function (v) { return v !== undefined && v !== null; }); };
  var out = {};
  Object.keys(COLUMNS).forEach(function (col) {
    var v = vals(col);
    if (col === 'OS') {
      if (v.indexOf('Mac・Windows') >= 0) { out[col] = 'Mac・Windows'; return; }
      var os = ['Mac', 'Windows'].filter(function (x) { return v.indexOf(x) >= 0; });
      out[col] = os.length ? os.join('・') : UNKNOWN;
    } else if (/導入$/.test(col)) {
      out[col] = v.indexOf('済') >= 0 ? '済' : (v.length && v.every(function (x) { return x === '未'; }) ? '未' : UNKNOWN);
    } else if (col === '主な入口') {
      var sure = v.filter(function (x) { return x !== UNKNOWN && x !== 'Claude Code（種別未確認）'; });
      out[col] = sure.length ? sure[0] : (v.indexOf('Claude Code（種別未確認）') >= 0 ? 'Claude Code（種別未確認）' : UNKNOWN);
    } else if (RANK[col]) {
      var hit = RANK[col].filter(function (x) { return v.indexOf(x) >= 0; });
      out[col] = hit.length ? hit[0] : UNKNOWN;
    } else if (col === '月次報告_直近提出月') {
      var ms = v.filter(function (x) { return MONTH_RE.test(x); }).sort();
      out[col] = ms.length ? ms[ms.length - 1] : null;
    }
  });
  return out;
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
