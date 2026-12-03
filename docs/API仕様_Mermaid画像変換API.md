# Mermaid画像変換API 仕様書

この文書は、Mermaid画像変換APIを利用する開発者向けの仕様です。

## 概要

MermaidコードをHTTP経由で受け取り、SVG/PNG画像に変換して返却します。

- 提供エンドポイント: `/render`, `/healthz`
- 入力形式: JSON
- 出力形式: SVG/PNG（バイナリ）またはJSONエラー

## ベースURL

環境により異なります。以下は例です。

- ローカル: `http://localhost:3000`
- 変更例: `http://localhost:3100`

## 認証

MVPでは認証なし（Tailscale等の閉域前提）。

## 共通仕様

### リクエストID

- すべてのレスポンスに `X-Request-Id` ヘッダーを付与します。
- エラーレスポンスのJSONにも `request_id` が含まれます。

### Content-Type

- 成功時: `image/svg+xml` または `image/png`
- エラー時: `application/json`

---

## POST /render

Mermaidコードを画像に変換します。

### リクエスト

**ヘッダー**

- `Content-Type: application/json`

**ボディ**

```json
{
  "code": "graph TD\nA-->B",
  "format": "svg",
  "timeout_ms": 8000,
  "scale": 3
}
```

**フィールド**

- `code` (string, 必須)
  - Mermaidコード
- `format` (string, 任意)
  - `svg` または `png`
  - 未指定時は `svg`
- `timeout_ms` (number, 任意)
  - レンダリングタイムアウト（ミリ秒）
  - 未指定時はサーバー設定値
- `scale` (integer, 任意)
  - PNG の解像度倍率 (deviceScaleFactor)。`1`〜`4` の整数
  - 未指定時はサーバー既定値 `3`
  - `format=svg` と同時送信した場合は無視される（SVG はベクター形式のため解像度の概念がない）。レスポンスは `200 OK` で `scale` 未指定時と同一の SVG が返る
  - 範囲外 (`0`, `5+`, 非整数, 文字列, null) → `400 invalid_request`、`error_field: "scale"`

  | 入力 | 動作 |
  |---|---|
  | `{"format":"png","scale":1}` | 軽量モード（約 1/9 のファイルサイズ） |
  | `{"format":"png","scale":3}` | 標準（既定値と同等） |
  | `{"format":"png","scale":4}` | 高 DPI 用 |

  - PNG は「図の元の大きさ × `scale`」の画素数で返す（幅の広い図も縮めない）。画素数（幅×高さ）が上限 `MAX_PNG_PIXELS`（既定 12,000,000）を超えるときは、倍率を自動で下げて描き、警告 `png_scale_reduced` を返す（失敗にはしない）。倍率は整数で 1 ずつ下げ、1 でも超えるときは 1 未満の倍率（小数第3位まで）を使う
- `hide_title` (boolean, 任意。既定 `false`)
  - 図の先頭の設定（フロントマター）の一番上の階層にある `title` を、描く前に取り除く。題名の帯の分だけ図が小さくなる
  - 扱うのは、行に分けて書いた `title:`・`"title":`・`'title':` で、値が「ふつうの文字列・引用符で囲んだ1行の文字列・`|` や `>` で始まる複数行の文字列」のときだけ。それ以外の書き方（1行の `{ ... }`、名札 `&`・参照 `*`・型 `!` 付きの値、`title` が2つ以上など）では題名を消さず、警告 `hide_title_unsupported_format` を返す
  - フロントマターに `title` が無いときは、警告 `hide_title_no_effect` を返す
- `background_color` (string, 任意。既定 `"transparent"`)
  - `"transparent"` または `#RRGGBB`（16進6桁）。SVG ではルートの `<svg>` の `style` に `background-color` が付き、PNG では背景がその色で塗られる
  - それ以外の文字列は `400 invalid_request`（`error_field: "background_color"`）
- `mermaid_config` (object, 任意)
  - リクエスト単位の Mermaid 設定。`layout`（`"dagre"` または `"elk"`）と `elk`（`mergeEdges`・`nodePlacementStrategy`・`nodePlacementAlignment`・`cycleBreakingStrategy`・`considerModelOrder`・`forceNodeModelOrder`・`keepEntryNodeOnTop`）を受け付ける。`elk` の知らない項目は警告 `unknown_key` を出して捨てる
  - 同じ設定を図の先頭（フロントマター / `%%{init}%%`）にも書いたときは、図の先頭の値が効く。ただし色の `themeVariables` は、図の先頭に `theme` も書いたときだけ効く（実測）
- `post_process` (object, 任意。SVG のみ)
  - `rewrite_ids`・`strip_max_width`

**CLI 方式（`RENDERER_MODE=cli`）のとき**

- 描き方は今のまま（PNG は 800px の枠で縮む）。`mermaid_config.layout`・`mermaid_config.elk`・`background_color` は効かず、警告 `option_ignored_in_cli_mode` を返す。図の先頭に書いた ELK の設定は効く
- `hide_title` は描く前の処理なので、どちらの方式でも効く

### 成功レスポンス

- **ステータス**: `200 OK`
- **ヘッダー**:
  - `Content-Type: image/svg+xml` または `image/png`
  - `X-Request-Id: <uuid>`
  - `X-Diagram-Width` / `X-Diagram-Height`: 図の元の大きさ（CSS px、小数第1位まで）。SVG の `viewBox` の幅・高さ。PNG のときも、寸法を測るために描いた SVG の `viewBox` から求める
  - `X-Image-Width` / `X-Image-Height`（PNG のみ）: 返した PNG の画素数
  - `X-Image-Scale`（PNG のみ）: 実際に使った倍率（小数第3位まで）。上限で下げたときは、頼んだ値と違う
  - `X-Render-Warnings`: 警告の JSON 配列（警告が無いときは `[]`）。下の「警告」を参照
- **ボディ**: 画像バイナリ

### 警告（`X-Render-Warnings`）

- 1件の形: `{"code": "...", "field": "...", "message": "...", "hint": "...", "value": "..."}`（`value` は必要なときだけ。利用者の入力した値は制御文字を除き 64 文字まで）
- JSON は ASCII だけで書く（日本語などは `\uXXXX`）。最大 10 件・4096 バイトまで。超えたときは後ろから削り、最後に `warnings_truncated`（`value` に省いた件数）を入れる
- 並び順: `png_scale_reduced` → `option_ignored_in_cli_mode` → `hide_title_unsupported_format` → `hide_title_no_effect` → `font_not_installed` → `locked_setting_override_ignored` → `prototype_pollution_attempt` → `svg_only_option_in_png` → `scale_ignored_for_svg` → `unknown_key`

| code | いつ出るか |
|---|---|
| `png_scale_reduced` | PNG が画素数の上限を超えるので倍率を下げた（`value` は `"3->2"` のように頼んだ倍率と使った倍率） |
| `option_ignored_in_cli_mode` | CLI 方式では効かない指定を使った |
| `hide_title_unsupported_format` | フロントマターが扱えない書き方なので、題名を消さなかった |
| `hide_title_no_effect` | `hide_title` を指定したが、消す題名が無かった |
| `font_not_installed` | 入っていないフォントを指定した（`value` はフォント名） |
| `locked_setting_override_ignored` | 書き換え禁止の設定を指定した |
| `prototype_pollution_attempt` | 危険なキー（`__proto__` など） |
| `svg_only_option_in_png` | SVG 専用の指定を PNG で使った |
| `scale_ignored_for_svg` | SVG で `scale` を指定した |
| `unknown_key` | 知らない設定の項目 |

`mermaid_config.themeCSS` が長すぎるとき（4096 文字超え）や、禁止の書き方（`GET /capabilities` の `theme_css_forbidden_patterns`）を含むときは、警告ではなく 400 で返ります。この検査の対象は、リクエストの `mermaid_config.themeCSS` だけです。図の先頭（フロントマター）に書いた `themeCSS` は、長さも禁止の書き方も検査しません。

### エラーレスポンス

- **ステータス**: `400 / 413 / 429 / 500 / 503 / 504`
- **ヘッダー**:
  - `Content-Type: application/json`
  - `X-Request-Id: <uuid>`
- **ボディ**:

```json
{
  "request_id": "<uuid>",
  "error_type": "invalid_request",
  "status_code": 400,
  "stderr": "",
  "exit_code": null,
  "format": "svg"
}
```

**error_type の種類**

- `invalid_request` (400)
  - 入力不備（code未指定/空文字/サイズ超過/format不正）
- `rate_limited` (429)
  - 同時実行数の上限超過
- `parse_error` (400)
  - Mermaid構文エラー
- `render_error` (500)
  - 変換失敗（その他）
- `timeout` (504)
  - タイムアウト
- `payload_too_large` (413)
  - リクエスト本文が上限を超えた。`error_constraint: "max_body_bytes"`、`error_message` に上限のバイト数と直し方（アイコンを2倍以下・減色にする、図を分ける）が入る

---

## GET /capabilities

AI が「何をどう指定できるか」を読むための入口です。JSON を返します（認証なし。届く範囲は `/render` と同じ）。

- `request_fields`: 各項目の型・既定値・受け付ける値・効く形式・説明
- `config_sources`: 設定を書ける2つの場所と、両方に書いたときにどちらが効くか
- `response_headers`: 成功したときのヘッダーの意味と単位
- `limits`: 本文のバイト数、`code` のバイト数、図の文字数、線の本数、待ち時間の範囲、倍率の範囲、PNG の画素数の上限（`max_png_pixels`）
- `defaults`: 何も指定しないときの見た目
- `fonts`: サーバーに入っているフォントの一覧
- `warnings`: 警告の一覧（code・意味・直し方）
- `recipes`: 箱の大きさのそろえ方、アイコンの入れ方と上限、ELK で指定できる項目、スライド用の PNG の頼み方、角を丸くして線の太さを決める themeCSS（`rounded_corners_and_line_width`。数字の所は `{radius}`・`{line_width}`。角が効く種類・線が効く種類・注意つき）
- `styling`: 見た目を変える5つの方法（`theme_variables`・`theme_css`・`class_def_style`・`html_label`・`diagram_config`）が、図の種類ごとに効くかどうか。図の1行目に書く語（`flowchart` など）ごとに、`works`（試した書き方で絵が変わった）・`no_effect`（描けたが変わらなかった）・`rejected`（その書き方では描けなかった）・`not_available`（設定の区分が無い）のどれかを返す。種類ごとに書き方が違うものは、試した書き方（`tried`）も返す。同じ種類を別の語で書き始めた場合（`graph`・`classDiagram-v2`・`C4Container` など）は、`styling.aliases` がどの語の行を見ればよいかを返す（例: `graph` → `flowchart`）。別の語でも結果が違うもの（`flowchart-elk`）は、その語の行がある。1行目の語は大文字・小文字を区別するが、石川図（`ishikawa-beta`・`ishikawa`）と、要求図の `requirement` より後ろだけは、Mermaid がどの書き方でも読むので、区別せずに探す。結果は測って作っており（`scripts/styling-support.ts`）、測ったときの部品の版は `measured_with` で分かる
- `limitations`: できないこと
- `versions`: Mermaid などの版

項目・既定値・上限は、入力の検査と同じ定義から作っています。API が見た目を自分で当てることはありません（`styling` と `recipes` は案内だけです）。

---

## GET /healthz

ヘルスチェック用エンドポイントです。

### リクエスト

- ボディなし

### レスポンス

- **ステータス**: `200 OK`
- **ヘッダー**:
  - `Content-Type: text/plain`
  - `X-Request-Id: <uuid>`
- **ボディ**:
  - `ok`

---

## 制約

- `code` サイズ上限: 50KB（51200 bytes）
- 同時実行数上限: 2
- デフォルトタイムアウト: 8000ms
- PNG の画素数の上限: 12,000,000（環境変数 `MAX_PNG_PIXELS` で変更可）

---

## サンプル

### SVG生成

```bash
curl -i -X POST http://localhost:3000/render \
  -H "Content-Type: application/json" \
  -d '{"code":"graph TD\nA-->B","format":"svg"}'
```

### PNG生成（高解像度）

```bash
curl -X POST http://localhost:3000/render \
  -H "Content-Type: application/json" \
  -d '{"code":"flowchart LR\n A-->B","format":"png","scale":2}' \
  > output.png
```

### ヘルスチェック

```bash
curl -i http://localhost:3000/healthz
```
