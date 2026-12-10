# AI活用の月次報告

作成日：2026-11-13
改訂日：2026-12-10

各メンバーの端末で、前月の Claude Code の使い方を Claude が自動でまとめ、Box の `Projects/センター共通/AI活用/月次報告/<YYYY-MM>/<氏名>.md` に置く。報告は CRPC の業務メンバー全員が読める。人事評価には使わない。

- 入れ方：crpc-tools を最新にして install.bat（Mac は install.command）を実行する。途中で「月次報告に使う氏名」を聞かれたら、漢字で空白なしに入れる（2回目以降は聞かれない）。これで毎日 10:00 の定期実行が登録される（Windows はタスク スケジューラの「CRPC AI活用 月次報告」、Mac は launchd の `jp.crpc.monthly-report`）
- 手で動かすときは Claude Code で `/monthly-claude-report`
- 本体は他の組織と共有する claude-toolkit の `tools/monthly-report/`（`vendor/claude-toolkit`）で、動き・載せる範囲・複数の端末の扱いはそこの README.md が正本。CRPC に固有の値（置き先の Box のフォルダ・アカウント・読む人）はこのフォルダの `profile.json` が持つ
- 定期実行と `/monthly-claude-report` は、このフォルダの `run.mjs` を呼ぶ。`run.mjs` は本体を動かした後に、端末の環境の点検（`envcheck.mjs`）を動かす。定期実行をこの入口へ向けるのは、install が `register.py` の直後に呼ぶ `schedule.py`（本体の `register.py` を単独で実行し直したときは `schedule.py` も実行し直す）

## 端末の環境の点検

メンバー一覧（Google Sheets「CRPC AI活用 メンバー一覧」の「メンバー」タブ）の環境の列を、聞いて回らずに埋めるため。結果が届くことで、月次報告の定期実行が各端末で起動できていることも確かめられる。

- 月に1回（前月の分として）、読み取りだけで点検する（`envcheck.mjs`）。設定の変更・インストール・削除はしない。手元の `~/.config/crpc/monthly-report/env/<氏名>_<端末名>.json` に書く。ファイルや会話の中身、認証情報、パス、MCP サーバーの名前は入れない。項目と判定は `envcheck.mjs` の各関数の上が正本
- 送り先があれば、氏名・端末名・時刻・値だけを一覧の受け口（`gas/MemberList_envReceiver`、Apps Script の Web アプリ）へ送る。受け口は合言葉を確かめ、値が Master タブの選択肢にあるかを確かめ、氏名の行の自動の列だけを書く。書き方の規則は `MemberList_envReceiver.gs` の冒頭が正本
- 送り先（受け口の URL と合言葉）はリポジトリに入れず、各端末の `~/.config/crpc/envcheck-endpoint.json` に置く。インストーラが一度だけ聞く（後から入れるときは `python monthly-report/schedule.py --endpoint "<URL> <合言葉>"`）。送り先が無ければ送らず、手元に書くだけにする
- 試験：`node monthly-report/envcheck.mjs --print-request` で送る形を合言葉を伏せて出す。受け口は `node monthly-report/test/gas-receiver.test.mjs` で、偽のシートに対して確かめる

### メンバーの確かめ方

1. crpc-tools を更新し（トップの README.md「更新」）、インストーラを実行し直す。最後に「月次報告の後に端末の環境の点検もします」と出る。点検の送り先を聞かれたら、管理者から届いた1行を貼る（まだ届いていなければ Enter）
2. Claude Code で `/monthly-claude-report` と打つ（月次報告を手で1回動かす。前月の報告を置き済みなら作り直さず、点検だけが動く）
3. 出力の最後の行で確かめる。「一覧へ送りました」なら届いている。「送り先が設定されていない」なら、手元に点検の結果があれば起動はできている。「送れませんでした」「受け取りませんでした」なら、その行を管理者に伝える

### 受け口の公開（オーナー）

一覧の編集権限がある人が1回行う。Apps Script はその人の権限で一覧に書く。

1. 一覧のスプレッドシートで「拡張機能」→「Apps Script」を開き、「プロジェクトの設定」のスクリプト ID を写す
2. `monthly-report/gas/MemberList_envReceiver/.clasp.json` に `{ "scriptId": "<スクリプト ID>", "rootDir": "." }` と書いてコミットする（`~/.claude/GAS-CLASP.md`）
3. そのフォルダで `clasp login`（一覧の編集権限があるアカウント）の後に `clasp push`
4. Apps Script の「プロジェクトの設定」→「スクリプト プロパティ」に `TOKEN` を足し、値に合言葉（`openssl rand -hex 16` などで作った文字列）を入れる
5. 「デプロイ」→「新しいデプロイ」→ 種類「ウェブアプリ」、次のユーザーとして実行「自分」、アクセスできるユーザー「全員」でデプロイし、承認する。出た URL をブラウザで開いて `{"ok":true,"service":"crpc-envcheck"}` が出れば公開できている
6. 「URL 合言葉」の1行を、リポジトリやメンバー全員が見える場所を避けてメンバーに配る
7. コードを直したら `clasp push` の後、「デプロイを管理」→ 編集 → バージョン「新バージョン」で出し直す（URL は変わらない）。合言葉を変えたら配り直す

設計の考え方は、齋藤側の設計文書（utokyo の `CRPC/claude-adoption/usage-monthly-report-design.md`）にある。
