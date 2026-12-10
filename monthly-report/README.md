# AI活用の月次報告

作成日：2026-11-13
改訂日：2026-12-10

各メンバーの端末で、前月の Claude Code の使い方を Claude が自動でまとめ、Box の `Projects/センター共通/AI活用/月次報告/<YYYY-MM>/<氏名>.md` に置く。報告は CRPC の業務メンバー全員が読める。人事評価には使わない。

- 入れ方：crpc-tools を最新にして install.bat（Mac は install.command）を実行する。途中で「月次報告に使う氏名」を聞かれたら、漢字で空白なしに入れる（2回目以降は聞かれない）。これで毎日 10:00 の定期実行が登録される（Windows はタスク スケジューラの「CRPC AI活用 月次報告」、Mac は launchd の `jp.crpc.monthly-report`）
- 手で動かすときは Claude Code で `/monthly-claude-report`
- 本体は他の組織と共有する claude-toolkit の `tools/monthly-report/`（`vendor/claude-toolkit`）で、動き・載せる範囲・複数の端末の扱いはそこの README.md が正本。CRPC に固有の値（置き先の Box のフォルダ・アカウント・読む人）はこのフォルダの `profile.json` が持つ
- 端末の環境の点検（`envcheck.mjs`）は、`profile.json` の `afterRun` で、本体が月次報告の後に呼ぶ（本体の README.md「4.2. 組織側のスクリプト」）
- `run.mjs` は 2026-12-05 より前に登録した定期実行の入口として残してある。install を実行し直すと本体を直接呼ぶ形に変わる
- Mac は、crpc-tools を `~/Desktop`・`~/Documents` に置いていても定期実行が動くよう、本体が動かすファイルを `~/.config/crpc/monthly-report-app/` に写して動かす（本体の README.md「3.」）。登録と写しは、crpc-tools を更新した後に Claude Code で発言したときにフックが直す（インストーラの再実行は要らない。本体の README.md「3.」）

## 端末の環境の点検

メンバー一覧（Google Sheets「CRPC AI活用 メンバー一覧」の「メンバー」タブ）の環境の列を、聞いて回らずに埋めるため。結果が届くことで、月次報告の定期実行が各端末で起動できていることも確かめられる。

- 月に1回（前月の分として）、読み取りだけで点検する（`envcheck.mjs`）。設定の変更・インストール・削除はしない。手元の `~/.config/crpc/monthly-report/env/<氏名>_<端末名>.json` に書く。ファイルや会話の中身、認証情報、パス、MCP サーバーの名前は入れない。項目と判定は `envcheck.mjs` の各関数の上が正本
- 送り先があれば、氏名・端末名・時刻・値だけを一覧の受け口（`gas/MemberList_envReceiver`、Apps Script の Web アプリ）へ送る。受け口は合言葉を確かめ、値が Master タブの選択肢にあるかを確かめ、氏名の行の自動の列だけを書く。書き方の規則は `MemberList_envReceiver.gs` の冒頭が正本
- 送り先（受け口の URL と合言葉）はリポジトリに入れず、各端末の `~/.config/crpc/envcheck-endpoint.json` に置く。無ければ（合言葉が違うと言われたときも）、Box の `Projects/センター共通/AI活用`（`profile.json` の `envEndpointBox`）の `envcheck-endpoint.json` から、月次報告と同じ box・アカウントで取る。インストーラも導入のときに取りに行き、取れなければ「URL 合言葉」の1行を貼るよう聞く（後から手で入れるときは `node monthly-report/envcheck.mjs --set-endpoint "<URL> <合言葉>"`）。どれも無ければ送らず、手元に書くだけにする
- 試験：`node monthly-report/envcheck.mjs --print-request` で送る形を合言葉を伏せて出す。受け口は `node monthly-report/test/gas-receiver.test.mjs` で、偽のシートに対して確かめる

### メンバーの確かめ方

1. crpc-tools のフォルダで `git pull` と `git submodule update --init --recursive` を実行する（トップの README.md「更新」の最初の2行。インストーラの再実行は要らない。次からは `git pull` だけで claude-toolkit の中身も新しくなる）
2. Claude Code を開いて何か1回発言する。Mac はこのとき、月次報告の定期実行が新しい形に直る（記録は `~/.config/crpc/monthly-report/selfheal.log`）。Windows は何もしなくてよい
3. Claude Code で `/monthly-claude-report` と打つ（月次報告を手で1回動かす。前月の報告を置き済みなら作り直さず、点検だけが動く）。点検の送り先は Box から取る
4. 出力の最後の行で確かめる。「一覧へ送りました」なら届いている。「送り先が無い」なら、手元に点検の結果があれば起動はできている。「送れませんでした」「受け取りませんでした」なら、その行を管理者に伝える

### 受け口の公開（オーナー）

一覧の編集権限がある人が1回行う。Apps Script はその人の権限で一覧に書く。

1. 一覧のスプレッドシートで「拡張機能」→「Apps Script」を開き、「プロジェクトの設定」のスクリプト ID を写す
2. `monthly-report/gas/MemberList_envReceiver/.clasp.json` に `{ "scriptId": "<スクリプト ID>", "rootDir": "." }` と書いてコミットする（`~/.claude/GAS-CLASP.md`）
3. そのフォルダで `clasp login`（一覧の編集権限があるアカウント）の後に `clasp push`
4. Apps Script の「プロジェクトの設定」→「スクリプト プロパティ」に `TOKEN` を足し、値に合言葉（`openssl rand -hex 16` などで作った文字列）を入れる
5. 「デプロイ」→「新しいデプロイ」→ 種類「ウェブアプリ」、次のユーザーとして実行「自分」、アクセスできるユーザー「全員」でデプロイし、承認する。出た URL をブラウザで開いて `{"ok":true,"service":"crpc-envcheck"}` が出れば公開できている
6. 次の中身のファイル `envcheck-endpoint.json` を作り、Box の `Projects/センター共通/AI活用`（folder ID 435462839620）に置く。メンバーの端末は次の実行で取りに行く。メンバーが読めるので、合言葉はほかに使わない文字列にする

   ```json
   { "url": "https://script.google.com/macros/s/<デプロイ ID>/exec", "token": "<合言葉>" }
   ```

   `url` は `https://script.google.com/` で始め、`token` は空白なしの8文字以上。Box から取れない端末には「URL 合言葉」の1行を個別に渡す
7. コードを直したら `clasp push` の後、「デプロイを管理」→ 編集 → バージョン「新バージョン」で出し直す（URL は変わらない）。合言葉を変えたら、スクリプト プロパティと Box のファイルの両方を直す（端末は「合言葉が違う」と言われたら Box から取り直す）

設計の考え方は、齋藤側の設計文書（utokyo の `CRPC/claude-adoption/usage-monthly-report-design.md`）にある。
