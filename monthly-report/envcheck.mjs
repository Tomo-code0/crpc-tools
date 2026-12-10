#!/usr/bin/env node
// 端末の環境の点検（CRPC）。月次報告の定期実行の後に、本体の run.mjs が profile の afterRun として呼ぶ
// （claude-toolkit の tools/monthly-report/README.md「4.2.」）。点検は読み取りだけで、設定の変更・インストール・削除をしない。
//
//   node envcheck.mjs                     その月の点検がまだなら点検し、送り先があれば一覧の受け口（gas/）へ送る
//   node envcheck.mjs --force             済んでいても点検し直して送り直す
//   node envcheck.mjs --no-send           点検だけで送らない（本体から --no-upload で呼ばれたときも同じ）
//   node envcheck.mjs --print             点検の結果を標準出力に出すだけ（記録も送信もしない）
//   node envcheck.mjs --print-request     送るリクエストの形を、合言葉を伏せて標準出力に出すだけ（試験用）
//   node envcheck.mjs --fetch-endpoint    送り先を Box（profile の envEndpointBox）から取り直す（インストーラが呼ぶ）
//   node envcheck.mjs --set-endpoint "<URL> <合言葉>"   送り先を手で書く（Box から取れないとき）
//   --profile <file>（省くとこのフォルダの profile.json）・--month YYYY-MM（省くと前月）
//
// 結果は ~/.config/<id>/monthly-report/env/<氏名>_<端末名>.json、点検した月と送った時刻は同じフォルダの env-state.json
// （月次報告本体の state.json には書かない）。送り先は ~/.config/<id>/envcheck-endpoint.json の url と token で、
// リポジトリに入れない。無ければ、または受け口に合言葉が違うと言われたら、Box の envEndpointBox から取り直す
// （月次報告と同じ box.py・同じアカウント）。取れなければ送らず、手元に書くだけにする。送れなかった月は次の実行でやり直す。
// 試験では環境変数 ENVCHECK_URL・ENVCHECK_TOKEN が送り先に勝つ。
// 書き出すのは選択肢の値と、判定に使った手がかりの種類だけ。ファイルや会話の中身、認証情報、トークン、
// パス、MCP サーバーの名前は入れない。手がかりで確かに決められない項目は「未確認」にし、推測で埋めない。
// 受け口へ送るのは氏名・端末名・時刻・値だけ（手がかりは手元のファイルにだけ書く）。
// Mac の定期実行は、このファイル1本だけを写して動かす（本体の register.py）ので、ほかのファイルを読まない。
//
// 値は組織の一覧（Google Sheets）の「Master」タブの選択肢に合わせる。判定の根拠は各関数の上に書く。
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const UNKNOWN = "未確認";
const home = os.homedir();
const isWin = process.platform === "win32";
const exists = (p) => { try { fs.statSync(p); return true; } catch { return false; } };
const readJson = (p) => { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return null; } };
// CLAUDE_CONFIG_DIR は見ない。Orca の中の Claude Code はそれを Orca の設定の置き場に向けるので、手で動かしたときと
// 定期実行（launchd・タスク スケジューラには無い）とで答えが変わる。インストーラが配線するのは ~/.claude
const CLAUDE_DIR = path.join(home, ".claude");
// ~/.claude.json（Claude Code の利用者ごとの状態）。MCP サーバーと claude.ai のコネクタの記録を読む
const claudeJson = () => readJson(path.join(home, ".claude.json"));

// PATH の上にそのコマンドがあるか（実行はしない）
function onPath(name) {
  const exts = isWin ? (process.env.PATHEXT || ".EXE;.CMD;.BAT").split(";").concat([""]) : [""];
  for (const dir of (process.env.PATH || "").split(path.delimiter)) {
    if (!dir) continue;
    for (const e of exts) { const p = path.join(dir, name + e.toLowerCase()); if (exists(p)) return p; const q = path.join(dir, name + e); if (exists(q)) return q; }
  }
  return null;
}

// OS：この端末の OS だけ。複数の端末を1行にまとめる（Mac・Windows）のは集める側
function osKind() {
  if (process.platform === "darwin") return { value: "Mac", basis: ["process.platform"] };
  if (isWin) return { value: "Windows", basis: ["process.platform"] };
  return { value: UNKNOWN, basis: ["process.platform が Mac・Windows でない"] };
}

// ClaudeCode導入
// 済：月次報告の設定（register.py が見つけた claude の場所）・PATH・~/.local/bin のどれかに claude の実体がある、
//     または VS Code の拡張（~/.vscode/extensions/anthropic.claude-code-*）がある
// 未：上のどれも無く、~/.claude も無い
// 未確認：実体は見つからないが ~/.claude はある（別の場所に入れた・消した後のどちらか決められない）
function claudeCode(conf) {
  const basis = [];
  if (conf.claude && exists(conf.claude)) basis.push("月次報告の設定にある claude の場所");
  if (onPath("claude")) basis.push("PATH の claude");
  if (exists(path.join(home, ".local", "bin", isWin ? "claude.exe" : "claude"))) basis.push("~/.local/bin の claude");
  try {
    if (fs.readdirSync(path.join(home, ".vscode", "extensions")).some((n) => n.startsWith("anthropic.claude-code"))) basis.push("VS Code の拡張 anthropic.claude-code");
  } catch {}
  if (basis.length) return { value: "済", basis };
  if (!exists(CLAUDE_DIR)) return { value: "未", basis: ["claude の実体も ~/.claude も無い"] };
  return { value: UNKNOWN, basis: ["~/.claude はあるが claude の実体が見つからない"] };
}

// 主な入口：セッションの記録（~/.claude/projects の jsonl）の各行の entrypoint を、その月の人の依頼の数で数える。
// cli（端末・Orca の中の Claude Code）と claude-vscode（VS Code の拡張）の多いほう。数え方は claude-usage と同じ欄。
// どちらも無く sdk-cli（claude -p の自動実行）などだけなら「Claude Code（種別未確認）」、記録が無ければ「未確認」。
// Cowork と claude.ai の画面は端末の記録に残らないので出さない
function entry(month) {
  if (!/^\d{4}-\d{2}$/.test(month || "")) return { value: UNKNOWN, basis: ["月の指定が無い"] };
  const [y, m] = month.split("-").map(Number);
  const from = new Date(y, m - 1, 1).getTime(), to = new Date(y, m, 1).getTime();
  const count = {};
  const walk = (dir) => {
    let ents = [];
    try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { if (e.name !== "subagents") walk(p); continue; }
      if (!e.name.endsWith(".jsonl")) continue;
      try { if (fs.statSync(p).mtimeMs < from) continue; } catch { continue; }
      let text = "";
      try { text = fs.readFileSync(p, "utf8"); } catch { continue; }
      for (const line of text.split("\n")) {
        if (!line.includes('"entrypoint"') || !line.includes('"type":"user"')) continue;
        let r; try { r = JSON.parse(line); } catch { continue; }
        if (r.type !== "user" || r.isSidechain || r.isMeta || !r.entrypoint) continue;
        const t = Date.parse(r.timestamp);
        if (!(t >= from && t < to)) continue;
        count[r.entrypoint] = (count[r.entrypoint] || 0) + 1;
      }
    }
  };
  walk(path.join(CLAUDE_DIR, "projects"));
  const cli = count["cli"] || 0, vs = count["claude-vscode"] || 0;
  const total = Object.values(count).reduce((a, b) => a + b, 0);
  const basis = [`${month} のセッションの記録の entrypoint（cli ${cli}・claude-vscode ${vs}・その他 ${total - cli - vs}）`];
  if (cli || vs) return { value: cli >= vs ? "Claude Code（CLI）" : "Claude Code（VS Code）", basis };
  if (total) return { value: "Claude Code（種別未確認）", basis };
  return { value: UNKNOWN, basis: [`${month} のセッションの記録が無い`] };
}

// 配布リポジトリ（crpc-tools など）の導入
// 済：~/.claude/.wired-by（claude-toolkit の install.py が書く配線元の記録）の label が profile.installLabel と同じ
// 未：.wired-by が無い（配布物のインストーラが claude-toolkit を配置していない）
// 未確認：profile に installLabel が無い、または別の配線元が記録されている（後から別の入れ方で上書きされた）
function distribution(profile) {
  if (!profile.installLabel) return { value: UNKNOWN, basis: ["組織の設定に installLabel が無い"] };
  const marker = readJson(path.join(CLAUDE_DIR, ".wired-by"));
  if (!marker) return { value: exists(path.join(CLAUDE_DIR, ".wired-by")) ? UNKNOWN : "未", basis: ["~/.claude/.wired-by"] };
  if (marker.label === profile.installLabel) return { value: "済", basis: ["~/.claude/.wired-by の label"] };
  return { value: UNKNOWN, basis: ["~/.claude/.wired-by の label が別の配線元"] };
}

// Orca導入：Mac は /Applications か ~/Applications の Orca.app、Windows は %LOCALAPPDATA%\Programs\orca、どちらも PATH の orca。
// 済：どれかがある。未：Mac・Windows でどれも無い。それ以外の OS は未確認
function orca() {
  const basis = [];
  if (process.platform === "darwin") {
    if (exists("/Applications/Orca.app")) basis.push("/Applications/Orca.app");
    if (exists(path.join(home, "Applications", "Orca.app"))) basis.push("~/Applications/Orca.app");
  }
  if (isWin && process.env.LOCALAPPDATA && exists(path.join(process.env.LOCALAPPDATA, "Programs", "orca"))) basis.push("%LOCALAPPDATA%\\Programs\\orca");
  if (onPath("orca")) basis.push("PATH の orca");
  if (basis.length) return { value: "済", basis };
  if (process.platform === "darwin" || isWin) return { value: "未", basis: ["Orca.app・orca コマンドが無い"] };
  return { value: UNKNOWN, basis: ["Mac・Windows でない"] };
}

// Claude Code に登録した MCP サーバー（~/.claude.json の利用者の mcpServers と、プロジェクトごとの mcpServers）。
// 名前・コマンド・引数・URL をつないだ文字列の配列で返す（書き出しには入れない）
function mcpServers(cj) {
  const res = [];
  const add = (servers) => {
    for (const [name, s] of Object.entries(servers || {})) res.push([name, s && s.command, ...((s && s.args) || []), s && s.url].filter(Boolean).join(" "));
  };
  add(cj && cj.mcpServers);
  for (const p of Object.values((cj && cj.projects) || {})) add(p && p.mcpServers);
  return res;
}
// claude.ai のコネクタ（組織が claude.ai で用意するもの）を Claude Code で一度でも使った記録。
// ~/.claude.json の claudeAiMcpEverConnected に「claude.ai <コネクタ名>」が残る。今つながっているかは確かめない（ネットワークに出ない）
const everConnected = (cj) => (cj && Array.isArray(cj.claudeAiMcpEverConnected) ? cj.claudeAiMcpEverConnected : []);

// Google接続（Claude と Google の接続）
// 自前MCP：登録した MCP サーバーの名前・コマンド・引数に google・gmail・gdrive・calendar・sheets・workspace がある
// 組織コネクタ：claudeAiMcpEverConnected に claude.ai の Google 系（Gmail・Google Drive・Google Calendar など）がある
// 無：どちらも無い。両方あれば自前MCP を値にし、手がかりには両方を書く。~/.claude.json を読めなければ未確認
function google(cj) {
  if (!cj) return { value: UNKNOWN, basis: ["~/.claude.json を読めない"] };
  const basis = [];
  if (mcpServers(cj).some((s) => /google|gmail|gdrive|gcal|calendar|sheets|workspace/i.test(s))) basis.push("自前MCP：登録した MCP サーバー");
  if (everConnected(cj).some((n) => /^claude\.ai (Google|Gmail)/i.test(n))) basis.push("組織コネクタ：claudeAiMcpEverConnected");
  if (!basis.length) return { value: "無", basis: ["MCP サーバーにも claudeAiMcpEverConnected にも Google 系が無い"] };
  return { value: basis[0].startsWith("自前MCP") ? "自前MCP" : "組織コネクタ", basis };
}

// Box接続
// box（claude-toolkit）：~/.config/box/<アカウント>.json がある（tools/box のログインで作られる。中身は読まない）
// 旧Box CLI：PATH の box が npm の @box/cli を指す、または ~/.box（Box CLI の設定の置き場）がある
// 組織コネクタ：claudeAiMcpEverConnected に claude.ai Box がある
// 接続あり（経路未確認）：上のどれでもないが、登録した MCP サーバーの名前などに box がある
// 無：どれも無い。複数あれば上の順で先のものを値にし、手がかりにはすべて書く
function box(cj) {
  const basis = [];
  let accounts = [];
  try { accounts = fs.readdirSync(path.join(home, ".config", "box")).filter((n) => n.endsWith(".json") && !n.startsWith(".")); } catch {}
  if (accounts.length) basis.push(`box（claude-toolkit）：~/.config/box のアカウント ${accounts.length} 件`);
  let real = "";
  const p = onPath("box");
  try { if (p) real = fs.realpathSync(p); } catch {}
  let cliShim = false; // Windows の npm は box.cmd という小さな呼び出し口を置くので、中身に @box/cli があるかを見る
  if (p && isWin && /\.cmd$/i.test(p)) { try { cliShim = /@box[\\/]cli/i.test(fs.readFileSync(p, "utf8")); } catch {} }
  if (/@box[\\/]cli/i.test(real) || cliShim || exists(path.join(home, ".box"))) basis.push("旧Box CLI：@box/cli の box か ~/.box");
  if (everConnected(cj).some((n) => /^claude\.ai Box$/i.test(n))) basis.push("組織コネクタ：claudeAiMcpEverConnected");
  if (basis.length) return { value: basis[0].split("：")[0], basis };
  if (mcpServers(cj).some((s) => /\bbox\b/i.test(s))) return { value: "接続あり（経路未確認）", basis: ["登録した MCP サーバー"] };
  if (!cj) return { value: UNKNOWN, basis: ["~/.claude.json を読めない"] };
  return { value: "無", basis: ["~/.config/box・@box/cli・~/.box・claude.ai Box の記録が無い"] };
}

// 月次報告_直近提出月：この端末が自分の分を Box に置いた月（run.mjs の state.json の uploaded）の最も新しいもの。YYYY/MM
function lastSubmitted(uploaded) {
  const months = Object.keys(uploaded || {}).filter((m) => /^\d{4}-\d{2}$/.test(m)).sort();
  if (!months.length) return { value: null, basis: ["この端末から置いた報告が無い"] };
  return { value: months.at(-1).replace("-", "/"), basis: ["月次報告の記録（state.json の uploaded）"] };
}

// 点検の結果を作る。month は「主な入口」を数える月（月次報告の前月）
function checkEnv({ profile, conf, host, month, uploaded }) {
  const cj = claudeJson();
  const items = {
    "OS": osKind(),
    "主な入口": entry(month),
    "ClaudeCode導入": claudeCode(conf),
    [`${profile.installLabel || "配布リポジトリ"}導入`]: distribution(profile),
    "Orca導入": orca(),
    "Google接続": google(cj),
    "Box接続": box(cj),
    "月次報告_直近提出月": lastSubmitted(uploaded),
  };
  return {
    schema: 1,
    org: profile.id,
    name: conf.name,
    host,
    checkedAt: new Date().toISOString(),
    entryMonth: month,
    values: Object.fromEntries(Object.entries(items).map(([k, v]) => [k, v.value])),
    basis: Object.fromEntries(Object.entries(items).map(([k, v]) => [k, v.basis])),
  };
}

// ここから実行の部分
const HERE = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const has = (k) => args.includes(k);
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
const PROFILE_PATH = opt("--profile") || path.join(HERE, "profile.json");
const profile = readJson(PROFILE_PATH);
if (!profile || !profile.id) { console.error(`組織の設定（--profile）を読めません：${PROFILE_PATH}`); process.exit(1); }
// 置き場は月次報告本体（vendor/claude-toolkit/tools/monthly-report/run.mjs）と同じ。環境変数も同じものを試験に使う
const CONF_DIR = process.env.MONTHLY_REPORT_HOME || path.join(home, ".config", profile.id);
const STATE_DIR = path.join(CONF_DIR, "monthly-report");
const conf = readJson(path.join(CONF_DIR, "monthly-report.json")) || {};
const reportState = readJson(path.join(STATE_DIR, "state.json")) || {};
const HOST = (process.env.MONTHLY_REPORT_HOST || os.hostname()).replace(/\.local$/i, "").replace(/[^A-Za-z0-9-]+/g, "-").slice(0, 40) || "pc";
const now = new Date();
const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
const month = opt("--month") || `${prev.getFullYear()}-${String(prev.getMonth() + 1).padStart(2, "0")}`;
const check = () => checkEnv({ profile, conf, host: HOST, month, uploaded: reportState.uploaded });

// 送り先（受け口の URL と合言葉）。手元の envcheck-endpoint.json が正、無ければ Box から取る
const ENDPOINT = path.join(CONF_DIR, "envcheck-endpoint.json");
const endpoint = () => {
  const f = readJson(ENDPOINT) || {};
  return { url: process.env.ENVCHECK_URL || f.url || "", token: process.env.ENVCHECK_TOKEN || f.token || "" };
};
const validEndpoint = (e) => e && typeof e.url === "string" && e.url.startsWith("https://script.google.com/") && typeof e.token === "string" && /^\S{8,}$/.test(e.token);
function saveEndpoint(e) {
  fs.mkdirSync(CONF_DIR, { recursive: true });
  fs.writeFileSync(ENDPOINT, JSON.stringify({ url: e.url, token: e.token }, null, 2) + "\n", { encoding: "utf8", mode: 0o600 });
  try { fs.chmodSync(ENDPOINT, 0o600); } catch {}
}
// Box の profile.envEndpointBox = { folder, name } のファイル（{ "url": ..., "token": ... }）を読み、手元に書く。
// box.py と Python は、本体から呼ばれたときは本体が渡す場所、単独のときは vendor の claude-toolkit と各自の設定のもの
function fetchEndpoint() {
  const eb = profile.envEndpointBox;
  if (!eb || !eb.folder || !eb.name) return "組織の設定に envEndpointBox が無い";
  const py = process.env.MONTHLY_REPORT_PYTHON || conf.python || (isWin ? "python" : "python3");
  const boxScript = process.env.MONTHLY_REPORT_BOX_SCRIPT || path.join(HERE, "..", "vendor", "claude-toolkit", "tools", "box", "box.py");
  const box = (a) => spawnSync(py, [boxScript, profile.boxAccount, ...a], { encoding: "utf8", timeout: 120000, windowsHide: true });
  const ls = box(["items", String(eb.folder), "--fields", "type,id,name"]);
  if (ls.error || ls.status !== 0) return `Box のフォルダを読めない（${String(ls.error || ls.stderr || "").trim().slice(0, 150)}）`;
  let file;
  try { file = JSON.parse(ls.stdout).find((x) => x.type === "file" && x.name === eb.name); } catch { return "Box の応答を読めない"; }
  if (!file) return `Box のフォルダに ${eb.name} が無い`;
  const tmp = path.join(STATE_DIR, "work", `endpoint-${process.pid}.json`);
  fs.mkdirSync(path.dirname(tmp), { recursive: true });
  try {
    const dl = box(["download", file.id, tmp]);
    if (dl.error || dl.status !== 0) return `${eb.name} を読めない`;
    const e = readJson(tmp);
    if (!validEndpoint(e)) return `${eb.name} の形が違う（url は https://script.google.com/ で始め、token は空白なしの8文字以上）`;
    saveEndpoint(e);
    return "";
  } finally { try { fs.unlinkSync(tmp); } catch {} }
}

// 受け口へ送る中身。手がかり（basis）は送らない。合言葉は本文に入れる（Apps Script の Web アプリは見出しを読めない）
const payload = (r, token) => ({ token, report: { schema: r.schema, org: r.org, name: r.name, host: r.host, checkedAt: r.checkedAt, entryMonth: r.entryMonth, values: r.values } });

if (has("--print")) { process.stdout.write(JSON.stringify(check(), null, 2) + "\n"); process.exit(0); }
if (has("--fetch-endpoint")) {
  const err = fetchEndpoint();
  console.log(err ? `ℹ️  点検の送り先を Box から取れませんでした：${err}` : "✅ 点検の送り先を Box から取りました");
  process.exit(err ? 1 : 0);
}
if (has("--set-endpoint")) {
  const [url, token, ...more] = String(opt("--set-endpoint") || "").trim().split(/\s+/);
  if (more.length || !validEndpoint({ url, token })) { console.log("⚠️  送り先は「https://script.google.com/... 合言葉」の1行で渡してください。書きませんでした"); process.exit(1); }
  saveEndpoint({ url, token });
  console.log("✅ 点検の送り先を書きました");
  process.exit(0);
}
if (!conf.name) { console.error(`月次報告の設定がありません。${profile.setupHint || ""}`); process.exit(1); }
if (has("--print-request")) {
  const ep = endpoint();
  const body = payload(check(), ep.token ? "（合言葉）" : "");
  process.stdout.write(JSON.stringify({ method: "POST", url: ep.url ? ep.url.replace(/\/s\/[^/]+/, "/s/（伏せる）") : "（送り先なし）", headers: { "Content-Type": "text/plain;charset=utf-8" }, body }, null, 2) + "\n");
  process.exit(0);
}

const LOG = path.join(STATE_DIR, "run.log");
const log = (msg) => {
  const line = `${new Date().toISOString()} [点検] ${msg}`;
  console.log(line);
  try { fs.appendFileSync(LOG, line + "\n", "utf8"); } catch {}
};
const STATE = path.join(STATE_DIR, "env-state.json");
const state = readJson(STATE) || {};
const saveState = () => fs.writeFileSync(STATE, JSON.stringify(state, null, 2), "utf8");
const LOCAL = path.join(STATE_DIR, "env", `${conf.name}_${HOST}.json`);

// 1. 点検する（その月の分がまだのときと --force のとき）
if (!state[month] || !state[month].checkedAt || has("--force")) {
  const r = check();
  fs.mkdirSync(path.dirname(LOCAL), { recursive: true });
  fs.writeFileSync(LOCAL, JSON.stringify(r, null, 2) + "\n", "utf8");
  state[month] = { checkedAt: r.checkedAt };
  saveState();
  log(`${month} の端末の環境を点検しました：${LOCAL}`);
}

// 2. 一覧の受け口（monthly-report/gas/、Apps Script の Web アプリ）へ送る
if (has("--no-send") || has("--no-upload") || state[month].sentAt) process.exit(0);
async function send(ep) {
  try {
    // Web アプリは 302 で結果の URL へ転送する。fetch は転送先を GET で読むので、それが受け口の応答になる
    const res = await fetch(ep.url, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(payload(readJson(LOCAL), ep.token)), redirect: "follow", signal: AbortSignal.timeout(60000) });
    const text = await res.text();
    let ans = null;
    try { ans = JSON.parse(text); } catch {}
    return { status: res.status, ans, text };
  } catch (e) { return { status: 0, ans: null, text: e.message }; }
}
let ep = endpoint();
if (!ep.url || !ep.token) {
  const err = fetchEndpoint();
  ep = endpoint();
  if (!ep.url || !ep.token) { log(`点検の送り先が無いので、結果は手元にだけ置きます（${err}）`); process.exit(0); }
}
let out = await send(ep);
if (out.ans && out.ans.error === "合言葉が違う" && !process.env.ENVCHECK_TOKEN && !fetchEndpoint()) {
  const again = endpoint();
  if (again.token !== ep.token || again.url !== ep.url) out = await send(again); // 合言葉が変わっていたら取り直した送り先で送り直す
}
const ans = out.ans;
if (!(out.status >= 200 && out.status < 300) || !ans || !ans.ok) {
  log(`点検の結果を受け口が受け取りませんでした（次の実行でやり直します）：HTTP ${out.status} ${ans ? ans.error : String(out.text).replace(/\s+/g, " ").slice(0, 150)}`);
  process.exit(1);
}
state[month].sentAt = new Date().toISOString();
saveState();
log(`点検の結果を一覧へ送りました（書いた列：${(ans.written || []).join("・") || "なし（変わりなし）"}${(ans.skipped || []).length ? `、書かなかった列：${ans.skipped.join("・")}` : ""}）`);
