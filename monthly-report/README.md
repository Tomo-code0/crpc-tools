# AI活用の月次報告

作成日：2026-11-13
改訂日：2026-12-08

各メンバーの端末で、前月の Claude Code の使い方を Claude が自動でまとめ、Box の `Projects/センター共通/AI活用/月次報告/<YYYY-MM>/<氏名>.md` に置く。報告は CRPC の業務メンバー全員が読める。人事評価には使わない。

- 入れ方：crpc-tools を最新にして install.bat（Mac は install.command）を実行する。途中で「月次報告に使う氏名」を聞かれたら、漢字で空白なしに入れる（2回目以降は聞かれない）。これで毎日 10:00 の定期実行が登録される（Windows はタスク スケジューラの「CRPC AI活用 月次報告」、Mac は launchd の `jp.crpc.monthly-report`）
- 手で動かすときは Claude Code で `/monthly-claude-report`
- 本体は他の組織と共有する claude-toolkit の `tools/monthly-report/`（`vendor/claude-toolkit`）で、動き・載せる範囲・複数の端末の扱いはそこの README.md が正本。CRPC に固有の値（置き先の Box のフォルダ・アカウント・読む人）はこのフォルダの `profile.json` が持つ
- 端末の環境の点検（月に1回、読み取りだけ）も同じ定期実行で動く。動きと判定は本体の README.md「4.2. 端末の環境の点検」。結果を置く専用の Box のフォルダはまだ無いので、`profile.json` に `envBoxFolder` を入れておらず、結果は各端末の手元（`~/.config/crpc/monthly-report/env/`）に書くだけ。集めて一覧（`envSheet` の「CRPC AI活用 メンバー一覧」の「メンバー」タブ）へ書くのは本体の「4.3.」の `collect-env.mjs`
- `run.mjs` は 2026-12-05 より前に登録した定期実行の入口として残してある。install を実行し直すと本体を直接呼ぶ形に変わる

設計の考え方は、齋藤側の設計文書（utokyo の `CRPC/claude-adoption/usage-monthly-report-design.md`）にある。
