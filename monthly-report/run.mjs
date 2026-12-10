#!/usr/bin/env node
// 2026-12-05 より前に登録した定期実行の入口。本体は vendor/claude-toolkit/tools/monthly-report/run.mjs に移した。
// install をもう一度実行すると、定期実行は本体を直接呼ぶ形に登録し直される。全員が登録し直したらこのファイルは消す。
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const r = spawnSync(process.execPath, [
  path.join(HERE, "..", "vendor", "claude-toolkit", "tools", "monthly-report", "run.mjs"),
  "--profile", path.join(HERE, "profile.json"), ...process.argv.slice(2),
], { stdio: "inherit" });
process.exit(r.status ?? 1);
