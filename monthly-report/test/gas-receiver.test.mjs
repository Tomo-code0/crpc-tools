// 受け口（gas/MemberList_envReceiver）の doPost を、偽の SpreadsheetApp などで動かして確かめる。シートにもネットにも触らない。
//   node monthly-report/test/gas-receiver.test.mjs
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const code = fs.readFileSync(path.join(HERE, "..", "gas", "MemberList_envReceiver", "MemberList_envReceiver.gs"), "utf8");

// Master タブ（実物の見出しと選択肢を写したもの。2026-12-10 時点）
const MASTER = [
  ["OS", "主な入口", "済・未", "Google接続", "Box接続", "Claude席"],
  ["Mac", "Claude Code（CLI）", "済", "自前MCP", "box（claude-toolkit）", "スタンダード"],
  ["Windows", "Claude Code（VS Code）", "未", "組織コネクタ", "旧Box CLI", "プレミアム"],
  ["Mac・Windows", "Claude Code（種別未確認）", "未確認", "接続あり（経路未確認）", "組織コネクタ", "無"],
  ["未確認", "Cowork", "", "無", "接続あり（経路未確認）", ""],
  ["", "claude.aiの画面", "", "未確認", "無", ""],
  ["", "未確認", "", "", "未確認", ""],
];
const HEAD = ["email_g", "氏名", "所属部門", "OS", "主な入口", "ClaudeCode導入", "Google接続", "Box接続", "crpc-tools導入", "Orca導入", "月次報告_直近提出月", "Claude席", "確認日"];

function setup(rows) {
  const grid = { "Master": MASTER.map((r) => [...r]), "メンバー": [HEAD, ...rows].map((r) => [...r]) };
  const writes = [];
  const sheet = (name) => ({
    getDataRange: () => ({ getValues: () => grid[name].map((r) => [...r]), getDisplayValues: () => grid[name].map((r) => r.map((v) => (v instanceof Date ? `${v.getFullYear()}/${String(v.getMonth() + 1).padStart(2, "0")}` : String(v)))) }),
    getRange: (r, c) => ({ setValue: (v) => { writes.push([r, c, v]); grid[name][r - 1][c - 1] = typeof v === "string" && v.startsWith("'") ? v.slice(1) : v; } }),
  });
  const props = { TOKEN: "aikotoba" };
  const ctx = {
    SpreadsheetApp: { getActiveSpreadsheet: () => ({ getSheetByName: (n) => sheet(n) }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] ?? null, setProperty: (k, v) => { props[k] = v; }, getProperties: () => ({ ...props }) }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    ContentService: { MimeType: { JSON: "json" }, createTextOutput: (s) => ({ setMimeType: () => ({ body: JSON.parse(s) }) }) },
    Date, JSON, Object, String, Number, isNaN,
  };
  vm.createContext(ctx);
  vm.runInContext(code, ctx);
  const post = (body) => ctx.doPost({ postData: { contents: typeof body === "string" ? body : JSON.stringify(body) } }).body;
  return { post, grid, writes, props };
}

const report = (over = {}) => ({
  schema: 1, org: "crpc", name: "試験太郎", host: "test-mac", checkedAt: "2026-12-10T10:00:00.000Z", entryMonth: "2026-11",
  values: { "OS": "Mac", "主な入口": "Claude Code（CLI）", "ClaudeCode導入": "済", "crpc-tools導入": "済", "Orca導入": "未確認", "Google接続": "組織コネクタ", "Box接続": "box（claude-toolkit）", "月次報告_直近提出月": null },
  ...over,
});
const row = () => ["t@example.jp", "試験太郎", "部門", "未確認", "Cowork", "未確認", "未確認", "未確認", "未確認", "未", "", "スタンダード", "2026/11/01"];
const col = (n) => HEAD.indexOf(n);
let n = 0;
const t = (title, fn) => { fn(); n++; console.log(`ok ${n} ${title}`); };

t("合言葉が違えば書かない", () => {
  const s = setup([row()]);
  assert.deepEqual(s.post({ token: "x", report: report() }), { ok: false, error: "合言葉が違う" });
  assert.equal(s.writes.length, 0);
});
t("JSON でない本文は断る", () => {
  assert.equal(setup([row()]).post("not json").ok, false);
});
t("形が違えば断る（端末名に使えない文字）", () => {
  const s = setup([row()]);
  assert.equal(s.post({ token: "aikotoba", report: report({ host: "../x" }) }).error, "点検の形が違う");
});
t("氏名の行が無ければ行を足さずに断る", () => {
  const s = setup([row()]);
  assert.equal(s.post({ token: "aikotoba", report: report({ name: "別人" }) }).error, "一覧に氏名の行が無い");
  assert.equal(s.grid["メンバー"].length, 2);
});
t("自動の列だけを書き、未確認は上書きしない（人の列・確認日は触らない）", () => {
  const s = setup([row()]);
  const a = s.post({ token: "aikotoba", report: report() });
  assert.deepEqual(a, { ok: true, written: ["OS", "主な入口", "ClaudeCode導入", "Google接続", "Box接続", "crpc-tools導入"], skipped: [] });
  const r = s.grid["メンバー"][1];
  assert.equal(r[col("OS")], "Mac");
  assert.equal(r[col("主な入口")], "Claude Code（CLI）");
  assert.equal(r[col("Orca導入")], "未"); // 未確認で上書きしない
  assert.equal(r[col("Claude席")], "スタンダード");
  assert.equal(r[col("確認日")], "2026/11/01");
  assert.ok(s.writes.every(([, c]) => c - 1 >= col("OS") && c - 1 <= col("月次報告_直近提出月")));
});
t("同じ内容をもう一度送っても書かない", () => {
  const s = setup([row()]);
  s.post({ token: "aikotoba", report: report() });
  const before = s.writes.length;
  assert.deepEqual(s.post({ token: "aikotoba", report: report() }).written, []);
  assert.equal(s.writes.length, before);
});
t("選択肢に無い値はその列を書かずに返す", () => {
  const s = setup([row()]);
  const a = s.post({ token: "aikotoba", report: report({ values: { ...report().values, "Box接続": "Dropbox", "月次報告_直近提出月": "2026-11" } }) });
  assert.deepEqual(a.skipped, ["Box接続", "月次報告_直近提出月"]);
  assert.equal(s.grid["メンバー"][1][col("Box接続")], "未確認");
});
t("2台目の Windows の端末で OS が Mac・Windows になり、済は未で戻らない", () => {
  const s = setup([row()]);
  s.post({ token: "aikotoba", report: report() });
  const a = s.post({ token: "aikotoba", report: report({ host: "test-win", checkedAt: "2026-12-11T10:00:00.000Z", values: { ...report().values, "OS": "Windows", "crpc-tools導入": "未", "Google接続": "自前MCP" } }) });
  const r = s.grid["メンバー"][1];
  assert.equal(r[col("OS")], "Mac・Windows");
  assert.equal(r[col("crpc-tools導入")], "済");
  assert.equal(r[col("Google接続")], "自前MCP");
  assert.deepEqual(a.written, ["OS", "Google接続"]);
});
t("種別未確認は、セルに値があれば上書きしない", () => {
  const s = setup([row()]);
  s.post({ token: "aikotoba", report: report({ values: { "主な入口": "Claude Code（種別未確認）" } }) });
  assert.equal(s.grid["メンバー"][1][col("主な入口")], "Cowork");
});
t("直近提出月は文字のまま書き、日付のセルには日付で書く", () => {
  const s = setup([row()]);
  s.post({ token: "aikotoba", report: report({ values: { "月次報告_直近提出月": "2026/11" } }) });
  assert.deepEqual(s.writes.at(-1), [2, col("月次報告_直近提出月") + 1, "'2026/11"]);
  const r2 = row(); r2[col("月次報告_直近提出月")] = new Date(2026, 9, 1);
  const s2 = setup([r2]);
  s2.post({ token: "aikotoba", report: report({ values: { "月次報告_直近提出月": "2026/11" } }) });
  const v = s2.writes.at(-1)[2];
  assert.ok(v instanceof Date && v.getFullYear() === 2026 && v.getMonth() === 10 && v.getDate() === 1);
});
t("120日より前に点検した端末は合わせない", () => {
  const s = setup([row()]);
  s.props["dev\t試験太郎\told-win"] = JSON.stringify({ checkedAt: "2026-01-01T00:00:00.000Z", values: { "OS": "Windows" } });
  s.post({ token: "aikotoba", report: report() });
  assert.equal(s.grid["メンバー"][1][col("OS")], "Mac");
});
t("合言葉が未設定なら断る", () => {
  const s = setup([row()]);
  delete s.props.TOKEN;
  assert.equal(s.post({ token: "", report: report() }).ok, false);
});
console.log(`すべて通過（${n} 件）`);
