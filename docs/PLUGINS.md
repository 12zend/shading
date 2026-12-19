# shading.app プラグイン仕様

プラグインは zip で配布する JavaScript のパッケージです。エフェクトに限らず、ブロックのカテゴリ、描画処理、
エディターのタブや UI、プロジェクトに保存するデータなどを追加できます。これまで本体に内蔵されていた
エフェクト（ぼかし、グロー、色調補正、LUT、Genshade など）は、公式プラグインとして
[shading-plugins](https://github.com/12zend/shading-plugins) に移りました。

## 読み込みと管理

- **読み込み**: コードエリア左下のボタン（旧「拡張機能を追加」）か、Plugins タブの「プラグインを追加」を押すと、
  zip の選択画面が開きます。zip は複数まとめて選択できます。選んだ zip は実行される前に検査され、
  インストール確認画面（セキュリティ検査の結果）にまとめて表示されます。個別にチェックを外して除外でき、
  依存関係のあるプラグインは依存先から順にインストールされます。
- **管理**: エディターの「Plugins」タブ（メニューの「編集」→「プラグイン…」でも開きます）で、インストール済み
  プラグインの一覧と削除ができます。各プラグインのオン／オフは「エディターを再読み込みしたときに読み込むか」の
  設定で、切り替えても実行中のプラグインはそのまま動き、再読み込み後に反映されます（タブの「今すぐ再読み込み」で反映）。
- インストールしたプラグインはブラウザ（IndexedDB）に保存され、次回起動時にプロジェクトより先に読み込まれます。
  保存された zip が確認時のハッシュと一致しない場合は読み込みません。

## zip の構成

```text
my-plugin.zip
└── my-plugin/                ← フォルダごと zip にしても、中身だけを zip にしてもよい
    ├── shading-plugin.json   ← 必須
    ├── main.js               ← 必須（manifest の main）
    ├── lib/…                 ← 任意の .js / .json
    └── shaders/…, assets/…   ← GLSL、画像、WebAssembly など任意のファイル
```

ビルドは不要です。フォルダを `zip -r my-plugin.zip my-plugin` するだけで読み込めます。

### shading-plugin.json

```json
{
  "format": "shading.app/plugin",
  "formatVersion": 1,
  "id": "my-plugin",
  "name": "My Plugin",
  "version": "1.0.0",
  "description": "What it adds.",
  "author": "Your name",
  "license": "MIT",
  "main": "main.js",
  "permissions": ["network"],
  "dependencies": [],
  "recommends": ["blur"],
  "locales": {"ja": {"name": "マイプラグイン", "description": "追加する機能の説明"}}
}
```

| フィールド | 必須 | 内容 |
| --- | --- | --- |
| `format` / `formatVersion` | はい | `shading.app/plugin` / `1` |
| `id` | はい | 小文字英数字と `-`、最大48文字。同じ id を読み込むと置き換え |
| `name`, `version`, `description`, `author`, `license`, `homepage` | 推奨 | 確認画面と管理画面に表示 |
| `main` | 任意 | 起動する .js（既定 `main.js`） |
| `permissions` | 任意 | 使う機能の申告。`network` `storage` `dynamic-code` `wasm` `workers` `dom` `navigation` `clipboard` `media` |
| `dependencies` | 任意 | 先に有効化が必要なプラグイン id |
| `recommends` | 任意 | 併用を推奨するプラグイン id（管理画面に表示） |
| `locales` | 任意 | 言語ごとの `name` / `description` |

`permissions` は実行を制限するものではありません（プラグインはエディターと同じ権限で動きます）。
検査で見つかった機能が申告されていない場合、確認画面に「マニフェストで未申告」と表示されます。

## main.js

プラグインは CommonJS で書きます。`require('shading')` でプラグイン用 API を、`require('./lib/x.js')` や
`require('./data.json')` でプラグイン内のファイルを読み込めます。npm パッケージやネットワーク上のコードは
読み込めません（必要なら zip に同梱してください）。

```js
exports.activate = shading => {
    // 同期的にブロックなどを登録する。非同期の読み込みがある場合は Promise を返すと、
    // プロジェクトの読み込みはそれを待つ。
};
exports.deactivate = () => {}; // 任意
```

API で登録したもの（ブロック、タブ、スタイル、プロジェクトデータなど）は、プラグインを無効化・削除すると自動で元に戻ります。

## API（`shading`）

| API | 内容 |
| --- | --- |
| `shading.plugin` | id, name, version, manifest |
| `shading.vm` / `runtime` / `renderer` | Scratch VM と描画エンジン |
| `shading.scratch` | `ArgumentType`, `BlockType`, `Cast` |
| `shading.l10n.getLocale()`, `localize(locale, en, ja)` | 表示言語 |
| `shading.files.list()`, `has(path)`, `text(path)`, `json(path)`, `bytes(path)`, `url(path)` | zip 内のファイル（同期）。`url` は blob URL |
| `shading.extensions.register(extension)` | 独自カテゴリ（Scratch 拡張と同じ `getInfo()` 形式） |
| `shading.penfx.registerBlocks(package, options)` | Looks（`penfx`）のブロック群を追加（[shader package](PENFX_SHADER_PACKAGES.md) 形式、`implementation` で PenFX メソッドを呼ぶ。block の `presets` で複数の入力をまとめて設定するプリセットメニューが付く）。ブロックは[プラグインのカテゴリ](#ブロックのカテゴリ)に並ぶ |
| `shading.penfx.addToolbox({id, order, label, blocks, menus})` | Looks（`penfx`）の任意のブロック定義を追加。ブロックはプラグインのカテゴリに並ぶ |
| `shading.penfx.extendPenFX(install)` | ブロックが呼ぶ PenFX メソッドを追加（`install({PenFX, vm})` 形式でも可） |
| `shading.penfx.extendEngine(install, {onResize})` | 描画エンジンにメソッドを追加 |
| `shading.penfx.registerProgram(name, glsl, {boundsPadding})` | エンジンで使う fragment program を登録 |
| `shading.penfx.helpers`, `vertexShader`, `createPreviewRenderer()` | 引数変換ヘルパー、頂点シェーダー、サムネイル用の描画 |
| `shading.objects.addBlocks({blocks, menus, methods, toolboxXML})` | レイヤー（Objects）のブロックを追加。`blocks` / `menus` は `getInfo()` 形式（opcode は `objects_<opcode>`）、`methods[opcode](args, util)` が実行され、`toolboxXML` がプラグインのカテゴリに入る。`menus` の `items` は関数でもよい |
| `shading.objects.draw(util, configuration)` | 描画ブロックと同じ設定（`source`, `asset`, `text`, `italic`, `color`, `position`, `rotation`, `scale`, `size`, `width`, `height`, `time` など）で描画する。呼び出し元のトランスフォーム・時間スコープ・シーン・グループ化に従う |
| `shading.objects.getTime(util)`, `posterizeTime(time, fps)`, `getFramerate()` | ブロックが評価される時刻（秒。ローカル時間ブロック・モーションブラー／エコーのサンプル・シミュレーションのステップの中ではその時刻）、時間のポスタライズ、プロジェクトのフレームレート |
| `shading.objects.runWithTransform(util, transform)` | 呼び出した C ブロックの中のスタックを、移動ブロックと同じ規則で `{position, anchor, rotation, scale}` を掛けて実行する（回転は度、X→Y→Z の順） |
| `shading.objects.runWithLocalTime(util, mode, a, b)` | 呼び出した C ブロックの中身を、ローカル時間ブロック（`time [MODE] [A] [B]`）と同じ規則で評価する。`mode` は `offset` / `speed` / `posterize` / `freeze` / `loop` / `reverse` / `remap`（未知の値は `offset`）。easing・PenFX・Objects・ビデオ・シミュレーションの読み取りすべてに効く |
| `shading.objects.runTimeSampling(util, samples, {composer, opacity})` | 中身をサンプルごとの時刻で評価して 1 枚にする（モーションブラー・エコーと同じ仕組み）。`samples` と `composer` は[時間サンプリングと合成器](#時間サンプリングと合成器) |
| `shading.objects.registerTimeComposer(name, {begin, layer, end})` | サンプルのレイヤーを独自に合成する合成器を登録する。規則は[時間サンプリングと合成器](#時間サンプリングと合成器) |
| `shading.objects.MAX_TIME_SAMPLES` | 1 回の時間サンプリングで評価できるサンプルの最大数（64） |
| `shading.simulation.registerSolver(solver)` | シミュレーションで使うソルバー（物理エンジンなど）。`{id, create(settings), beforeStep(world, ctx), step(world, dt), snapshot(world), restore(bytes), dispose(world), readPose(world, bodyName)}`。詳細は [SIMULATION.md](SIMULATION.md) |
| `shading.simulation.addBlocks({blocks, menus, methods})` | Simulation のブロックを追加（形式は `objects.addBlocks` と同じ、opcode は `simulation_<opcode>`）。ブロックはプラグインのカテゴリに並ぶ |
| `shading.simulation.getContext(util)` | シミュレーションのスクリプトの中では `{name, phase, stepIndex, time, dt, state, random(seed), createWorld(solverId, settings), getWorld()}`、それ以外では `null` |
| `shading.simulation.sample(name, key, time, util)`, `readPose(name, bodyName, time, util)` | ステップ間を補間した S(t) の値と、ソルバーの剛体の姿勢 `{position, quaternion}`。`time` を省略すると `util` のブロックの評価時刻。まだ計算していない時刻は近い計算済みの値を返し、そのフレームは計算後にやり直される |
| `shading.objects.getInstanceId(util)`, `hash(text)` | ブロックのインスタンスごとに安定した ID と、乱数の種にできるハッシュ |
| `shading.objects.getFonts()`, `measureText(font, text)`, `TEXT_SIZE` | テキストに使えるフォント（`{name, value}`）、size 100 での文字幅（ステージ単位）、size 100 での文字の大きさ（48） |
| `shading.easing.progress(type, progress, power)`, `value(options, time)` | イージングブロックと同じ計算（`value` は `{type, v0, v1, t0, t1, power, speed}`、speed は elastic の振動） |
| `shading.ui.useBlockRows(ScratchBlocks, block, inputNames)` | ブロックを複数行で表示する（`inputNames` の入力で改行）。ブロックの `init` から呼ぶ |
| `shading.blocks.define(categoryId, (ScratchBlocks, {locale, vm}) => …)` | ブロック定義のカスタマイズ（独自フィールドなど） |
| `shading.blocks.filterToolboxXML(categoryId, xml => xml)` | ツールボックス XML の調整。`penfx` などの本体のカテゴリ id のフィルターは、プラグインのカテゴリに移ったそのカテゴリのブロックにもかかる |
| `shading.ui.definePresetMenuBlock(ScratchBlocks, options)` | サムネイル付きプリセット選択メニュー。`source.onSelect(entry, block)` で選択時に他の入力も設定できる |
| `shading.ui.defineFontMenuBlock(ScratchBlocks, {menu, extensionId?, colours?})` | フォントのメニューを、draw ブロックと同じメディア選択画面（フォントだけ、読み込み・削除付き）で選べるようにする。値は従来どおりフォントの value。`shading.blocks.define` から呼ぶ |
| `shading.ui.setBlockInputs(block, values)` | Blockly ブロックの入力（`{入力名: 値}`）をまとめて書き換える。reporter が入った入力は変更しない |
| `shading.gui.addTab({id, label, icon, component \| mount})` | コスチューム・音などと並ぶタブ。React コンポーネントか DOM の `mount(container)` |
| `shading.gui.addStyle(css)`, `addMenuItem({label, onClick})`, `notify(message)` | CSS、管理画面のコマンド、通知 |
| `shading.gui.react` | エディターの React / ReactDOM / `AssetPanel` など |
| `shading.project.registerData(key, {serialize, deserialize})` | プロジェクトに保存するデータ。`deserialize` はブロックの読み込み前に待たれる |
| `shading.project.onLoad(callback)`, `markChanged()` | プロジェクト読み込みの前処理、変更通知 |
| `shading.plugins.whenReady(id)`, `isActive(id)`, `getExports(id)` | 他のプラグインとの連携 |
| `shading.runWithoutWaiting(promise)` | ブロックから非同期処理を開始する |
| `shading.onDispose(callback)` | 無効化時の後処理 |

### ブロックのカテゴリ

`penfx.registerBlocks`・`penfx.addToolbox`・`objects.addBlocks`・`simulation.addBlocks` で追加したブロックは、
本体のカテゴリ（エフェクト・レイヤー・Simulation）には並ばず、**プラグインごとのカテゴリ**にまとまります。

- カテゴリ名はプラグインの `name`（表示言語の `locales.<言語>.name` があればそれ）、id は `plugin-<プラグイン id>`。
  本体のカテゴリの後、`extensions.register` の独自カテゴリの前に並びます。
- プラグインのカテゴリの中は、レイヤー、エフェクト、Simulation の順にブロックが並びます。カテゴリの色は最初の
  ブロックのカテゴリの色です（ブロック自体の色・形は追加先のカテゴリのまま）。
- 変わるのは表示場所だけで、opcode（`penfx_…` / `objects_…` / `simulation_…`）、実行の仕方、保存形式は追加先の
  カテゴリのままです。`blocks.define` も追加先のカテゴリ id（`penfx` など）で使います。
- エフェクトのセクションの `label` は、1 つのプラグインが複数のセクション（`registerBlocks` / `addToolbox`）を
  追加したときだけ見出しとして表示されます。複数のセクションは `order` の順に並びます。

### ブロックの規則

[AGENTS.md](../AGENTS.md) の規則はプラグインのブロックにも適用されます。

- コマンドブロックは待たずに戻り、Scratch VM に `Promise` を返さないこと。非同期処理は `shading.runWithoutWaiting` で開始する。
- 画像やフォントなど非同期の資源は、プラグインの有効化時や `registerData` の `deserialize` で準備しておく。
- 描画ループ内で使われるブロックは、1 tick の中で完結し、途中のフレームを表示しないこと。
- タイムライン上の時刻（秒）を受け取る引数には `timelineTime: true` を付ける（例: `TIME: {type: ArgumentType.NUMBER, defaultValue: 0, timelineTime: true}`）。
  その値を入力している間はメインのタイムラインがプレビューになり、再生ヘッドが値の時刻へ移動し、再生ヘッドをドラッグすると値が書き換わる。
  確定すると再生ヘッドは元の位置に戻る。長さや間隔（秒数の差）には付けない。

### 時間サンプリングと合成器

`runWithLocalTime` / `runTimeSampling` / `registerTimeComposer` は API_VERSION 1 のまま追加された API です（Shading 1.18.0 以降）。
古いエンジンでも動かすプラグインは `typeof shading.objects.runTimeSampling === 'function'` で有無を確かめ、無いときは
C ブロックの中身をそのまま 1 回描く（`shading.objects.runWithTransform(util, {})`）などにしてください。

`runTimeSampling(util, samples, options)` の `samples` は 1〜`MAX_TIME_SAMPLES` 個の配列です。

| キー | 既定 | 意味 |
| --- | --- | --- |
| `delta` | 0 | ブロックの評価時刻からのずれ（秒）。負は過去 |
| `weight` | 1 | 既定の合成での重み（premultiplied の色に掛ける）。負は 0 |
| `operation` | `'add'` | 既定の合成: `'add'`（和）、`'over'`（上に重ねる）、`'under'`（後ろに重ねる）、`'max'`（チャンネルごとの最大） |
| `order` | 配列の位置 | 合成の順（小さい順） |
| `reference` | 最後の要素 | 基準サンプル。最後に評価し、音とビデオ音声はこのサンプルだけが鳴らす。複数あれば最初のもの |

- 有限でない数は既定値に、未知の `operation` は `'add'` になります。多すぎる分は `order` の大きいほうから捨てます（基準サンプルは残る）。
- サンプルが 1 個のときと、フレームの外（スクリプトのクリック実行など）では、基準サンプルだけを描きます。
- `options.composer` は `{name, params}`。**同じプラグインが**登録した合成器だけを使えます。`params` は JSON にできる値だけ
  （フレームグラフに入るため）。テクスチャが要るときはレンダーパス名などを文字列で渡し、合成器の中で引きます。
- `options.opacity`（0〜1、既定 1）は合成結果を描画面へ重ねるときの不透明度です。

`registerTimeComposer(name, composer)` の `name` は `/^[a-z][a-z0-9-]{0,47}$/`、同じプラグインで重複すると例外です。
プラグインを無効化・削除すると自動で解除されます。`composer` の `begin(ctx)` / `layer(ctx)` / `end(ctx)`（`layer` は必須）は
フレームグラフの実行時に**同期で**呼ばれます（Promise は待たれず、警告が出ます）。

1. 蓄積バッファーを作った後に `begin(ctx)`
2. サンプルごと（`order` の小さい順）に、そのサンプルを描き終えた後で `layer(ctx)`。既定の合成（`operation` と `weight`）は行わない。
   何も描かれなかったサンプルでは `ctx.layer` が `null`。フックの後で本体がレイヤーを解放するので、後で使うなら作業バッファーへコピーしておく
3. 最後に `end(ctx)`。その後、本体が `ctx.target` を `opacity` で描画面へ重ねる

| `ctx` のキー | 内容 |
| --- | --- |
| `engine` | PenFX エンジン（`_render(program, framebuffer, samplers, uniforms, integerUniforms)`、`_program(name)`、`_createBufferTexture()`、`gl`、`resolution`、`width` / `height` など） |
| `target` | 合成結果を描く蓄積バッファー `{framebuffer, texture, width, height, format}`（`format` は `'RGBA16F'` か `'RGBA8'`）。premultiplied |
| `layer` | そのサンプルのレイヤー `{texture, width, height}`（premultiplied）または `null` |
| `sample` | `{time, weight, operation, order, reference}`（`time` は `delta`） |
| `index` / `count` | 何番目か（0 から） / サンプル数 |
| `params` | `options.composer.params` |
| `state` | そのノードの実行の間だけ使える空のオブジェクト（作業バッファーなど） |

`ctx` は同じノードの実行中は同じオブジェクトで、`layer` / `sample` / `index` だけが変わります。

- 結果は入力（レイヤー・`params`・`sample`）だけで決まるようにする。前のフレームの状態を持ち越さず、`Date.now()` を使わない
  （どのフレームを何度・どの順で描いても同じ絵になること）。
- `target` を読みながら同じ `target` へ描かない（ANGLE でフィードバックループになる）。読み戻しが要るときは `state` に作業バッファーを
  作ってコピーしてから描く。作ったバッファーは `end` で `gl.deleteFramebuffer` / `gl.deleteTexture` する。
  フレームが途中で捨てられたときは `end` が呼ばれないことがあるので、`state` の後始末は合成器の責任です（本体は `state` を見ない）。
- フックは premultiplied の source-over（`blendFunc(ONE, ONE_MINUS_SRC_ALPHA)`）が有効な状態で呼ばれます。別のブレンドが要るなら
  フックの中で設定してください。各フックの後で本体が GL の状態を戻します。
- フックが例外を投げると、エラーを 1 回だけ出し、そのサンプルと残りのサンプルを既定の合成で続けます（`end` は呼ばない）。
- 合成器が登録されていない（プラグイン無しで開いた、無効化した）ときは既定の合成で描かれます。合成器が無くても破綻しないよう
  `weight` と `operation` を選んでください。

### 例: 時間をずらして重ねる C ブロック

2 つの時刻の差 `|今 − 過去|` を描きます。合成器が無いときは過去のサンプルの重みが 0 なので、今の絵だけが出ます。

```js
// main.js
exports.activate = shading => {
    const {BlockType, ArgumentType} = shading.scratch;
    shading.penfx.registerProgram('demoTimeDiff', shading.files.text('shaders/time-diff.glsl'));
    shading.objects.registerTimeComposer('diff', {
        begin: ctx => {
            ctx.state.previous = ctx.engine._createBufferTexture();
        },
        layer: ctx => {
            const {engine, layer, state, index} = ctx;
            if (index === 0) {
                // 過去のサンプルを作業バッファーへコピーしておく（layer はフックの後で解放される）
                if (layer) {
                    engine._render(engine._program('copy'), state.previous.framebuffer,
                        [{name: 'u_image', texture: layer.texture}], {}, []);
                }
                return;
            }
            if (!layer) return;
            engine._render(engine._program('demoTimeDiff'), ctx.target.framebuffer, [
                {name: 'u_image', texture: layer.texture},
                {name: 'u_previous', texture: state.previous.texture}
            ], {u_gain: ctx.params.gain}, []);
        },
        end: ctx => {
            ctx.engine.gl.deleteFramebuffer(ctx.state.previous.framebuffer);
            ctx.engine.gl.deleteTexture(ctx.state.previous.texture);
        }
    });
    shading.objects.addBlocks({
        blocks: [{
            opcode: 'timeDifference',
            blockType: BlockType.CONDITIONAL,
            branchCount: 1,
            text: 'time difference offset [OFFSET] sec gain [GAIN]',
            arguments: {
                OFFSET: {type: ArgumentType.NUMBER, defaultValue: -0.1},
                GAIN: {type: ArgumentType.NUMBER, defaultValue: 1}
            }
        }],
        methods: {
            timeDifference: (args, util) => {
                shading.objects.runTimeSampling(util, [
                    {delta: Number(args.OFFSET) || 0, weight: 0, operation: 'add'},
                    {delta: 0, reference: true}
                ], {composer: {name: 'diff', params: {gain: Number(args.GAIN) || 1}}});
            }
        },
        toolboxXML: '<block type="objects_timeDifference"/>'
    });
};
```

```glsl
// shaders/time-diff.glsl
precision highp float;
varying vec2 v_uv;
uniform sampler2D u_image;
uniform sampler2D u_previous;
uniform float u_gain;
void main() {
    vec4 now = texture2D(u_image, v_uv);
    vec4 before = texture2D(u_previous, v_uv);
    float alpha = max(now.a, before.a);
    gl_FragColor = vec4(min(abs(now.rgb - before.rgb) * u_gain, vec3(alpha)), alpha);
}
```

`copy` は本体の合成用プログラムです。サンプルは `order` の順（ここでは配列の順: 過去 → 今）に `layer` へ渡ります。

### 解像度と pixel 単位

Pen レイヤーの解像度は、ステージのサイズに表示倍率 (プレビューの表示サイズ、フルスクリーン、書き出しサイズ) を掛けたものです。エフェクトの半径やオフセットは、どの表示でも同じ見た目になるようにステージの pixel で扱います。

| Engine のプロパティ | 内容 |
| --- | --- |
| `this.resolution` | ステージの pixel サイズ。シェーダーの `u_resolution` に渡す |
| `this.width`, `this.height` | 作業バッファの実際の pixel サイズ (`readPixels` や `texImage2D` で使う) |
| `this.pixelScale` | ステージの 1 pixel が作業バッファの何 pixel か (`this.width / this.resolution[0]`) |

GLSL で `1.0 / u_resolution` を使って uv に変換する場合は何もしなくても解像度に依存しません。`gl_FragCoord.xy` もステージの pixel 座標に換算されます。CPU で pixel を直接処理する場合は、ブロックの pixel 単位の値に `this.pixelScale` を掛けてください。`boundsPadding` もステージの pixel で返します。

### 例: エフェクトを 1 つ追加する

```js
// main.js
exports.activate = shading => {
    const {mixAmount} = shading.penfx.helpers;
    shading.penfx.registerProgram('invert', shading.files.text('invert.glsl'));
    shading.penfx.extendEngine({
        invert (mix, blendMode) {
            this._singlePass(this._program('invert'), {u_mix: mix}, [], blendMode);
        }
    });
    shading.penfx.extendPenFX({
        invert (args) {
            this._safe(engine => engine.invert(mixAmount(args.MIX), this.blendMode));
        }
    });
    shading.penfx.registerBlocks({
        id: 'invert',
        name: 'Invert',
        blocks: [{
            id: 'invert',
            text: 'invert mix: [MIX] %',
            implementation: {type: 'penfx', opcode: 'invert'},
            inputs: [{id: 'MIX', type: 'number', defaultValue: 100}]
        }]
    });
};
```

### 例: 独自カテゴリとタブを追加する

```js
exports.activate = shading => {
    const {BlockType, ArgumentType} = shading.scratch;
    shading.extensions.register({
        getInfo: () => ({
            id: 'texttools',
            name: 'Text Tools',
            blocks: [{
                opcode: 'shout',
                blockType: BlockType.REPORTER,
                text: 'shout [TEXT]',
                arguments: {TEXT: {type: ArgumentType.STRING, defaultValue: 'hi'}}
            }]
        }),
        shout: args => `${String(args.TEXT).toUpperCase()}!`
    });
    shading.gui.addTab({
        id: 'notes',
        label: {en: 'Notes', ja: 'メモ'},
        mount: container => {
            container.textContent = 'Hello from a plugin';
        }
    });
};
```

## プロジェクトとの互換性

- プロジェクトを保存すると、使用しているプラグイン（ブロック・独自カテゴリ・保存データの提供元）が
  `shadingPlugins` に記録されます。プラグイン本体はプロジェクトに含めません。
- 必要なプラグインがない状態でプロジェクトを開くと、不足しているプラグイン名が表示されます。
  そのブロックは灰色のプレースホルダーとして表示・保存され、プラグインのデータもそのまま保存されます。
  プラグインをインストールすると元のブロックに戻ります。
- どのプラグインにも無い Looks ブロック（`penfx_…`）は「不明なプラグイン」として opcode が表示されます。
- `targets`、`penFXShaders`、`movie…` などの本体のキーはプラグインデータに使えません。

## セキュリティ

プラグインはサンドボックスなしで、エディターと同じ権限で動作します。任意の JavaScript を実行できるため、
**読み込むかどうかの判断と責任はユーザーにあります**。そのうえで、インストール前に次の確認を行います。

1. zip の検証: パス（`../`、絶対パス、シンボリックリンク）、ファイル数と展開後サイズ（zip bomb）、manifest。
2. 静的セキュリティ検査: すべてのファイルを調べ、該当箇所をファイル名・行番号・抜粋付きで表示します。

| 重大度 | 主な検出内容 |
| --- | --- |
| 高 | `eval` / `new Function`、動的 `import`、`<script>` 挿入、HTML/SVG 内のスクリプト、パスワード入力、別ページへの移動、デスクトップアプリ・Node.js の機能、標準関数の書き換え、Service Worker、マイニング、OS の実行ファイル |
| 注意 | ネットワーク通信、外部 URL、ブラウザ保存領域（IndexedDB など）、カメラ・マイク・位置情報、クリップボード、WebAssembly、Worker、iframe、大きな埋め込みデータ、難読化 |
| 低 | `postMessage`、`innerHTML`、文字列のデコード、圧縮されたコード |

「高」の項目がある場合は、「リスクを理解し、このプラグインの作者を信頼します」にチェックを入れるまで
インストールできません。検査は既知のパターンを探すもので、偽装されたコードを検出できない場合があることも
確認画面に明記しています。インストール後も、保存された zip のハッシュが確認時と異なる場合は読み込みません。

### 公式プラグインの署名

公式プラグインには `shading-plugin.sig`（ECDSA P-256 の署名）が入っています。署名の対象は、
`shading-plugin.sig` を除くプラグイン内の全ファイルの SHA-256 です。そのため、フォルダをどう zip にしても
検証でき、ファイルを 1 つでも変更・追加・削除すると署名は無効になります。

| 表示 | 意味 |
| --- | --- |
| 公式・署名済み | 本体に組み込まれた公開鍵（`src/lib/plugins/signature.js` の `OFFICIAL_KEYS`）で検証できた |
| 非公式 | 署名がない。サードパーティのプラグイン |
| 署名が無効 | 署名はあるがファイルと一致しない、または未知の鍵。改変された公式プラグインの可能性があるため「高」リスクとして扱う |

- 確認画面と Plugins タブに表示します。署名は起動時にも毎回検証し直します（保存済みの判定結果は信用しません）。
- `/install` の一括インストールは、有効な公式署名のあるプラグインしか保存しません。
- 署名が示すのは配布元だけです。署名済みでも、プラグインがエディターと同じ権限で動くことは変わりません。
- 署名は shading-plugins の `node scripts/sign.mjs` で作成します（手順は shading-plugins の README を参照）。
  秘密鍵はリポジトリに含めません。鍵を追加・失効させる場合は、`OFFICIAL_KEYS` と shading-plugins の
  `signing-keys.json` を両方更新してください。

## 公式プラグイン

| id | 内容 |
| --- | --- |
| `color-adjust` | コントラスト・明るさ・彩度・トーンマップ・クロマキー・グラデーションオーバーレイなど |
| `color-grading` | 手動カラーグレーディングとワンクリック・ルック（サムネイル付き） |
| `lut` | LUT ブロックと LUT タブ |
| `blur` | ガウス・方向・放射・レンズぼかし、被写界深度 |
| `glow` | ブルーム、ディープグロー |
| `stylize` | 縁取り、エッジ検出、シャープ、FXAA、DoG、桑原フィルター |
| `film` | RGBずれ、フィルム粒子、ディザ、網点、アスキー、ブラウン管、VHS、グリッチ |
| `lens` | 色収差、レンズ歪み、ビネット、構図ガイド、フレーム、ズーム、深度フォグ |
| `distort` | 波、パルス、ピクセル化、ストレッチ、ミラー、変形、ディスプレイスメント |
| `fractal-noise` | フラクタルノイズ |
| `pixel-sort` | ピクセルソート |
| `blob-tracking` | ブロブ検出と追跡枠 |
| `buffer-stack` | フレームの蓄積（残像・長時間露光） |
| `genshade` | ReShade FX エフェクト（コンパイラーとテクスチャを同梱） |
| `easy` | ワンクリックのルック（他のエフェクトプラグインを組み合わせる） |
| `lyric-motion` | 歌詞の文字を1文字ずつ飛び込ませるリリックモーション（レイヤーのブロック） |

テスト（`test/unit/plugins`、`test/unit/util/pen-fx*.test.js`）は、隣に置いた shading-plugins の
チェックアウト（または環境変数 `SHADING_PLUGINS_DIR`）から公式プラグインを読み込んで実行します。

## 公式プラグインの一括インストール

`https://shading.app/install` で公式プラグインをまとめて検査・保存できます。
一覧の検査内容を確認し、作者を信頼するチェックを入れて「すべてを保存」を押してください。
保存は一つのIndexedDBトランザクションで行います。同じIDは更新・有効化し、それ以外のプラグインは維持します。
保存後にエディターを開くと、既存の読み込み処理が依存関係を解決して有効化します。

`npm run build` / `npm start` はNode.jsの `scripts/build-official-plugins.cjs` を実行し、
GitHubの `12zend/shading-plugins` のデフォルトブランチを一時フォルダーに浅くcloneします（Gitが必要です）。
直下の `shading-plugin.json` を持つ全フォルダーをZIP化し、SHA-256付きの一覧とともに
`build/official-plugins/` に20MiB以下の分割ファイルとして出力します（ブラウザで結合後に検証）。ZIP・プラグインソースは本体リポジトリにはコミットしません。
配信は同一オリジンの静的ファイルなので、実行時のGitHub APIやCORS設定は不要です。
新しい公式プラグインや更新の反映にはサイトの再ビルド・再デプロイが必要です。

ローカルのチェックアウトや固定コミットを使う場合は、
`SHADING_PLUGINS_DIR=/path/to/shading-plugins npm run build` を指定してください。
生成だけ行う場合は `npm run build:plugins` を使います。
Cloudflareの静的アセットは `/install` を生成済みの `install.html` に解決します。
