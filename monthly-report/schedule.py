#!/usr/bin/env python3
"""月次報告の定期実行と /monthly-claude-report の入口を、このフォルダの run.mjs（本体の後に端末の環境の点検をする）へ向け直す。

install.py が、本体の register.py で定期実行を登録した直後に呼ぶ。何度実行しても同じ状態になる。

  python schedule.py                            向け直し、点検の送り先が無ければ聞く（画面で入力できないときは聞かない）
  python schedule.py --endpoint "<URL> <合言葉>"   点検の送り先を書く（管理者が配る1行。空白で区切る）

register.py は本体の run.mjs を直接呼ぶ形で登録するので、その登録の中の run.mjs の場所だけを差し替える。
タスク名（Windows）とラベル（Mac）は register.py の決め方（profile の org・id から作る）に合わせている。
register.py を単独でもう一度実行すると本体を直接呼ぶ形に戻るので、そのときはこれも実行し直す。
"""

import json
import os
import platform
import plistlib
import shutil
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
RUN = HERE / "run.mjs"
PROFILE = HERE / "profile.json"
P = json.loads(PROFILE.read_text(encoding="utf-8"))
CONF_DIR = Path.home() / ".config" / P["id"]
CONF = CONF_DIR / "monthly-report.json"
ENDPOINT = CONF_DIR / "envcheck-endpoint.json"  # 点検の送り先（一覧の受け口の URL と合言葉）。リポジトリに入れない
TASK = f"{P['org']} AI活用 月次報告"  # register.py の TASK と同じ
LABEL = f"jp.{P['id']}.monthly-report"  # register.py の LABEL と同じ


def mac():
    plist = Path.home() / "Library" / "LaunchAgents" / f"{LABEL}.plist"
    if not plist.is_file():
        return False, "定期実行（launchd）が登録されていない"
    d = plistlib.loads(plist.read_bytes())
    d["ProgramArguments"] = [d["ProgramArguments"][0], str(RUN), "--profile", str(PROFILE)]
    d["WorkingDirectory"] = str(HERE)
    uid = os.getuid()
    subprocess.run(["launchctl", "bootout", f"gui/{uid}/{LABEL}"], capture_output=True)
    plist.write_bytes(plistlib.dumps(d))
    r = subprocess.run(["launchctl", "bootstrap", f"gui/{uid}", str(plist)], capture_output=True, text=True)
    return r.returncode == 0, r.stderr.strip()


def windows(node):
    # 日本語のタスク名は PowerShell のスクリプトをファイルに書いてから渡す（引数で渡すと崩れる。register.py と同じ）
    ps1 = CONF_DIR / "schedule-monthly-report.ps1"
    ps1.write_text(f"""
if (-not (Get-ScheduledTask -TaskName '{TASK}' -ErrorAction SilentlyContinue)) {{ exit 3 }}
$action = New-ScheduledTaskAction -Execute '{node}' -Argument '"{RUN}" --profile "{PROFILE}"' -WorkingDirectory '{HERE}'
Set-ScheduledTask -TaskName '{TASK}' -Action $action | Out-Null
""", encoding="utf-8-sig")
    shell = shutil.which("pwsh") or shutil.which("powershell")
    r = subprocess.run([shell, "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", str(ps1)], capture_output=True, text=True)
    ps1.unlink(missing_ok=True)
    if r.returncode == 3:
        return False, "定期実行（タスク スケジューラ）が登録されていない"
    return r.returncode == 0, (r.stderr or r.stdout).strip()


def set_endpoint():
    """点検の送り先を ~/.config/<id>/envcheck-endpoint.json に書く。--endpoint で渡すか、無ければ画面で聞く"""
    line = None
    if "--endpoint" in sys.argv:
        i = sys.argv.index("--endpoint")
        line = sys.argv[i + 1] if i + 1 < len(sys.argv) else ""
    elif not ENDPOINT.is_file() and sys.stdin.isatty():
        try:
            line = input("端末の環境の点検の送り先（管理者が配る「URL 合言葉」の1行。まだ無ければ Enter）: ")
        except EOFError:
            line = ""
    if line is None:
        return
    parts = line.split()
    if len(parts) != 2 or not parts[0].startswith("https://script.google.com/"):
        if line.strip():
            print("⚠️  送り先は「https://script.google.com/... 合言葉」の形で入れてください。今回は書きません")
        else:
            print("ℹ️  点検の送り先は空のままです。点検の結果は手元にだけ置きます")
        return
    ENDPOINT.write_text(json.dumps({"url": parts[0], "token": parts[1]}, ensure_ascii=False, indent=2), encoding="utf-8")
    try:
        os.chmod(ENDPOINT, 0o600)
    except OSError:
        pass
    print("✅ 点検の送り先を書きました")


def main():
    try:
        conf = json.loads(CONF.read_text(encoding="utf-8"))
    except Exception:
        print("ℹ️  月次報告の設定が無いので、端末の環境の点検は入れません")
        return
    ok, err = windows(conf.get("node") or "node") if platform.system() == "Windows" else mac()
    if not ok:
        print(f"⚠️  定期実行を端末の環境の点検つきに向け直せませんでした：{err[:300]}")
        return
    conf["run"] = str(RUN)  # /monthly-claude-report もこの入口を呼ぶ
    CONF.write_text(json.dumps(conf, ensure_ascii=False, indent=2), encoding="utf-8")
    print("✅ 定期実行は、月次報告の後に端末の環境の点検（月に1回・読み取りだけ）もします")
    set_endpoint()


if __name__ == "__main__":
    main()
