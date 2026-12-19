# PenFX shader package 仕様

shading.app の `Looks` カテゴリにある `Import shader` から、PenFX 用の shader package（zip）を読み込めます。
shader package は GLSL と manifest だけで構成され、JavaScript は含みません。プロジェクトに保存されます。

ぼかし・グロー・色調補正・LUT・Genshade などのエフェクトは本体に内蔵されていません。
[shading-plugins](https://github.com/12zend/shading-plugins) の公式プラグインとして配布され、
コードエリア左下のボタンからプラグイン（zip）として読み込みます。プラグインの仕様は
[PLUGINS.md](PLUGINS.md) を参照してください。プラグインのエフェクトはプラグインごとのカテゴリに並び、
本体の Looks カテゴリにあるのは Custom Shaders とブレンド（`use [TYPE] blending mode`）だけです。

エフェクトプラグインのブロックは、以前の内蔵ブロックと同じ opcode（`penfx_contrast` など）と
メニュー名（`penfx_menu_shader_penfx_builtins_...`）を使います。そのため既存プロジェクトは、
該当プラグインをインストールすればそのまま動きます。未インストールの場合もブロックは保持され、
不足しているプラグイン名が表示されます。

## 最小構成

manifest を使わない場合、zip 内のすべての `.glsl` がコマンドブロックになります。ファイル名がブロック名になり、GLSL の uniform 宣言から入力欄が自動で作られます（[uniform 注釈](#uniform-注釈)）。

```text
my-shaders.zip
├── soft-glow.glsl
└── distort.glsl
```

## uniform 注釈

Shader タブで編集した shader、単体の `.glsl`、manifest のない zip では、予約名以外の uniform がそのまま Looks ブロックの入力欄になります。
`float` は数値、`int` は整数、`bool` は真偽値、`vec2`〜`vec4` は成分ごとの数値になります。

uniform 宣言と同じ行の末尾コメントに注釈を書くと、入力欄の種類と初期値を変えられます。

```glsl
uniform vec3 u_tint;    // @color #6b56d9
uniform vec4 u_glow;    // @color #ffffff
uniform int u_mode;     // @menu soft, hard, glow @default hard
uniform float u_amount; // @default 8
uniform vec2 u_offset;  // @default 0.5, 0
```

| 注釈 | 使える uniform | ブロック UI | GLSL へ渡す値 |
| --- | --- | --- | --- |
| `@color [#rrggbb]` | `vec3`、`vec4` | カラーピッカー（初期値は省略時 `#ffffff`。`#rgb` も可） | RGB を 0〜1 に正規化。`vec4` の alpha は `1` |
| `@menu A, B, ...` | `int`、`float` | メニュー（1〜32 項目、カンマ区切り、重複不可） | 選んだ項目の 0 始まり index |
| `@default 値` | すべて | 初期値。`@menu` では項目名、`@color` では色、ベクトルでは 1 個または成分数のカンマ区切り | — |

- 注釈は宣言の `;` の後ろ、同じ行のコメント（`//` または `/* */`）だけから読みます。前の行のコメントや、`;` の後ろに別のコードがある行の注釈は使いません。
- `uniform vec3 u_a, u_b; // @color` のように 1 文で複数宣言した場合は、すべての uniform に同じ注釈が付きます。
- 対応しない注釈（`@todo` など）は無視します。型に合わない注釈や不正な値はコンパイルエラーとして表示され、ブロックは更新されません。
- Shader タブ下部の `Block arguments` の入力名を押すと、種類（数値・色・メニュー）、色、メニュー項目を選べます。選んだ内容は上の注釈として GLSL に書き込まれます。

manifest を使う package では注釈を読みません。manifest の `inputs` で型を指定してください。

## 推奨構成

```text
tint-wave.zip
└── tint-wave/
    ├── shading-shader.json
    └── tint-wave.glsl
```

`shading-shader.json` と `.glsl` は zip の直下に置いても構いません。manifest からの `file` は manifest のあるディレクトリを基準に解決されます。ひとつの zip に含められる manifest は 1 個です。

### manifest の例

```json
{
  "format": "shading.app/penfx-shader",
  "version": 1,
  "id": "tint-wave",
  "name": "Tint Wave",
  "blocks": [
    {
      "id": "tint-wave",
      "name": "tint wave",
      "text": "tint wave amount: [AMOUNT] tint: [TINT] mode: [MODE] mix: [MIX] %",
      "file": "tint-wave.glsl",
      "inputs": [
        {
          "id": "AMOUNT",
          "label": "amount",
          "type": "number",
          "defaultValue": 8,
          "uniform": "u_amount"
        },
        {
          "id": "TINT",
          "label": "tint",
          "type": "color",
          "defaultValue": "#6b56d9",
          "uniform": "u_tint"
        },
        {
          "id": "MODE",
          "label": "mode",
          "type": "menu",
          "items": ["soft", "hard"],
          "defaultValue": "soft",
          "uniform": "u_mode"
        },
        {
          "id": "MIX",
          "label": "mix",
          "type": "number",
          "defaultValue": 100,
          "scale": 0.01,
          "uniform": "u_mix"
        }
      ]
    }
  ]
}
```

### package フィールド

| フィールド | 必須 | 内容 |
| --- | --- | --- |
| `format` | はい | `shading.app/penfx-shader` 固定 |
| `version` | はい | single-pass は `1` または `2`。複数 program／PenFX adapter は `2` |
| `id` | はい | 小文字英数字と `-`、最大 48 文字。同じ id を再読込すると置き換え |
| `name` | はい | ツールボックスに表示するパッケージ名 |
| `blocks` | はい | 1〜64 個のブロック定義 |
| `programs` | v2 のみ | PenFX adapter から差し替える fragment program。最大64個 |

### block フィールド

| フィールド | 必須 | 内容 |
| --- | --- | --- |
| `id` | はい | package 内で一意の小文字英数字と `-` |
| `name` | 推奨 | `text` を省略したときの先頭ラベル |
| `text` | 任意 | Scratch ブロックの表示文。入力は `[INPUT_ID]` で配置 |
| `file` | single-pass では必須 | `.glsl` への相対パス。`implementation` block では省略可能 |
| `inputs` | 任意 | 最大 24 個。省略時は引数なし |
| `blockType` | 任意 | `command`（既定）または、`implementation` block の `reporter` |
| `implementation` | v2 のみ | 既存 PenFX pipeline へ接続する adapter 定義 |
| `groupEffectScope` | 任意 | `expanded` の場合、grouping 内でも全画面を入力として effect を実行 |
| `separatorBefore` | 任意 | `true` の場合、このブロックの前に palette separator を表示 |
| `presets` | 任意 | 複数の入力をまとめて設定するプリセット。最大 64 個（プラグインは 256 個） |

`text` を書く場合、すべての input id を 1 回以上含め、定義していない placeholder を置かないでください。`text` を省略すると `name label: [ID] ...` の順で自動生成されます。

通常の block は grouping の描画内容だけを `u_image` に渡します。座標を変形したり、grouping の外側へサンプルを広げたりする block は、`groupEffectScope` に `expanded` を指定してください。この場合は grouping 開始前の Pen layer と grouping の描画内容を合成した全画面が入力になります。省略時は従来どおり grouping 内の透明レイヤーだけを入力にします。

たとえば、座標やテクスチャを画面全体の範囲で扱う `zigzag` block は次のように指定します。

```json
{
  "id": "zigzag",
  "groupEffectScope": "expanded"
}
```

### input の型

| `type` | ブロック UI | GLSL uniform | 値 |
| --- | --- | --- | --- |
| `number` | 数値 | `float` | `value * scale + offset` |
| `integer` | 数値 | `int` | 変換後に四捨五入 |
| `angle` | 角度 | `float` | 度数 |
| `color` | カラーピッカー | `vec3` | RGB を 0〜1 に正規化 |
| `boolean` | 真偽値 | `int` | false=`0`、true=`1` |
| `menu` | メニュー | `int` | `items` の 0 始まり index |
| `string` | 文字列 | adapter にそのまま渡す | `implementation` block のみ |
| `costume` | コスチューム | adapter にそのまま渡す | `implementation` block のみ |

`id` は `A-Z`、`0-9`、`_` を使用します。`uniform` は `u_` から始めてください。省略した場合は `AMOUNT` → `u_amount` のように作られます。

`number`、`integer`、`angle` では `scale`（初期値 1）と `offset`（初期値 0）を利用できます。たとえば UI の 0〜100% を GLSL の 0〜1 に渡すには `"scale": 0.01` を指定します。

### プリセット

`presets` を持つ block には、名前の右に「プリセット」メニューが付きます。メニューはサムネイル（この block への入力に
各プリセットを適用したもの）を一覧表示し、選ぶと `values` に書いた入力がまとめて書き換わります（1 回の取り消しで戻せます）。
`values` に書いていない入力（`MIX` など）はそのままです。プリセットは編集時の入力補助なので project には保存されず、
block は常に入力の値で動きます。既存の block に後から追加しても保存済みの project は変わりません。

```json
{
  "id": "bloom",
  "presets": [
    {"id": "soft-glow", "name": "Soft Glow", "values": {"THRESHOLD": 0.65, "RADIUS": 16, "VALUE": 0.5}},
    {"id": "warm-glow", "name": "Warm Glow", "values": {"THRESHOLD": 0.6, "RADIUS": 18, "COLOR": "#ffb070"}}
  ]
}
```

| フィールド | 必須 | 内容 |
| --- | --- | --- |
| `id` | 推奨 | block 内で一意の小文字英数字と `-`。省略時は `name` から作成 |
| `name` | はい | メニューに表示する名前 |
| `values` | はい | `{入力 id: 値}`。数値系は有限の数、`color` は `#rrggbb`、`menu` は `items` のいずれか。`boolean` は指定不可 |

プリセットを選んでも、reporter を差し込んだ入力は変更しません。プラグインの `translations` では
`{"bloom": {"presets": {"soft-glow": "ソフトグロー"}}}` のようにプリセット名を翻訳できます。

## schema version 2: program と PenFX adapter

single-pass だけでは、Gaussian blur の複数 pass、depth texture、displacement costume、前 frame、CPU pixel sort、buffer stack
などを同じ意味で表現できません。version 2 では fragment program 群と、既存の同期 PenFX orchestration を結ぶ
`implementation` を宣言できます。

```json
{
  "format": "shading.app/penfx-shader",
  "version": 2,
  "id": "my-gaussian-variant",
  "name": "My Gaussian Variant",
  "programs": [
    {
      "id": "gaussian",
      "file": "gaussian.glsl",
      "bind": "gaussian"
    }
  ],
  "blocks": [
    {
      "id": "gaussian-blur",
      "name": "gaussian blur",
      "text": "gaussian blur type: [TYPE] value: [VALUE] mix: [MIX] %",
      "implementation": {"type": "penfx", "opcode": "gaussianBlur"},
      "inputs": [
        {"id": "TYPE", "label": "type", "type": "menu", "items": ["normal", "horizontal", "vertical"]},
        {"id": "VALUE", "label": "value", "type": "number", "defaultValue": 5},
        {"id": "MIX", "label": "mix", "type": "number", "defaultValue": 100}
      ]
    }
  ]
}
```

`programs[].bind` に指定できるのは、本体の合成用 program（`copy`、`composite`、`groupOver`）と、
インストール済みプラグインが `registerProgram` で公開している program slot（例: Blur プラグインの `gaussian`）です。
block の実行時だけ、その package の program が slot に割り当てられます。他の package や既定ブロックの shader を
グローバルに上書きしません。

`implementation.opcode` に指定できるのは、インストール済みプラグインが PenFX に追加したメソッド
（例: `contrast`、`gaussianBlur`）です。shader package から任意の JavaScript は呼べません。
必要なプラグインがない状態で読み込んだ project の package は、そのまま保持・保存され、
プラグインをインストールすると有効になります。

互換 `opcode`（`penfx_contrast` などの block id）はプラグインが登録する package だけが使えます。
zip の package は package 固有の opcode になり、`penfx-builtins` と `penfx-core` という package id は使用できません。

## GLSL の契約

PenFX は WebGL 1 の GLSL ES 1.00 fragment shader を使います。完全な fragment shader を `.glsl` に書いてください。`#version 300 es`、`in` / `out`、`texture()` など WebGL 2 専用構文は使えません。

次の uniform と varying は PenFX が用意します。

```glsl
precision highp float;

varying vec2 v_uv;          // 左下 (0, 0) から右上 (1, 1)
uniform sampler2D u_image;  // 現在の Pen レイヤー
uniform vec2 u_resolution;  // ステージの pixel サイズ (表示解像度に依存しない)
uniform float u_time;       // Movie timeline の秒数
uniform int u_frame;        // timeline time × frame rate
```

`u_image`、`u_resolution`、`u_time`、`u_frame` は予約名なので manifest の input には指定できません。`u_time` と `u_frame` は実時間ではなく Movie timeline 由来のため、同じ frame は同じ値になります。

半径・オフセット・中心などの pixel 単位の値は、ステージの pixel (`u_resolution` の単位) で扱います。Pen レイヤーの実際の解像度はプレビューの表示サイズ、フルスクリーン、書き出しで変わりますが、`1.0 / u_resolution` を使って uv に変換すれば、どの解像度でも同じ見た目になります。`gl_FragCoord.xy` も自動でステージの pixel 座標に換算されます。

Pen レイヤーの色は premultiplied alpha です。RGB を処理するときは一度 straight color に戻し、出力時に alpha を掛け直すと透明な輪郭が汚れにくくなります。

Objects の `grouping` 内では、`u_image` はグループ専用の透明な描画バッファです。single-pass のカスタムシェーダーの出力 alpha は入力画像の alpha を上限とするため、`alpha = 1` を出力してもグループ外の背景を塗りつぶしません。半透明の入力をそのまま返した場合も alpha を二重に掛けません。変形などで元の描画範囲外へ出力する場合は、この制限に注意してください。

まだ何も描画していない空のグループでは、この alpha 制限を適用しません。星空などを生成するシェーダーでグループの最初の画像を描画でき、その後に `alpha` などのエフェクトを適用できます。

manifest の block に `"groupEffectScope": "expanded"` を指定した場合は、既存の拡張範囲エフェクトと同じく背景を含む画像を入力とし、この alpha 制限を適用しません。グループ外での実行は従来どおり Pen レイヤー全体が対象です。

```glsl
precision highp float;

varying vec2 v_uv;
uniform sampler2D u_image;
uniform vec2 u_resolution;
uniform float u_time;
uniform int u_frame;
uniform float u_amount;
uniform vec3 u_tint;
uniform int u_mode;
uniform float u_mix;

vec3 straightColor(vec4 pixel) {
  return pixel.a > 0.00001 ? pixel.rgb / pixel.a : vec3(0.0);
}

void main() {
  vec4 pixel = texture2D(u_image, v_uv);
  vec3 original = straightColor(pixel);
  float wave = sin((v_uv.y * 24.0) + u_time * 2.0) * u_amount * 0.01;
  float strength = u_mode == 0 ? 0.5 : 1.0;
  vec3 changed = original + (u_tint * wave * strength);
  vec3 result = mix(original, changed, clamp(u_mix, 0.0, 1.0));
  gl_FragColor = vec4(clamp(result, 0.0, 1.0) * pixel.a, pixel.a);
}
```

## zip の作成と読込

サンプルは [`examples/penfx-shader-packages/tint-wave`](../examples/penfx-shader-packages/tint-wave) にあります。そのディレクトリで次を実行すると zip を作れます。

```sh
zip -r tint-wave.zip shading-shader.json tint-wave.glsl
```

shading.app で `Looks` → `Custom Shaders` → `Import shader` を押し、作成した zip を選択します。GLSL は読込時に WebGL で compile/link 検証され、成功した block がその場でツールボックスに追加されます。block の実行は既定 PenFX と同様に同一 VM tick 内で完了し、Promise や待ち時間を Scratch VM に返しません。

読み込んだ manifest と GLSL 本文は `.shade` 内の `penFXShaders` に保存されます。そのため、元の zip がなくてもプロジェクトを開き直せます。プラグインが登録した package は project へ保存しません（project には使用したプラグインの参照だけが残ります）。custom shader を含むプロジェクトは Movie 専用機能として扱われます。

## 制限と安全性

- zip は 10 MB 以下、展開後の shader 全体は 2 MB 以下です。
- 1 shader は 512 KB 以下、shader 全体は 4 MB 以下、1 package は最大64 blocks／64 programs、1 block は最大24 inputs です。
- zip 内の JavaScript、HTML、画像などは実行も読込もしません。
- GLSL は GPU 上で実行されます。複雑すぎる loop や極端に重い sampling は描画停止や GPU reset の原因になります。信頼できない zip は読み込まないでください。
- schema version 1 は single-pass effect です。version 2 の adapter はインストール済みプラグインが公開した PenFX pipeline だけを利用でき、package 由来の JavaScript は実行しません。

## よくあるエラー

- `Shader file not found in zip`: manifest の位置を基準にした `file` の相対パスを確認します。
- `text placeholders must match`: `inputs[].id` と `text` 内の `[ID]` を一致させます。
- compile/link error: WebGL 1 構文、uniform の型、`varying vec2 v_uv`、`void main()` を確認します。
- 同名 package が置き換わる: `id` が同じ package は更新として扱われます。別 package にする場合は別の `id` を使います。
