#!/usr/bin/env node
// CRPC の月次報告の入口。定期実行と /monthly-claude-report はここを呼ぶ（install.py が schedule.py で向け直す）。
// 1. 本体（vendor/claude-toolkit/tools/monthly-report/run.mjs）を同じ引数で動かす
// 2. その後に端末の環境の点検（envcheck.mjs）を動かす。月に1回だけ点検し、送り先があればメンバー一覧の受け口（gas/）へ送る
//
//   node run.mjs                       前月の報告（本体）と点検
//   node run.mjs --env-only            点検だけ（本体を動かさない。報告を作らず、報告を Box に置かない）
//   node run.mjs --env-only --force    点検をやり直して送り直す
//   ほかの引数（--status・--month・--force・--no-upload など）は本体へそのまま渡す。--status のときは点検せず、--no-upload のときは点検を送らない
//
// --profile を省くと、このフォルダの profile.json を使う。
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const has = (k) => args.includes(k);
const i = args.indexOf("--profile");
const profile = i >= 0 ? args[i + 1] : path.join(HERE, "profile.json");
const rest = args.filter((a, j) => !(i >= 0 && (j === i || j === i + 1)) && a !== "--env-only");
const node = (script, a) => spawnSync(process.execPath, [script, "--profile", profile, ...a], { stdio: "inherit" }).status ?? 1;

let status = 0;
if (!has("--env-only")) status = node(path.join(HERE, "..", "vendor", "claude-toolkit", "tools", "monthly-report", "run.mjs"), rest);
if (!has("--status")) {
  const envArgs = [];
  if (has("--env-only") && has("--force")) envArgs.push("--force");
  if (has("--no-upload")) envArgs.push("--no-send");
  const m = args.indexOf("--month");
  if (m >= 0) envArgs.push("--month", args[m + 1]);
  const s = node(path.join(HERE, "envcheck.mjs"), envArgs);
  status ||= s;
}
process.exit(status);
