# Mermaid Render API

[English README](./README.md) / 日本語版

Mermaid コードを SVG / PNG 画像に変換する HTTP API です。TypeScript + Express で `/render`、`/healthz`、`/livez`、`/readyz`、`/metrics` を提供し、既定では `@mermaid-js/mermaid-cli` の Programmatic API と常駐 BrowserPool でレンダリングします。

## 特徴

### Mermaid 本家の foreignObject テキスト中央寄せバグを修正

本家 Mermaid 11.15.0 では、ノード内のテキストは `<foreignObject>` 内の `<div>` を `display: table-cell` でレンダリングしますが、`i` のような幅の狭いグリフ、`W` のような幅の広いグリフ、絵文字、CJK 句読点を含むと、矩形の幾何学的中央から右方向へずれて描画されます。本 API は SVG を後処理で flex コンテナ (`display: flex; justify-content: center; align-items: center`) でラップし、SVG・PNG 両方の出力で真の中央寄せを復元します。

| 未修正 (生 Mermaid 11.15.0) | 本 API 経由 |
|---|---|
| ![before](docs/text-right-shift-investigation-2026-05-17/extreme-overview.png) | ![after](docs/text-right-shift-investigation-2026-05-17/extreme-overview-after.png) |

赤の破線はノードの `rect` の実測中心線です。「未修正」側ではテキストが線より右へ顕著にずれ、「本 API 経由」側では線上に整列します。14 種類のダイアグラム回帰内訳は `docs/foreignobject-inner-centering-verification-2026-05-17.md` を参照してください。

### その他の特徴

- **リクエスト単位の PNG 解像度指定**: `scale: 1..4` (既定 `3`) をリクエスト時に指定 — 環境変数不要。
- **Mermaid 本家準拠の既定値**: `flowchart.useMaxWidth=true`、`diagramPadding=8`、`nodeSpacing=rankSpacing=50`。HTML 埋め込み時に SVG が親要素に自然にフィットします。
- **Chromium sandbox 有効**: `--no-sandbox` 不使用。コンテナは非 root 実行、read-only filesystem、tmpfs、capability drop、PID / メモリ制限でハードニング済み。
- **常駐 BrowserPool**: 永続化された Chromium コンテキストによる低レイテンシ描画。
- **防御的バリデーション**: リクエスト単位の `mermaid_config` override をサーバ側スキーマで検証し、prototype-pollution 対策を実施。

## 前提

- Node.js 20
- Docker Desktop(WSL 利用可)

## ローカル実行

```bash
npm install
npm run build
npm run start
```

## Docker 実行

このリポジトリの標準 Docker 構成は、安全な厨房(Chromium sandbox)を使う前提です。Mermaid は内部で Chromium を使って描画するため、標準では `--no-sandbox` を使わず、コンテナ側も非 root / read-only filesystem / tmpfs / capability drop を前提にしています。

この API はローカル起動、または Tailscale などの VPN 内利用を想定しています。インターネットへ直接公開しないでください。

1) `.env` を作成

```bash
cp .env.example .env
```

2) 標準起動(Windows Docker Desktop 本番・開発共通)

```bash
docker compose -f docker-compose.yml -f docker-compose.dev-sysadmin.yml up --build -d
```

本番運用は Windows Docker Desktop を前提とします(`requirements.md` C-P-09)。Docker Desktop は LinuxKit VM 経由で動作するため、Chromium sandbox が隔離部屋(namespace / chroot)を作るために `SYS_ADMIN` / `SYS_CHROOT` capability を追加する `docker-compose.dev-sysadmin.yml` overlay の併用が必須です。overlay を外して `docker compose up` のみで起動すると、コンテナが restart loop になります(`Failed to move to new namespace ... Operation not permitted`)。

3) Linux 直接ホスト(ベアメタル / 非 Docker Desktop の Linux サーバ)の場合のみ

```bash
docker compose up --build -d
```

Linux 直接ホストでは user namespace が利用可能なため overlay 不要です。ただし本リポジトリの本番運用範囲は Windows Docker Desktop のみで、Linux 直接ホスト向けの seccomp / AppArmor 設定は提供していません。Linux 本番運用を行う場合は、実行基盤側で Chromium sandbox が通ることを別途検証してください。

4) 動作確認

```bash
curl -i http://localhost:3100/healthz
curl -i http://localhost:3100/readyz
curl -i http://localhost:3100/livez
curl -i -X POST http://localhost:3100/render \
  -H "Content-Type: application/json" \
  -d '{"code":"graph TD\nA-->B","format":"svg"}'
```

## WSL での起動

Windows で Docker Desktop を有効化し、対象の WSL ディストリで以下を実行します。WSL から Docker Desktop を呼び出している場合も実体は Windows Docker Desktop (LinuxKit VM) なので、本番と同じ overlay 併用が必須です。

```bash
cp .env.example .env
docker compose -f docker-compose.yml -f docker-compose.dev-sysadmin.yml up --build -d
```

## `/render` API

`POST /render` は JSON ボディを受け取り、バイナリ画像 (`image/svg+xml` または `image/png`) を返します。

### リクエスト本文

| フィールド | 型 | 必須 | 説明 |
|---|---|---|---|
| `code` | string | ✓ | Mermaid ソースコード。最大 `MAX_CODE_SIZE` バイト(既定 51200)。 |
| `format` | `"svg"` \| `"png"` | 任意 | 出力形式。既定 `svg`。 |
| `timeout_ms` | integer | 任意 | レンダリングタイムアウト(ミリ秒)。未指定時はサーバ既定。 |
| `scale` | integer | 任意 | PNG の解像度倍率 (`deviceScaleFactor`)。**1〜4** の整数、サーバ既定値 **3**。PNG は「図の元の大きさ × `scale`」で返す(幅の広い図も縮めない)。画素数が `MAX_PNG_PIXELS`(既定 1,200万)を超えるときは倍率を下げて描き、警告 `png_scale_reduced` を返す。`format=svg` と同時送信した場合は無視される(警告 `scale_ignored_for_svg`)。範囲外 / 非整数 → `400 invalid_request` (`error_field: "scale"`)。 |
| `hide_title` | boolean | 任意 | 既定 `false`。フロントマターの一番上の `title` を描く前に取り除く。扱うのは行に分けて書いた `title: ...`(ふつう・引用符・`\|` や `>` の複数行)だけで、それ以外の書き方は変えずに警告 `hide_title_unsupported_format` を返す。 |
| `background_color` | string | 任意 | `"transparent"`(既定)または `#RRGGBB`。それ以外は `400`(`error_field: "background_color"`)。 |
| `mermaid_config` | object | 任意 | リクエスト単位の Mermaid 設定 override(サーバ側スキーマで検証)。`layout`(`"dagre"` / `"elk"`)と型の決まった `elk` の項目を受け付ける。同じ設定を図の先頭(フロントマター / `%%{init}%%`)にも書いたときは、図の先頭が効く。 |
| `post_process` | object | 任意 | SVG 後処理オプション(`strip_max_width`、`rewrite_ids` など)。 |

### 例

```bash
# SVG (既定)
curl -X POST http://localhost:3100/render \
  -H "Content-Type: application/json" \
  -d '{"code":"flowchart LR\n A-->B","format":"svg"}' \
  > out.svg

# PNG サーバ既定 scale (3x)
curl -X POST http://localhost:3100/render \
  -H "Content-Type: application/json" \
  -d '{"code":"flowchart LR\n A-->B","format":"png"}' \
  > out.png

# PNG 高 DPI (4x)
curl -X POST http://localhost:3100/render \
  -H "Content-Type: application/json" \
  -d '{"code":"flowchart LR\n A-->B","format":"png","scale":4}' \
  > out_hidpi.png

# PNG 軽量 (1x)
curl -X POST http://localhost:3100/render \
  -H "Content-Type: application/json" \
  -d '{"code":"flowchart LR\n A-->B","format":"png","scale":1}' \
  > out_small.png
```

### レスポンスのヘッダーと警告

成功したときは、次のヘッダーが付きます。

- `X-Diagram-Width` / `X-Diagram-Height`: 図の元の大きさ(CSS px、SVG の `viewBox`)。SVG・PNG
- `X-Image-Width` / `X-Image-Height` / `X-Image-Scale`: PNG の画素数と、実際に使った倍率(PNG のみ)
- `X-Render-Warnings`: 警告の JSON 配列 `{code, field, message, hint, value?}`(ASCII のみ。警告が無いときは `[]`。最大 10件・4096 バイト)

### `GET /capabilities`

指定できる項目と既定値・受け付ける値、設定を書ける場所とどちらが効くか、ヘッダーの意味、上限(`max_png_pixels` を含む)、入っているフォント、警告の一覧、箱のそろえ方・アイコンの入れ方・ELK の指定・角の丸みと線の太さの書き方(recipes)、できないこと(limitations)を JSON で返します。`styling` には、見た目を変える5つの方法(`themeVariables`・themeCSS・`classDef`/`style`・ラベルの中の HTML・図ごとの設定)が、図の種類ごとに効くかどうかを載せています。この表は `scripts/styling-support.ts` で測って作り、e2e テストで測り直して確かめます。API が見た目を自分で当てることはありません。AI が読む入口です。値は入力の検査と同じ定義から作っています。

### エラーレスポンス

本文が上限を超えたときは、JSON の `413`(`error_type: "payload_too_large"`、`error_constraint: "max_body_bytes"`)を返します。上限のバイト数と直し方が `error_message` に入ります。

`code` / `format` / `timeout_ms` / `scale` / `mermaid_config` などが不正な場合は `400 invalid_request` を返します。JSON 本文には `error_type` / `error_field` / `error_constraint` が含まれます。

```json
{
  "request_id": "...",
  "error_type": "invalid_request",
  "status_code": 400,
  "format": "png",
  "error_message": "scale must be between 1 and 4",
  "error_field": "scale",
  "error_constraint": "out_of_range"
}
```

## 環境変数

`.env` で調整可能です(Docker 起動時に読み込まれます)。

- `DEFAULT_TIMEOUT_MS`: Mermaid CLI のタイムアウト(ミリ秒、デフォルト 8000)
- `RATE_LIMIT_MAX_INFLIGHT`: HTTP 層の同時受付上限(デフォルト 15)
- `BROWSER_POOL_SIZE`: BrowserContext プールサイズ(デフォルト 4)
- `POOL_QUEUE_MAX`: BrowserPool の待ちキュー上限(デフォルト 20)
- `MAX_CODE_SIZE`: `code` の最大バイト数(デフォルト 51200)
- `RENDERER_MODE`: `programmatic` または `cli`(デフォルト `programmatic`)。`cli` では描き方は今のままで、`mermaid_config.layout` / `elk` と `background_color` は効かず、警告 `option_ignored_in_cli_mode` を返す
- `MAX_PNG_PIXELS`: PNG の画素数(幅×高さ)の上限(デフォルト 12000000)

> PNG の解像度倍率と SVG の padding は環境変数ではなくなりました。PNG `scale` はリクエスト単位の API パラメータ(`1..4`、既定 `3`)で指定します。旧 `PNG_RENDER_SCALE` / `MERMAID_PADDING` 環境変数は廃止されました。

## 依存更新ポリシー

`@mermaid-js/mermaid-cli` は Programmatic API が semver 対象外のため exact pin で管理します。依存更新時は `npm ci` で lockfile を同期し、property test、統合テスト、画像差分確認、性能確認を通してから反映してください。

Phase 4.5 時点では、production dependency の critical / high advisory を 0 にする方針です。残存する moderate / low advisory は `docs/dependency-overrides.md` に到達性、緩和策、解除条件、再評価期限を記録します。

## Chromium sandbox 運用

本番運用 (Windows Docker Desktop) では `--no-sandbox` を使用せず、`docker-compose.dev-sysadmin.yml` overlay で `SYS_ADMIN` / `SYS_CHROOT` capability を追加して Chromium 自身の Linux namespace sandbox を有効化します。非 root 実行、`chromium-sandbox`、`tini`、read-only filesystem、tmpfs、PID / メモリ制限はベース構成 (`docker-compose.yml`) で固定されており、overlay はそれらを維持したまま sandbox 起動に必要な最小権限のみを追加します(`requirements.md` C-P-09、`design.md` §8.1 参照)。

日常語で言うと、Windows Docker Desktop は「Linux VM の上の Docker」という二重構造で、その VM が Chromium sandbox の隔離部屋作成に必要な権限を絞っているため、Chromium 側にだけピンポイントで「隔離部屋を作っていい」許可証 (`SYS_ADMIN` / `SYS_CHROOT`) を渡す方針です。`--no-sandbox` で sandbox を無効化するより、必要権限を最小付与して sandbox 有効のまま動かす方が安全です。

`--no-sandbox` は現在の標準運用には含めません。ローカル / Tailscale 内利用でも、外部入力の Mermaid を Chromium で処理するため、sandbox 有効のまま運用してください。

## フォント

日本語表示の美観を優先するため、コンテナには `fonts-noto-cjk` を導入し、Mermaid 設定で `Noto Sans CJK JP` を優先します。入っているフォントは `GET /capabilities` の `fonts` で分かります。それ以外のフォントを指定すると、警告 `font_not_installed` を返します。

## Docker E2E 補助

`scripts/docker-e2e.sh` は `/healthz` と `/render` を叩く簡易検証スクリプトです。

```bash
chmod +x scripts/docker-e2e.sh
scripts/docker-e2e.sh
```

## よくある問題

### ポートが使用中

`Bind for 0.0.0.0:3100 failed` が出る場合は、`docker-compose.yml` のポートを変更してください。

```yaml
ports:
  - "3100:3000"
```

その場合の確認先は `http://localhost:3100/healthz` になります。

### Docker Desktop でコンテナが Restarting になる

通常は前述の overlay 込み起動コマンドを使うため発生しませんが、誤って overlay を外して `docker compose up` のみで起動すると `docker compose ps` で `Restarting` と表示され、ログに以下のエラーが出ます。

```text
Failed to move to new namespace ... Operation not permitted
FATAL:zygote_host_impl_linux.cc
```

これは Chromium sandbox が隔離部屋(namespace)を作る権限を Docker Desktop からもらえない状態です。標準の overlay 込みコマンドで起動し直してください。

```bash
docker compose -f docker-compose.yml -f docker-compose.dev-sysadmin.yml up --build -d
```

起動後は以下を確認します。

```bash
curl -i http://localhost:3100/healthz
curl -i http://localhost:3100/readyz
curl -i -X POST http://localhost:3100/render \
  -H "Content-Type: application/json" \
  -d '{"code":"graph TD\nA-->B","format":"svg"}'
```

## 現在の確認済み状態

REQ-U-11 (2026-05-18) 時点:

- `npm run build`: pass
- `npm test`: 58 files / 245 tests pass
- `npm audit --omit=dev --audit-level=high`: pass
- `docker compose build`: pass
- Windows Docker Desktop で `docker-compose.dev-sysadmin.yml` 併用起動下、`/healthz` / `/readyz` / `/livez` / `/render` SVG・PNG smoke が 200
- 性能 NFR-01 (単純 flowchart p50 ≤ 500ms): PASS (`docs/perf/2026-05-16_compare.md` 参照)
- Phase 6 切替後 5 分監視: PASS (`docs/phase6-deployment-verification/5min-monitoring-2026-05-16.md` 参照)

## テスト

```bash
npm run test
```

## 外部参照されているファイル(削除・改名・force push 禁止)

以下のファイルおよびディレクトリは、**外部の公開 Issue / 公開ドキュメントから commit hash 固定で永続リンクされている**ため、削除・改名・該当 commit を消す force push を行ってはなりません。Mermaid 公式リポジトリのメンテナ調査やコミュニティ参照が壊れます。

### Mermaid 公式リポジトリの Issue から参照されているファイル

参照元: `mermaid-js/mermaid` の新規 Bug Issue(themeCSS `foreignObject` selector silently lowercased、2026-05-16 投稿)

固定 commit: `75bcb4d`

| パス | 役割 |
|---|---|
| `docs/svg-themecss-lowercase-verification-2026-05-16/output-with-themeCSS.svg` | 11.15.0 + themeCSS 設定下の生成 SVG(根拠データ) |
| `docs/svg-themecss-lowercase-verification-2026-05-16/output-no-themeCSS.svg` | 11.15.0 themeCSS 未設定のコントロール SVG |
| `docs/svg-themecss-lowercase-verification-2026-05-16/output-with-themeCSS-mermaid11140.svg` | 11.14.0(PR #7737 取込前)+ themeCSS 設定下の比較 SVG |
| `docs/svg-themecss-lowercase-verification-2026-05-16/output-no-themeCSS-mermaid11140.svg` | 11.14.0 コントロール SVG |
| `docs/svg-themecss-lowercase-verification-2026-05-16/output-with-themeCSS-develop-2026-05-16.svg` | Mermaid develop ブランチ(`v11.15.0+2a51ae4`)再現確認 SVG |

これらの SVG は Mermaid メンテナが直接ブラウザで開いて `<style>` 要素内のセレクタを検証する根拠資料として参照されています。

### 運用ルール

1. **削除・改名禁止**: ファイルパス・ファイル名・ディレクトリ名を変更しない。
2. **force push 禁止**: commit `75bcb4d` を含む履歴を書き換える force push(`git push -f` / `git reset --hard` 後の push 等)を行わない。投稿済み Issue から参照される permalink が壊れます。
3. **リポジトリ非公開化禁止**: 本リポジトリを private に変更すると外部リンクが全て壊れます。
4. **リポジトリ削除禁止**: 同上。
5. **大規模再構成時は事前に検討**: 仮にリポジトリ全体の再構成が必要になった場合は、(a) 元の commit を残したまま新構成で別ブランチを切る、(b) GitHub の Wayback Machine / Software Heritage に事前アーカイブを取る、等の代替を検討してから実施する。

### 投稿された Issue

- [mermaid-js/mermaid#7759](https://github.com/mermaid-js/mermaid/issues/7759) — `[Bug] themeCSS lowercases foreignObject selector, breaking SVG workaround in standalone mode`(2026-05-16 投稿、初期ラベル `Status: Triage`)

ドラフト本体と投稿経緯は `docs/issue-drafts/2026-05-16_mermaid-themecss-lowercase-bug.md` を参照してください。
