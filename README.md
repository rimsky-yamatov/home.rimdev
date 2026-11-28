# home.rimdev

Cloudflare Workers と D1 で動く個人ホームページ。

- ページ: 自己紹介 `/` / 活動記録 `/log` / リンク・相互リンク `/links` / RSS `/feed.xml`
- 活動記録は D1 に Markdown で保存し、`/admin` から書く(再デプロイ不要)
- 相互リンクは訪問者が申請 → `/admin/requests` で承認
- `/admin` はパスワード、または Cloudflare Access で保護(設定するまでは閉じたまま)

## ファイル構成

```
src/index.js            入口(/admin と公開ページの振り分け)
src/routes/public.js    公開ページ・申請フォーム・RSS
src/routes/admin.js     管理画面
src/lib/                html テンプレート / Markdown / 認証 / レイアウト
src/content/about.js    自己紹介の本文(Markdown)
migrations/             D1 のスキーマと初期データ
public/                 CSS・管理画面JS・アイコン(Worker を通らず直接配信)
wrangler.jsonc          設定
```

## 1. ローカルで動かす

```sh
npm install
cp .dev.vars.example .dev.vars        # localhost だけ認証をバイパス
npm run migrate:local                 # ローカル D1 にテーブルを作る
npm run dev                           # http://localhost:8787
```

## 2. GitHub に push

GitHub で空のリポジトリ **home.rimdev** を作る(README などは追加しない)。
GitHub はリポジトリ名の末尾の `.git` を使わないので、名前は `home.rimdev`、
`home.rimdev.git` はクローン用の URL になる。

```sh
git remote -v        # origin は設定済み: https://github.com/rimsky-yamatov/home.rimdev.git
git push -u origin main
```

## 3. D1 を作る

```sh
npx wrangler login
npx wrangler d1 create home-rimdev
```

出力された `database_id` を `wrangler.jsonc` の `REPLACE_WITH_YOUR_D1_ID` に貼り、commit して push。

```sh
git commit -am "chore: D1 の database_id を設定" && git push
```

## 4. GitHub から自動デプロイ(Workers Builds)

1. Cloudflare ダッシュボード → Workers & Pages → Create → **Import a repository**
2. `rimsky-yamatov/home.rimdev` を選ぶ
3. 設定:
   - プロジェクト名: `home-rimdev`(`wrangler.jsonc` の `name` と同じにする)
   - ビルドコマンド: 空
   - デプロイコマンド: `npx wrangler d1 migrations apply DB --remote && npx wrangler deploy`
4. 保存すると、以降は push のたびにマイグレーション適用 → デプロイが走る

マイグレーションがビルド権限で通らないときは、手元で `npm run migrate:remote` を一度実行する。

## 5. 管理画面の認証(どちらか一方)

`/admin` は、設定が無いうちは 503 で閉じたままになる。次のどちらかを設定する。
両方入れた場合は Access だけが使われる。

### A. パスワード(独自ドメイン不要)

1. Cloudflare ダッシュボード → Workers & Pages → `home-rimdev` → **Settings** → **Variables and Secrets** → Add
   - タイプ: **Secret**、名前: `ADMIN_PASSWORD`、値: 長いパスワード(16文字以上を推奨)
   - Settings の中の **Build** 側の変数ではなく、Worker 本体の変数に入れる
2. 保存して再デプロイ(Secret を足すと自動で反映される)
3. `https://<サイト>/admin` を開くとログイン画面が出る

仕組み: パスワードが合うと、署名つきの Cookie(7日間、HttpOnly・Secure・SameSite=Strict)を発行する。
同じIPから5回まちがえると15分は受け付けない。パスワードを変えると、既存のログインは全て無効になる。
画面左のログアウトでも Cookie を消せる。

### B. Cloudflare Access(独自ドメインが必要)

workers.dev のままだと、Access で `/admin` だけを守ることができない。ドメインを Cloudflare に追加したうえで:

1. Workers → home-rimdev → Settings → Domains & Routes → **Custom domain** を追加
2. Zero Trust → Access → Applications → Add → **Self-hosted**
   - ドメイン: 上で追加したドメイン、パス: `admin`(`/admin/*` も含める)
   - ポリシー: Allow、自分のメールアドレスだけ(ワンタイムコードか GitHub ログイン)
3. 作成したアプリの **Application Audience (AUD) Tag** と、Zero Trust の **チーム名**
   (`<チーム名>.cloudflareaccess.com`)を控える
4. `wrangler.jsonc` の `vars` を埋めて push

```jsonc
"TEAM_DOMAIN": "<チーム名>.cloudflareaccess.com",
"POLICY_AUD": "<AUD Tag>",
```

Access を通っていないリクエストや、期限切れ・別アプリ宛ての JWT は Worker 側でも拒否する。

## 6. 申請フォームのスパム対策(Turnstile、任意)

1. ダッシュボード → Turnstile → Add widget(ドメインは自分のサイト)
2. サイトキーを `wrangler.jsonc` の `TURNSTILE_SITEKEY` に入れて push
3. シークレットキーを登録: `npx wrangler secret put TURNSTILE_SECRET`
   (Workers Builds の場合は Settings → Variables and Secrets に Secret として追加)

`TURNSTILE_SITEKEY` が空なら無効。このときも、隠し欄・重複URLの拒否・未承認50件の上限は働く。
サイトキーだけ入れて秘密鍵を入れ忘れると、申請は全て拒否される(安全側に倒れる)。

## 使い方

- 活動記録: `/admin` → 新しい記事を書く。「公開する」を外すと下書き。本文の HTML タグは文字として表示される
- リンク: `/admin/links` で追加・並べ替え・削除(種類は「リンク集」か「相互リンク」)
- 申請: `/admin/requests` で、相手のサイトにこちらへのリンクがあるのを確かめてから承認
- 自己紹介: `src/content/about.js` を書き換えて push
- サイト名・作者名: `wrangler.jsonc` の `SITE_NAME` / `OWNER_NAME`
- 初期データ(`hello` の記事と GitHub のリンク)は `/admin` から消してよい
