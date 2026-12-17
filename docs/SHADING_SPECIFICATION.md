# Shading 仕様書（現行機能）

## 1. 文書の位置付け

- 基準日: 2026-08-27
- 対象: `/Users/kobajin/Desktop/shading` の現行実装
- 本書でいう「現行ブロック」は、`src/lib/make-toolbox-xml.js` が生成する現在のツールボックスに表示されるブロックを指す。
- `getInfo()`、VM の primitive 登録、コンパイラー互換登録に残っているだけのブロックは、現行ブロックに含めない。
- 非表示ブロックは、既存プロジェクトの読み込み・実行・再保存に必要な範囲でのみ互換性を維持する。

現行パレットとランタイム登録は別の層である。Movie の旧 Looks ブロックと旧 Objects ブロックは読み込みのために登録されていても、現在のユーザー向け機能一覧には含めない。My Blocks Shader は削除され、Custom Shader（PenFX）がメインのシェーダー機能となる。

## 2. システム概要

Shading は Scratch VM を実行基盤とし、Movie の時間軸、Objects の描画、PenFX の合成、Three.js の 3D 描画、メディア資産管理、タイムライン書き出しを追加する。

```text
Scratch Blocks / UI
        │
        ▼
Scratch VM primitive
        │  同一 VM tick 内で状態または frame graph に記録
        ▼
MovieAssetManager ── PenFX compositor ── Movie framebuffer
        │
        └──────────── Three.js model scene / camera / lights
                                │
                                ▼
                       preview / rendered frames
                                │
                                ▼
                         MP4 / WebM / PNG / WAV
```

### 2.1 初期化責務

`src/containers/gui.jsx` は VM に次の機能を導入する。

- Movie easing (`operator_easing`)
- `MovieAssetManager`
- PenFX
- My Blocks Scene のコンパイラーと PenFX カスタムシェーダー経路

`src/containers/blocks.jsx` は Scratch Blocks 側のブロック定義、Objects のカスタム UI、PenFX のカスタム UI の動的カテゴリ登録を行う。

`src/lib/make-toolbox-xml.js` が、実際に表示するカテゴリとブロックの一次情報である。

### 2.2 MovieAssetManager

VM ごとに 1 個の `MovieAssetManager` を持つ。主な責務は次のとおり。

- タイムライン、再生・停止・シーク、キーフレーム
- ビデオ、コスチュームグループ、モデル、フォントの資産管理
- ターゲットごとの Objects 描画状態
- カメラ、ライト、モデルシーン、建築プリミティブ
- frame graph の収集・直列実行
- Movie frame transaction
- 音声イベントとレンダリングフレームの収集
- プレビューおよびファイル書き出し
- 非同期処理の状態、世代番号、キャッシュ、エラー通知

### 2.3 描画経路

- コスチューム、テキスト、ビデオのObjects描画はrenderer内のテクスチャ準備と直接描画を利用する。SVGコスチュームは最大のキャッシュ解像度を使う。
- `objects_scene` の中でまとめられた Objects の描画は、Three.js の 1 つの深度バッファを共有する 3D シーンとして実行できる。
- 通常の Draw ノードは既存の色・画面座標セマンティクスを維持し、MovieBufferへ直接合成する。
- PenSkinと旧スタンプAPIは削除済み。グループ隔離・エフェクト・フレーム公開用のバッファはrendererが管理する。
- カメラは Draw/Scene ノードにスナップショットされ、同一 frame 中の後続変更で過去の描画結果が変わらない。

### 2.4 新規プロジェクト

新規プロジェクトは、`main` スプライトに空の `render frame` hat（ID `shadingDefaultRenderFrame`、`src/lib/default-project/default-render-frame.js`）を 1 つ置いた状態で始まる。

### 2.5 初回チュートリアル

エディターを初めて開いたブラウザーでは、チュートリアルを完了するかスキップするまで、プロジェクトの読み込み後にチュートリアルを表示する。

- 進行状況は `localStorage` の `shading:tutorial`（`status`: `active` / `completed` / `skipped`、`step`）に保存し、再読み込み後は同じページから再開する。
- 「編集」→「チュートリアル」で最初から再開できる。
- 文言は日本語（`ja`、`ja-Hira`）と英語で、`src/lib/tutorial/locales/` に置く。エディターの言語に合わせて切り替わる。
- 最初のページでは公式プラグイン（`color-adjust`）が有効かを確認し、無効なら `/install` での導入とエディターの再読み込みを案内する。導入されるまで先に進めない。
- 各ページはタブ・カテゴリーを切り替え、説明対象（カテゴリー、パレットのブロック、タブ、タイムライン、レンダリング設定など）をリングで示す。
- チュートリアルのスクリプトは `main` スプライトに、ID が `shadingTutorial_` で始まるブロックとして置く。ページごとの段階（`tutorial-blocks.js` の `TUTORIAL_STAGES`）は累積的で、前後の移動や再開時は段階全体を置き直す。ユーザー自身のブロックは変更せず、チュートリアルのブロックにつないだものは独立したスクリプトとして残す。
- 完了またはスキップすると、チュートリアルのブロックに通常の ID を付け直してユーザーのスクリプトとして残す。再度チュートリアルを実行すると、新しいスクリプトは既存のスクリプトの下に置く。
- 新規プロジェクトの `render frame` hat が未変更（単独で、何もつながっていない）なら、チュートリアルは最初にスクリプトを置くときにそれを取り除き、その位置にチュートリアルのスクリプトを置く。
- チュートリアルはブロック・primitive を追加しない。VM への変更は同期的なブロック操作と `emitWorkspaceUpdate` だけで行う。

## 3. 現在表示されるブロック

### 3.1 カテゴリ構成

現在の Movie 用ツールボックスは、概ね次の順で構成される。

| 表示カテゴリ | 実装上の ID | 内容 |
| --- | --- | --- |
| Objects | `objects` | オブジェクト描画、合成、時間レポーター、ライト |
| Looks | `penfx` | PenFX。標準 Looks ではなく、PenFX の動的カテゴリ |
| Camera | `motion` | カメラ操作とカメラレポーター |
| Events | `events` | `initialize`、`render frame`、通常のブロードキャスト |
| Simulation | `simulation` | シミュレーションの hat、状態、時間、シード付き乱数、S(t) の読み取り（§14） |
| Control | `control` | Scratch の制御ブロック |
| Sensing | `sensing` | Scratch のセンシングブロック |
| Operators | `operators` | Scratch の演算子と `easing` |
| Variables | `data` | Scratch の変数・リスト |
| My Blocks | `procedures` | Scratch の通常のカスタムブロック |
| My Blocks Scene | `myBlocksScene` | `scene(vec3 p)` を定義する動的カスタムブロック |

標準の `looks` カテゴリは現在の Movie ツールボックスでは表示しない。古い opcode の読み込み処理は別途維持する。`Pen` は削除し、消去と現在のスプライトの描画をレイヤーカテゴリーへ移した。`My Blocks Scene` は表示する。`My Blocks Shader` は削除され、Custom Shader（PenFX の `Import shader`）がメインとなる。

### 3.2 Objects

現行の Objects カテゴリに表示するブロックは次のとおり。

| Opcode | 表示内容・役割 |
| --- | --- |
| `objects_draw` | `layer`（レイヤー）ブロック。コスチューム、コスチュームグループ、ビデオ、テキスト、モデルを描画し、音声を再生する |
| `objects_shape` | 多角形・星・曲線星・花形などの手続き型シェイプを描画。`objects_draw` の直下に表示 |
| `objects_arc` | 円弧を描画。`objects_draw` の直下に表示 |
| `objects_circularSegment` | 円弧セグメントを描画。`objects_draw` の直下に表示 |
| `objects_line` | 3D 座標間の線分を描画。`objects_draw` の直下に表示 |
| `objects_grouping` | サブスタックを 1 つのグループ（独立した描画レイヤー）として評価する C ブロック |
| `objects_bake` | サブスタックを 1 枚のレイヤーに描画し、そのレイヤーを 1 つの Draw として描く |
| `objects_transform` | 位置、アンカー、回転、XYZ スケールをサブスタックへ適用 |
| `objects_localTime` | サブスタックをローカル時間 t′（offset、speed、posterize、freeze、loop、reverse、remap）で評価する（§15.2） |
| `objects_motionBlur` | サブスタックをシャッター内の K 個の時刻で評価し、平均して 1 枚にする（§15.3） |
| `objects_echo` | サブスタックを `t + i·間隔` の時刻で評価し、`減衰^i` の不透明度で重ねる（§15.3） |
| `objects_composite` | 不透明度とブレンドモードをサブスタックへ適用 |
| `objects_scene` | 子 Objects を同一 3D シーン・深度バッファで評価 |
| `objects_timeWithin` | 現在時刻が指定範囲内かを返す |
| `objects_timelineTime` | Movie タイムラインの現在時刻を秒で返す |
| `objects_keyframeTime` | 1 始まりのキーフレーム番号から時刻を返す |
| `objects_leftKeyframeTime` | 2 つのキーフレーム時刻の早い方を返す |
| `objects_posterizeTime` | 時間を指定 FPS の刻みに量子化して返す |
| `objects_interpolateColor` | 2 色を時間範囲と easing で補間 |
| `objects_pass` | パス文字列を評価し、指定時刻の x/y 成分を返す |
| `looks_clearlight` | ユーザー定義ライトを全消去。opcode は旧 ID のまま |
| `looks_addpointlight` | 点光源を追加。opcode は旧 ID のまま |
| `looks_addlight` | スポット光源を追加。opcode は旧 ID のまま |

#### `objects_draw` の入力

- `SOURCE`: `costume`、`costume-group`、`video`、`text`、`model`、`sound`
- `ASSET`: レポーターを受け付ける入力。既定ではメディア選択メニュー（`objects_menu_media`）が入り、`種類:名前` 形式（例: `costume:コスチューム1`、`text:serif`）の値を返す。`種類:` の付かない値は `SOURCE` の種類で解釈する。レポーターを入れている間は種類が決まらないため、`TEXT`・`VIDEO_MODE`・`FRAME` などの入力をすべて表示する。旧形式の `ASSET` フィールドは読み込み時にこのメニューへ移行する
- `TEXT`: テキスト描画時の文字列
- `VIDEO_MODE`: ビデオのフレーム列再生またはタイムライン連動再生
- `FRAME`: ビデオまたはモデルのフレーム番号
- `SPEED`: ビデオ再生速度
- `VOLUME`: オブジェクトビデオの音量
- `PX`、`PY`、`PZ`: ワールド位置。既定値は `0, 0, 480`
- `RX`、`RY`、`RZ`: 回転角
- `SX`、`SY`、`SZ`: XYZ スケール。既定値は `1, 1, 1`
- `SIZE`: Scratch サイズ相当の倍率。既定値は `100`
- `WIDTH`、`HEIGHT`: 平面の幅・高さ倍率。既定値は `100, 100`
- `T1`、`T2`: 描画する時間範囲。既定値は `0` から無限大

資産名が見つからない場合は、セレクターの実装に従って最初の資産へフォールバックする。描画対象が時間範囲外なら、その frame では描画しない。

時間範囲は `objects_timeWithin`、`objects_timeRange`、描画範囲 `T1 ~ T2`、`objects_animate` などの補間ブロック、`operator_easing` で同じ式（`scratch-vm/src/lib/time-range.js`）を使う。範囲は両端を含み、`T1 > T2` なら両端を入れ替える。時間オフセットなどで生じる 1e-9 秒未満の浮動小数点誤差は境界上として扱うため、同じ frame でブロック間の判定がずれない。補間は開始時刻まで開始値、終了時刻から終了値になる。

#### Objects の合成規則

- `objects_grouping` の子ブロックは、現在の frame の 1 つのグループとして収集する。サブスタック内のエフェクトは、それより上で同じグループに描いた内容にだけ掛かる。描画が非同期で待機中の場合、以降のエフェクトはグループ内の描画がすべて終わってから適用する。
- `objects_grouping` は以前、2 つ目のサブスタック（`SUBSTACK2`、エフェクト）を持つ E 字型だった。古いプロジェクトやバックパックを読み込むと、`SUBSTACK2` のスタックを `SUBSTACK` の末尾へ連結する。
- `objects_transform` は位置、アンカー、回転、スケールを親から子へ累積する。
- `objects_composite` の不透明度は 0〜100 % を 0〜1 に変換する。
- ブレンドモードは `normal`、`add`、`mul`、`screen`、`overlay`、`darken`、`lighten`、`color dodge`。
- `objects_scene` は Objects の子描画を Three.js シーンへ集約し、同じ深度バッファで前後関係を決める。
- `objects_bake` の子は、外側の `objects_transform` を適用せずに透明な独立レイヤーへ描画する。子のエフェクト（ピクセルストレッチの中心など画面座標を使うものを含む）もこのレイヤーにだけ掛かり、`expanded` なエフェクトでもレイヤーの下の frame は参照しない。完成したレイヤーは、位置 `0, 0, 480`・回転 `0`・スケール `1` のステージサイズの Draw として描かれ、外側の transform はこの Draw に掛かる。したがって transform が無ければ bake の有無で見た目は変わらない。子はその時点の Camera で描画され、レイヤー自体は既定の Camera から見た位置に置く。bake の中では `objects_scene` を使える。bake を囲む `objects_scene` では bake がオフスクリーンパスになるため共有深度バッファは使えず、通常の順序描画に戻る。
- Scene 外の通常 Draw はMovieの直接テクスチャ描画経路で描画する。

### 3.3 Camera

`motion` カテゴリは表示名が `Camera` に変更されている。現行の表示ブロックは次のとおり。

#### コマンド

`motion_setcameraenabled`、`motion_setcamerato`、`motion_setcamerax`、`motion_setcameray`、`motion_setcameraz`、
`motion_changecameraxby`、`motion_changecamerayby`、`motion_changecamerazby`、
`motion_setcamerarotation`、`motion_changecamerarotationby`、
`motion_setcamerarotationorder`、`motion_setfov`、`motion_lookat`

#### レポーター

`motion_camerax`、`motion_cameray`、`motion_cameraz`、
`motion_camerarotationx`、`motion_camerarotationy`、`motion_camerarotationz`、
`motion_camerarotationorder`、`motion_fov`、`motion_focallength`

`motion_setcameraenabled`（`camera [on/off]`）は、他のカメラブロックと同じく状態を設定する。`off` にすると、それ以降の描画（Draw、Scene、bake、スプライトの投影）はカメラの設定ではなく既定の視点（位置・回転 0、既定 FOV）で描かれ、`on` に戻すとカメラの設定で描かれる。カメラの位置などの設定は `off` の間も保持され、レポーターもその値を返す。新規プロジェクトは `on` で始まる。同じ状態を繰り返し設定しても frame には何も追加しない。`off` の状態は `movieCamera.enabled: false` として保存し、`on` のときは書き出さない。

カメラの既定値は位置・回転が 0、回転順序が `XYZ`、FOV が約 `53.13` 度である。FOV と焦点距離は相互変換され、FOV は `0.001`〜`179.999` 度の範囲に正規化する。回転順序は Three.js が扱う 6 種類を使用する。

### 3.4 音声

Sound カテゴリは表示しない。音声は `objects_draw`（`layer`）のメディアメニューで選び（`sound:名前`）、その時間範囲・`SPEED`・`VOLUME` で再生する。選択中は位置・回転・スケール・サイズ・幅・高さの入力を隠す。primitive は描画せずに `sound_playattime` と同じ経路（`playSoundAtTime`）で再生し、`undefined` を返す。`sound_playattime` は表示しないが、旧プロジェクトのロード・実行用に登録を残す。音声の時間範囲はタイムライン時刻で判定し、`objects_localTime` などのローカル時間は適用しない。タイムラインの音量波形は、`render frame` スクリプト内の音声レイヤーと `sound_playattime` から求める。

再生規則（`sound_playattime` と音声レイヤーで共通）は次のとおり。

- `T1`、`T2` はタイムライン上の開始・終了時刻。
- `SPEED` は正数以外を `1` に補正する。
- `VOLUME` は 0〜100 % にクランプする。
- 再生中は同じブロックを frame ごとに再起動せず、同じ音源の再生状態を継続する。
- 一時停止中の `event_renderframe` 再評価はスクラブ用のため無音にする。ブロックを直接クリックした場合の試聴は許可する。
- 書き出し中は frame ごとの音声イベントとして収集し、速度、音量、パン、ピッチを反映する。

### 3.5 Events

- `event_initialize`: タイムライン書き出し開始時の初期化処理。既存スレッドを再起動する。
- `event_renderframe`: プレビューまたは書き出し対象の各 frame を構築するカスタム hat。既存スレッドを再起動する。
- `event_whenbroadcastreceived`、`event_broadcast`、`event_broadcastandwait`: 通常の Scratch ブロードキャスト。

`event_renderframe` はコマンドブロックではない。`runtime.startHats('event_renderframe')` の呼び出しは、hat 本体の実行を同期的に進める場合があり、呼び出し自体が VM の yield を作るとは限らない。

### 3.6 Operators

通常の Scratch 演算子に加え、現行の表示ブロックとして `operator_easing` を持つ。

```text
easing [TYPE] value [V0] ~ [V1] time [T0] ~ [T1]
power [POWER] speed [SPEED]
```

`TYPE` は `PowerIn`、`PowerOut`、`PowerInOut`、`CircIn`、`CircOut`、`CircInOut`、`ExpoIn`、`ExpoOut`、`ExpoInOut`。`POWER` は一次 easing の指数、`SPEED` は一次 easing に加える Elastic（残り距離に `1 - cos(経過秒数 × SPEED)` を掛けた揺れ）の角速度を指定する。`SPEED` が 0 なら Elastic は無効。Shading 1.8.0 までの `TYPE2`（`Elastic` / `Bounce`）と `STRENGTH` は廃止され、保存済みの値は無視される。時間が開始前なら `V0`、終了後なら `V1`、範囲内なら選択した easing で補間する。`T1 <= T0` の場合は、開始時刻より前なら `V0`、それ以外なら `V1` を返す。

ほかに次の演算ブロックを追加している。

| opcode | 表示 | 動作 |
| --- | --- | --- |
| `operator_le` | `[OPERAND1] ≤ [OPERAND2]` | `<` または `=` のとき真。比較規則（数値・大文字小文字を区別しない文字列）は `<` / `>` と同じ。 |
| `operator_ge` | `[OPERAND1] ≥ [OPERAND2]` | `>` または `=` のとき真。 |
| `operator_letters_of` | `[STRING] の [FROM] 番目から [TO] 番目の文字` | 1 始まりで両端を含む部分文字列。位置は切り捨て、文字列の範囲に収める。`FROM > TO` なら空文字。 |
| `operator_power` | `[NUM1] ^ [NUM2]` | `NUM1` の `NUM2` 乗（`Math.pow`）。 |

Objects の色補間などが使う共通 animation vocabulary には `Linear`、`BackIn`、`BackOut`、`BackInOut` も含まれる。

## 4. PenFX

PenFX は `penfx` extension として登録され、ツールボックス上では `Looks` と表示する。標準 Looks カテゴリとは別の機能である。

### 4.1 現行 UI

- `Import shader` ボタンから shader package を読み込む。
- 起動時に組み込み package `penfx-builtins` を登録する。
- 組み込み package は 59 ブロック、26 fragment program。
- package ごとにラベルとブロックを追加し、外部 package のブロックは package 固有 opcode を使う。
- `set-blend-mode` で PenFX の合成モードと opacity を指定できる。

組み込みブロックの ID は次のカテゴリに分かれる。

| 分類 | ブロック ID |
| --- | --- |
| 色・階調 | `contrast`, `brightness`, `gamma`, `saturation`, `alpha`, `color-grade`, `color-blindness`, `color-space-adjust`, `tone-map`, `auto-exposure`, `palette-swap`, `chroma-key`, `color-overlay`, `gradation-overlay` |
| 描画・ぼかし・形状 | `stroke`, `blob`, `rgb-shift`, `gaussian-blur`, `directional-blur`, `radial-blur`, `lens-blur`, `depth-of-field`, `fog`, `lens-distortion`, `bloom`, `deep-glow`, `edge-detection`, `sharpen`, `fxaa`, `difference-of-gaussians`, `kuwahara`, `chromatic-aberration`, `film-grain`, `dither`, `halftone`, `ascii`, `crt`, `vhs`, `glitch`, `vignette` |
| 合成・変形・バッファ | `composition`, `framing`, `zoom`, `wavy`, `fractalnoise`, `pulse`, `pixelate`, `pixel-stretch`, `mirror`, `transform`, `duplicate`, `pixel-sort`, `color-adjustment`, `displacement-map`, `stack-current-drawing`, `render-buffer-stack`, `clear-buffer-stack`, `buffer-stack-size`, `set-blend-mode` |

### 4.2 PenFX 実行契約

- PenFX の通常ブロックは VM primitive の視点では同期的に処理する。
- package の展開、GLSL の compile/link、program 登録などの遅い処理は `runWithoutWaiting` で開始する。
- package の初期化・検証で VM primitive から Promise を返さない。
- PenFX が Objects のグループ、render pass、matte、frame graph 内で呼ばれた場合は、その位置を保ったまま frame graph に収集する。
- frame 外の直接実行でも、GL state を保存・復元して後続の Scratch 描画へ影響させない。
- 色は premultiplied alpha を前提とする。GLSL で RGB を処理する場合は必要に応じて straight color に戻し、出力時に alpha を掛け直す。
- `u_time` と `u_frame` は実時間ではなく Movie タイムライン由来であり、同じ frame では同じ値になる。
  値はブロックを実行したスレッドの評価時刻（§15.1、reader `timeline`）で、ローカル時間・時間サンプリングの中では
  その時刻になる。非表示の旧時間スコープ（legacy）は適用しない。ブロック実行時に uniform として確定するので、
  frame graph に収集されて後で flush されても値は変わらない。`u_frame = round(u_time × framerate)`。

### 4.3 Custom shader package

詳細な package 形式、manifest、GLSL 制約、version 2 adapter、サイズ制限は [`PENFX_SHADER_PACKAGES.md`](/Users/kobajin/Desktop/shading/docs/PENFX_SHADER_PACKAGES.md) を正とする。

要点は次のとおり。

- format は `shading.app/penfx-shader`。
- version 1/2 を使用する。
- 1 package のブロック数は 1〜64、1 ブロックの input 数は最大 24。
- zip は最大 10 MB、展開後の shader 合計は最大 2 MB、1 shader は最大 512 KB、package 内 shader 合計は最大 4 MB。
- GLSL は WebGL 1 の GLSL ES 1.00 fragment shader。
- 任意の JavaScript は実行できない。
- version 2 adapter は既定 PenFX が公開する implementation opcode に限る。
- compile/link に失敗した package は登録しない。
- package のソースは `.shade` プロジェクト内の `penFXShaders` に保存できる。組み込み package は重複保存しない。
- Shader タブで編集する shader と manifest のない GLSL は、uniform 宣言から入力欄を作る。宣言行末尾のコメントの `@color`（`vec3`/`vec4`）、`@menu`（`int`/`float`）、`@default` で色・メニュー・初期値を指定でき、Shader タブの引数一覧からも注釈を書き込める。

## 5. タイムライン

### 5.1 設定

| 設定 | 既定値 | 正規化 |
| --- | ---: | --- |
| duration | 10 秒 | 0.1〜3600 秒。無効値は 10 秒 |
| framerate | 30 fps | 1〜120 fps |
| width / height | ステージサイズ | 設定 UI では各 1〜4096 px。読み込み時の下限は 1 px |
| rangeStart | 0 秒 | 0〜duration |
| rangeEnd | duration | rangeStart〜duration |
| exportFormat | `mp4` | `mp4`、`webm`、`png-sequence`、`png-frame`、`audio-wav` |
| reuseFrames | `true` | false のときキャッシュを使わない |

タイムラインのシリアライズ項目は `duration`、`exportFormat`、`framerate`、`height`、`keyframes`、`rangeEnd`、`rangeStart`、`reuseFrames`、`sound`、`width`。

### 5.2 UI 操作

タイムライン UI は次を提供する。

- 再生、ポーズ、停止
- 時刻のスクラブ
- キーフレームの追加・削除
- frame 単位の前後移動、先頭・末尾移動
- タイムライン表示のズーム
- 720p preview、1080p final、4K final のプリセット
- 書き出し範囲、解像度、FPS、形式、frame 再利用の設定
- キーボードショートカット（タイムライン右上の `?` ボタン、または `?` キーで一覧を表示）

キーボードショートカットは次のとおり。テキスト入力中は無効。修飾キーなしのキーは、何もフォーカスしていないときかタイムライン内の（テキスト入力以外の）要素にフォーカスがあるときに働く。シーク・キーフレーム操作は書き出し中は無効。`Mod` は macOS では ⌘、それ以外では Ctrl。

| キー | 動作 |
| --- | --- |
| Space / Shift+Space | 再生・ポーズ / 停止して先頭へ |
| ← → ↑ ↓、`,` `.` | 1 frame 前後へ |
| Shift+← / Shift+→ | 1 秒前後へ（frame にスナップ） |
| Home / End | 先頭 / 末尾へ |
| `[` / `]` | 前 / 次のキーフレームへ移動して選択 |
| K / Shift+K | 再生ヘッド位置にキーフレームを追加 / 選択中のキーフレームを削除 |
| `+` / `-` / `0` / `\` | ズームイン / ズームアウト / 既定倍率 / 全体表示 |
| Mod+E | レンダリング設定を開閉 |
| Mod+Enter | レンダリング設定内で書き出しを開始 |
| Mod+S / Mod+O | 保存 / コンピューターから読み込み |
| `?` / Esc | ショートカット一覧を開閉 / パネルを閉じる |

現行プリセットは次のとおり。

| プリセット | FPS | 出力サイズ |
| --- | ---: | ---: |
| Preview 720p | 24 | 1280×720 |
| Final 1080p | 30 | 1920×1080 |
| Final 4K | 30 | 3840×2160 |

### 5.3 再生

- frame の時刻は `getFrameTime(n) = n / framerate`、時刻 t に表示される frame は
  `getFrameIndexAtTime(t) = floor(t × framerate + 1e-9)`。プレビュー、書き出し、シーク、現在フレームの PNG はすべてこれを使う
  （書き出し範囲の先頭 frame だけは `ceil(rangeStart × framerate − 1e-9)`）。
- `play` は現在時刻が duration 以上なら 0 秒へ戻し、音声と VM の実行を再初期化する。再生開始時（どの位置からでも）に
  `event_initialize` を起動し、それが終わるまで再生クロックとタイムライン音声を止めておく。
- プロジェクトを開いた後、プレビューが最初の frame を評価する前に `event_initialize` を 1 回起動する。シークでは起動しない。
- `pause` は再生クロックの位置の frame で止める。まだ評価していない frame なら、その frame を評価し直す。
- `stop` は 0 秒へ戻し、未完了の書き出しをキャンセルする。
- `seek` は再生状態を維持したまま、指定時刻に表示される frame の時刻へ移動し、その frame を再評価する。
- 再生中は、クロックが示す frame の時刻 `n / framerate` で `event_renderframe` を評価する。同じ frame は 1 回だけ評価し、
  処理が遅れたら frame を飛ばす。評価中の tick ではプロジェクトタイマーがその frame の時刻を返す（easing やタイマーが
  書き出しと同じ値を読む）。書き出し中の `event_renderframe` は `renderFrameIndex / framerate` を使う。
- これらは既存プロジェクトのプレビューの見え方だけを変え、書き出し結果は変えない。

### 5.4 frame 生成トランザクション

1. 書き出し開始時に既存の音声、保留中の描画、VM 実行を停止する。
2. 必要ならレンダラーを出力サイズへ変更し、`event_initialize` を開始する。
3. 初期化用スレッド、資産読み込み、保留中のビジュアル処理が終わるまで内部状態で待つ。
4. frame ごとに frame graph を開始し、決定的なタイムライン時刻を設定する。
5. 各シミュレーションをその時刻（と、前回の評価で読まれた未計算の時刻）まで計算する（§14.4）。1 tick の予算
   （プレビュー約 8 ms、書き出し約 50 ms）で終わらなければ、時刻を進めずに同じ frame を次の tick に回す。
   途中から書き出す場合も、シミュレーションは開始時刻から計算される。
6. MovieBuffer を透明な staging frame へ切り替え、既定背景を描画する。
7. `event_renderframe` を起動する。
8. frame graph、Objects 描画、ビデオ frame、テキスト、モデル、PenFX の保留処理を完了させる。
9. 評価中にシミュレーションの未計算の時刻が読まれていたら、staging frame を commit せずに破棄し、その frame の音声イベントも
   捨て、その時刻を計算してから同じ frame をやり直す。
10. 音声イベントを確定し、Movie frame を commit してから frame を保存する。
11. 次の frame index へ進む。終了時刻に達したらプレビューサイズを復元し、完了イベントを通知する。

### 5.5 キーフレーム

- キーフレームは 0〜duration にクランプし、昇順に並べる。
- `1e-9` 以下の差は同じ時刻として重複排除する。
- `objects_keyframeTime` は 1 始まりの ID を範囲内へクランプする。
- 小数 ID は隣接キーフレーム間を線形補間する。
- キーフレームがない場合の時刻は 0。
- `objects_leftKeyframeTime` は 2 つの結果の小さい方を返す。

## 6. frame graph と原子性

### 6.1 frame graph

frame graph は Scene、Draw、Group、Composite、Transform ノードで構成される。連続する scene mutation は対象と camera version が同じ場合にバッチ化する。flush は非同期で直列実行され、古い世代の描画結果は世代番号で無効化できる。

### 6.2 VM tick の契約

- 新規または変更する Movie command block は、Scratch VM に Promise を返さない。
- 非同期処理は `MovieAssetManager.runWithoutWaiting` で開始する。
- 非同期処理の完了待ちは VM のブロック待ちではなく、タイムラインの内部状態 (`pending visual render`、`blocking video render`、frame graph promise など) で管理する。
- `erase all`、render block、`stamp` の間に VM yield を入れない。
- 描画、マテリアル登録、テクスチャ設定はループ内で呼ばれても中間状態を表示しない。
- `add material` は同名既存リソースを毎回初期化せず、冪等に扱う。
- デコード済み資産キャッシュと scene/material state は分離する。再適用時にフォールバック画像を一瞬表示しない。
- frame reset は `BEFORE_EXECUTE` / `AFTER_EXECUTE` hook から直接 `pen_clear` を呼ばず、同じ render-frame transaction の中で行う。
- renderer の global `draw` 抑制でタイミング問題を隠さない。

`looks_rendervideo` の exact-frame primitive は、旧プロジェクトが直後の `stamp` で要求 frame を消費できるよう、内部で blocking video render として追跡する既存互換例外である。新規 command block の一般的な待機方式ではない。

### 6.3 Movie frame transaction

- `objects_clear`（旧`pen_clear`も互換対応）は frame graph 収集中なら clear ノードとして記録する。
- `objects_drawSprite`（旧`pen_stamp`も互換対応）は sprite ノードとして記録し、直接テクスチャ描画を行う。
- `resetDrawingForRenderFrame` は staging frame を開始し、既定背景を描画する。
- render-frame 本体と保留中の visual work が完了するまで staging frame を commit しない。
- そのため、frame の途中で透明な空画面が露出したり、`erase all` 後の空白 frame が flicker したりしない。
- 停止、シーク、エラー、世代変更時は transaction を commit せず cancel する。

## 7. 3D、モデル、ライト

### 7.1 現行ユーザー経路

- Camera カテゴリでカメラを操作する。
- Objects の `draw` で `model` 資産を選択し、位置・回転・スケール・frame を指定する。
- Objects の `scene` で複数のモデル／オブジェクトを同じ深度バッファにまとめる。
- Objects カテゴリに表示される 3 つのライトブロックで点光源・スポット光源を設定する。
- Model タブでモデルの追加、プレビュー、モーション／ポーズの選択を行う。

### 7.2 モデル資産

入力可能なモデル形式は `glb`、`pmx`、`fbx`、`obj`。OBJ の場合は対応する MTL とテクスチャを同時に扱う。PMX はモデルフォルダのテクスチャを解決する。読み込み後は内部で統一された GLB 資産として保持する。

モーション形式は `vmd` と `vpd`。

- VMD はリグ／ボーンを持つモデルに対して 30 fps で再サンプリングする。
- VPD は 1 frame のポーズとして扱う。
- モーション追加後はモデル資産の active motion と motion 一覧を更新する。
- `objects_draw` の `FRAME` はモデル animation の frame として使用する。

モデルは表示用に中心位置を正規化し、最大寸法を基準サイズへ合わせる。モデルの GPU オブジェクトは asset ID 単位でキャッシュし、削除・置換時に破棄する。

### 7.3 カメラとライトの既定

- ステージ既定サイズは 480×360。
- 既定 focal length はステージ幅を基準に計算する。
- `lights === null` は後方互換の studio light を選択する。
- ユーザーがライトを 1 つ追加すると authored light scene へ切り替わり、その後はライトを累積する。
- `looks_clearlight` は authored light scene を空にする。
- 点光源の shadow map は 256、スポット光源は 512、遠方距離は 10000 を基本とする。

## 8. メディア資産

### 8.1 対応形式

| 資産 | 拡張子 |
| --- | --- |
| コスチューム | `svg`, `png`, `bmp`, `jpg`, `jpeg`, `jfif`, `webp`, `gif`, `exr` |
| サウンド | `wav`, `mp3`, `ogg`, `oga`, `flac`, `aac`, `m4a` |
| フォント | `ttf`, `otf`, `woff`, `woff2` |
| モデル | `glb`, `pmx`, `fbx`, `obj` |
| モーション | `vmd`, `vpd` |
| ビデオ | `mp4`, `webm`, `ogv`, `mov` |

### 8.2 ビデオ

- 内部 video frame rate は 30 fps 固定。
- frame `n` の media time は `(n - 1) / 30` 秒。
- frame は動画の長さに応じてクランプし、末尾では `duration - 0.001` 秒を上限とする。
- 受け付けた frame request は順序を維持して処理する。連続 request を勝手に collapse しない。
- モード変更または対象削除時に stale request を無効化する。
- video bitmap の解像度はステージ／書き出しサイズの最大 2 倍を基本上限とする。
- オブジェクトビデオの `video` モードは Movie timeline に同期し、別の video element と音声再生を持つ。

### 8.3 テキストとフォント

- フォントは runtime font manager に登録する。
- 組み込みフォントは Sans Serif、Serif、Monospace と、Shippori Mincho（Regular / Medium / SemiBold / Bold / ExtraBold）、
  Zen Kaku Gothic New（Light / Regular / Medium / Bold / Black）。後者は太さごとに別のファミリー名
  （例: `Shippori Mincho Bold`）で `src/lib/default-fonts/` に同梱し、描画で初めて使われたときに読み込む。
- 読み込んだフォント（インポートしたもの、開いたプロジェクトに含まれていたもの）はブラウザの IndexedDB
  （`shading-font-cache`、`src/lib/font-cache.js`）に保存し、エディターの再読み込み・新規プロジェクト・
  プロジェクトを開いたときに、まだないものをフォント一覧へ追加する（プロジェクトの変更扱いにはしない）。
  フォントタブで削除すると保存からも消え、名前を変えると保存も新しい名前になる。
- テキストは 96 px の canvas に描画し、行間は約 1.2 倍、padding は 16 px。
- canvas の最大辺は 4096 px。
- テキスト canvas cache は最大 128 エントリ、または約 16M pixel を上限とする。
- 未ロードフォントはバックグラウンドでロードし、ブロック primitive はロード完了まで VM を待たせない。

## 9. レンダリングと書き出し

### 9.1 出力形式

| 形式 | 内容 |
| --- | --- |
| `mp4` | MediaRecorder による動画。対応 codec は実行環境で選択 |
| `webm` | 透明背景を保持できる WebM。対応 codec は実行環境で選択 |
| `png-sequence` | `frame-XXXX.png` の ZIP。frame error があれば `render-errors.json` も含む |
| `png-frame` | 現在時刻の 1 frame PNG |
| `audio-wav` | timeline 音声のみの WAV |

UI からの `renderAndExportTimeline` は UI 用の非同期 API であり、Scratch の command primitive の戻り値契約とは別である。レンダリング完了・キャンセル・エラーイベントを待ってからエンコードを開始する。

### 9.2 音声エンコード

- 音声は `movie-audio-mix.js` の純粋関数でサンプル単位にミックスする。MP4、WebM、WAV は同じ経路を使う。
- 音声の時刻は、書き出した最初の frame を 0 秒とする。出力範囲より前から鳴っている音は途中から始める。
- 範囲を持つ音声とビデオ音声は frame ごとに記録し、連続する断片をミックス前に 1 つの clip へ結合する。
- playback rate、offset、duration、volume、pan、pitch を反映する。
- 同時発音の合計音量が 1 を超える場合、音色とダイナミクスを変えない定数 gain で全体を縮小する。
- encoder 前の master gain は `0.8912509381337456`（-1 dBFS headroom）を基本値とする。

### 9.3 frame cache

- cache key は render cache generation、width、height、framerate、全シミュレーションのハッシュ、frame index で構成する。
- timeline 設定またはプロジェクト変更時は generation を進め、古い frame cache と音声 event cache を破棄する。
- `reuseFrames` が有効な場合、変更されていない frame と対応する音声イベントを再利用する。
- 出力範囲を指定した場合、`rangeStart` から `rangeEnd` までを含む frame を処理する。

## 10. プロジェクト形式

### 10.1 拡張子と marker

| 用途 | 拡張子／marker |
| --- | --- |
| Movie/Shading プロジェクト | `.shade`、内部 marker `mb3` |
| 互換 Movie 拡張子 | `.mb3` |
| 通常 Scratch プロジェクト | `.sb3` |
| 読み込み互換 | `.sb2`、`.sb` |

Movie 機能が検出された runtime は保存時に `.shade` を選択する。Movie feature がない通常プロジェクトは `.sb3` を選択する。

Movie プロジェクトの marker は次の形で保存する。

```json
{
  "mb3": {
    "version": 1,
    "features": ["movie-blocks", "timeline"]
  }
}
```

`features` は検出された機能をソートして保存する。候補は `movie-blocks`、`pen-fx`、`my-blocks-scene`、`3d-engine`、`graphic-effects`、`video-assets`、`costume-groups`、`model-assets`、`timeline`、`pen-fx-shaders`、`simulation`。
`simulation_` で始まる opcode があれば `simulation` と `movie-blocks` を付ける。`objects_localTime`、`objects_motionBlur`、
`objects_echo` は `movie-blocks` に含める。シミュレーションのキャッシュは保存しない。

### 10.2 保存データ

MovieAssetManager が扱う主要な project JSON key は次のとおり。

- `movieVideos`
- `movieCostumeGroups`
- `movieModels`
- `movieCamera`
- `movie3D`
- `movieTimeline`
- `penFXShaders`

プロジェクト読み込み時は marker だけに依存せず、block opcode と asset key から Movie feature を再検出できる。これにより marker がない旧ファイルも Movie プロジェクトとして扱える。

## 11. 互換性専用の非表示ブロック

この節の opcode は、現在のツールボックスに表示する機能ではない。`getInfo()`、primitive、compiler compatibility、project format の検出に残っている場合があっても、現行機能として新規利用することを前提にしない。

### 11.1 Objects の非表示ブロック

#### 旧アニメーション／カーブ系

`objects_animate`、`objects_loopValue`、`objects_pingPongValue`、`objects_wiggle`、
`objects_interpolateAngle`、`objects_interpolateVector`、`objects_numberCurve`、
`objects_colorCurve`、`objects_angleCurve`、`objects_stepCurve`、
`objects_instanceId`、`objects_instanceSeed`

特に `objects_animate` は実装上の評価関数を残しているが、現行パレットには表示しない互換性専用ブロックである。

#### 旧合成・時間制御

`objects_group`、`objects_simulation`、`objects_matte`、`objects_renderPass`、
`objects_drawPass`、`objects_clearPass`、`objects_repeat`、`objects_timeOffset`、
`objects_timeRange`、`objects_timeScale`、`objects_timeLoop`、`objects_timeFreeze`、
`objects_timeReverse`、`objects_timeRemap`

旧時間制御ブロック（`objects_timeOffset`〜`objects_timeRemap`、`objects_repeat` の時間オフセット）の時間スコープは
`legacy: true` で、Objects の時刻（描画の時間範囲、Objects のレポーター、ビデオ）にだけ効く。`operator_easing` と
PenFX の `u_time` / `u_frame` には効かない（以前と同じ）。新しい `objects_localTime` と時間サンプリングのブロックの
スコープはすべての読み手に効く（§15.1）。非表示の `objects_simulation` は名前付きの Group を作るだけの互換ブロックで、
Simulation カテゴリ（§14）とは別のものである。

### 11.2 旧 Movie Looks／Sound opcode

標準 Looks カテゴリを表示しないため、次の Movie opcode は旧プロジェクトのロード・実行用である。

- `looks_switchvideoto`、`looks_setvideoframeto`、`looks_changevideoframeby`
- `looks_settextfont`
- `looks_clearscene`、`looks_clearmaterial`、`looks_addmaterial`
- `looks_setalbedofromcolor`、`looks_setalbedofromtexture`
- `looks_setemissionfromcolor`、`looks_setemissionfromtexture`
- `looks_setdisplacementmap`、`looks_setnormalmap`、`looks_setroughmap`
- `looks_setmodelframeto`、`looks_rendermodel`、`looks_renderwall`、`looks_renderfloor`、`looks_renderbox`
- `looks_switchmodelto`
- `looks_addrenderingframe`、`looks_clearrenderingframe`、`looks_exportrenderingmp4`
- `sound_playatframe`、`sound_playattime`

`looks_clearlight`、`looks_addpointlight`、`looks_addlight` は旧 opcode を使用するが、現在は Objects カテゴリに表示するため、互換性専用一覧からは除外する。

`looks_rendervideo` は旧 exact-frame 描画のために残り、直後の stamp が正しい video frame を消費できるよう内部で blocking render として扱う。

### 11.3 My Blocks Scene

My Blocks Scene は `myBlocksScene` カテゴリとして My Blocks の直下に表示する。Scene の定義は `myblocksscene_return` の条件と RGB を、内蔵 `scene.frag` の `vec3 scene(vec3 p)` 関数へコンパイルする。条件には Scratch の全標準演算ブロックを使用でき、条件が true の点は RGB を返して塗りつぶし、false の点は `vec3(0.0)` を返して空洞にする。`p x`、`p y`、`p z` はワールド空間の `p.x`、`p.y`、`p.z` を返す。

内蔵フラグメントシェーダーのレイマーチャーは PenFX の既存 custom shader 登録・描画経路でレンダリングする。レイの原点には MovieAssetManager の Camera 位置を使い、`v_uv` から作った方向ベクトルを Scratch の座標系（+Y が上）へ変換してから Camera の回転順序で回転し、レイを生成する。Scene の GLSL は元の `scene.frag` と Three.js に合わせて -Z 前方の基底を使うため、Camera の位置と回転は Movie の +Z 前方の基底から境界で変換する。横幅のアスペクト比は実際の描画先の `u_resolution` から求めるため、フルスクリーンや書き出し時も画面幅に合う。Scene 式の未占有点は alpha 0 の透明な寄与として、Movie描画バッファへ source-over 合成するため、黒い背景を塗らない。

Scene の式は固定のワールド空間ボックスで切らない。したがって `px < -1` や `px > 1` のような条件は、x 方向に無限に続く形として評価される。通常の物体は近距離を高密度に、無限平面などは遠距離を対数間隔に探索する。空のレイを GPU 上で無限ループにしないための数値上の終端距離は設けるが、`p.x`、`p.y`、`p.z` 自体を ±1.5 などの箱へクランプするものではない。

Scene の固定ライトは持たない。`lights === null` のときは Objects の studio lighting、`looks_addpointlight`／`looks_addlight` または `looks_clearlight` 実行後は Objects と同じ authored light 配列を使い、位置、色、強度、半径、スポット角、影の強さを Scene のライティング uniform へ渡す。

## 12. 実装上のエラーと状態管理

- 非同期資産の失敗は VM を Promise 待ちにせず、MovieAssetManager の render error／diagnostics 経路へ通知する。
- 対象削除、停止、シーク、プロジェクト変更、render cache generation の更新時は、対象に紐づく古い queue と bitmap を無効化する。
- テクスチャは decode 完了後に generation と対象 state を検証し、古い request が新しい material を上書きしない。
- モデル、ビデオ、テキストの queue は対象ごとに直列化する。
- `event_renderframe` の script が保留中でも、同じ frame を再起動して時間を進めない。保留処理完了後に既存 thread を継続する。
- 書き出し中の frame エラーは `renderingFrameErrors` に frame、時刻、message を保存し、PNG sequence では `render-errors.json` として出力できる。
- PenFX の compile/render エラーは GL state を復元して後続描画を保護する。

## 13. 仕様の一次ソース

| ファイル | 仕様上の責務 |
| --- | --- |
| `src/lib/make-toolbox-xml.js` | 現行ツールボックスのカテゴリと表示ブロック |
| `scratch-vm/src/lib/object-block-definitions.js` | Objects ブロックの opcode、文言、入力、メニュー |
| `scratch-vm/src/lib/object-blocks.js` | Objects の登録、primitive、互換 opcode の実行 |
| `src/lib/object-blocks-ui.js` | Objects ブロックの ScratchBlocks 定義（入力の表示切り替え） |
| `src/lib/object-media.js` | draw ブロックの素材の一覧・保存・読み込み・削除 |
| `src/lib/object-media-picker.js` | 素材・フォント選択のドロップダウン |
| `src/lib/object-block-rows.js` | 複数行ブロックのレイアウト |
| `scratch-vm/src/lib/movie-asset-manager.js` | MovieAssetManager の状態と初期化 |
| `scratch-vm/src/lib/movie-asset-manager-state.js` | MovieAssetManager が持つ状態の一覧と初期値 |
| `scratch-vm/src/lib/movie-asset-manager-primitives.js` | Movie primitive と VM scheduling 契約 |
| `scratch-vm/src/lib/movie-asset-manager-frame-graph.js` | frame graph、camera snapshot、Movie transaction |
| `scratch-vm/src/lib/movie-asset-manager-timeline.js` | timeline state、再生、書き出し frame lifecycle |
| `scratch-vm/src/lib/movie-asset-manager-media.js` | ビデオ、フォント、コスチューム、テキスト |
| `scratch-vm/src/lib/movie-asset-manager-assets.js` | モデル、モーション、資産 cache |
| `scratch-vm/src/lib/movie-asset-manager-object.js` | Objects の描画と scene capture |
| `scratch-vm/src/lib/movie-asset-manager-render-export.js` | 書き出しの進行、frame の取り込み、音声の decode、MP4、WebM、PNG、WAV のエンコード |
| `scratch-vm/src/lib/movie-asset-manager-sound.js` | 音声ブロック、プレビューの音声再生、書き出し用の音声イベントの記録 |
| `scratch-vm/src/lib/movie-audio-mix.js` | 書き出す音声 clip の時刻合わせ、結合、ミックス |
| `scratch-vm/src/lib/project-format.js` | `.shade`、`mb3` marker、Movie feature 検出 |
| `scratch-vm/src/lib/pen-fx/core.js` | PenFX runtime と合成 transaction |
| `scratch-vm/src/lib/pen-fx/shader-package.js` | shader package 形式の検証と zip の読み込み |
| `scratch-vm/src/lib/pen-fx/custom-shaders.js` | shader package のブロックへの登録・保存（Custom Shader がメイン） |
| `src/lib/my-blocks-scene.js` | My Blocks Scene compiler、内蔵 `scene.frag` への関数合成、PenFX custom shader 実行 |
| `src/lib/my-blocks-scene-blocks.js` | My Blocks Scene の Blockly 定義、カテゴリ、procedure mutation |
| `scratch-render/src/model-runtime.js` | Three.js model、camera、light、depth rendering |
| `src/lib/tutorial/`、`src/components/shading-tutorial/` | 初回チュートリアルのページ、文言、ブロックの段階、表示 |
| `scratch-vm/src/lib/object-animation.js` | 時間スコープ、`getEvaluationTime`（§15.1）、ローカル時間のスコープ |
| `scratch-vm/src/lib/simulation-blocks.js` | Simulation カテゴリ、ステップの実行、定義の収集とハッシュ |
| `scratch-vm/src/lib/simulation/` | シミュレーションの状態、キャッシュ、補間、ハッシュ、シード付き乱数、ランタイム |
| `scratch-render/src/pen-fx/engine.js` | 時間サンプリングの蓄積バッファー（`beginAccumulation` / `accumulateLayer` / `endAccumulation`） |

関連する検証コードは `test/unit/util/tutorial-blocks.test.js`、`test/unit/util/tutorial-steps.test.js`、`test/unit/components/shading-tutorial.test.jsx`、`test/unit/util/movie-project-roundtrip.test.js`、`test/unit/util/pen-fx-custom-shaders.test.js`、`test/unit/util/object-blocks.test.js`、`test/unit/util/movie-asset-manager.test.js`、`test/unit/components/timeline.test.jsx` にある。

## 14. シミュレーション

設計の要点は [`SIMULATION.md`](SIMULATION.md) にまとめる。

### 14.1 評価モデル

- 状態を持たない値は時刻の関数 `v(t) = f(project, t)`。
- 状態を持つ値はシミュレーションに置く: `S0 = init()`、`S(k+1) = step(S(k), t0 + k·dt, dt)`。`S(t)` は step `k = floor((t − t0)/dt)`
  と `k + 1` の補間で、`t < t0` なら `S0`。dt はシミュレーションの刻みで、書き出し fps とは独立。
- frame の画像は `render(f, S, t)`、`t = N / fps`。`render frame` は S を読むだけで書かない。

### 14.2 ブロック

| opcode | 種類 | 表示（ja） |
| --- | --- | --- |
| `simulation_whenInitialized` | hat | シミュレーション [NAME] を初期化するとき 開始 (START) 秒 刻み (RATE) Hz |
| `simulation_whenStepped` | hat | シミュレーション [NAME] を 1 ステップ進めるとき |
| `simulation_setState` / `simulation_changeState` | command | 状態 [KEY] を (VALUE) にする / ずつ変える |
| `simulation_state` | reporter | 状態 [KEY] |
| `simulation_addToList` / `simulation_replaceListItem` / `simulation_clearList` | command | 状態リストの追加・置き換え・全削除 |
| `simulation_listItem` / `simulation_listLength` | reporter | 状態リストの要素・長さ |
| `simulation_time` / `simulation_stepIndex` / `simulation_dt` | reporter | シミュレーション時間 / ステップ番号 / dt |
| `simulation_seededRandom` | reporter | シード (SEED) の乱数 (FROM) から (TO) |
| `simulation_stateAt` / `simulation_listItemAt` | reporter | シミュレーション [NAME] の [KEY]（リストは INDEX 番目）時刻 (TIME)。TIME が空なら評価時刻 |

- hat は EVENT 型（edge activated ではない）で、緑の旗、`event_renderframe`、ブロードキャストでは起動しない。
  RATE は 1〜1000 Hz にクランプする（既定 120）。
- 状態は数値・文字列・真偽値とそのリスト。キーの順序は挿入順で固定。
- 書き込みブロックはシミュレーションの外では何もせず、警告を 1 回出す。command primitive はすべて `undefined` を返す。

### 14.3 ステップの実行

- ステップは warp のスレッドで同期実行し、yield したら中止して診断エラー（`simulationError`）を出す。
- 待つ・描画・PenFX・スプライト・カメラ・音・ブロードキャスト・時間ブロックなどを含むシミュレーションは計算しない
  （許可するのは operator / control（待つ・クローン・停止を除く）/ data / procedures / argument / simulation と
  マウス・キー・タイマーのレポーター）。
- ステップ内の通常変数は `initialize` 完了時点の値のコピー。タイマー・マウス・キーは固定値、`pick random` はシード付き。
- 時刻を読むブロックはシミュレーション時間を返す。

### 14.4 キャッシュ、やり直し、再計算

- ライブ状態、0.5 秒ごとのチェックポイント、直近 2 秒の全ステップ、ライブ状態から離れて計算したステップを、
  合計 256 MB まで保持する（S0 は常に保持）。
- 未計算の時刻の読み取りは近い計算済みの値を返して時刻を記録し、frame をやり直させる（§5.4）。
- 定義のハッシュ（ブロック木の opcode・入力・フィールド、呼ぶカスタムブロック、hat の入力、参照する変数の初期化時の値）が
  変わったシミュレーションだけ計算し直す。`render frame` だけの編集では計算し直さない。
- タイムライン UI は計算済み範囲のバーを表示する（`simulationCacheChanged`）。
- プラグインはソルバーを `shading.simulation.registerSolver` で登録する（[PLUGINS.md](PLUGINS.md)）。

## 15. 時間コンテキストと時間軸エフェクト

### 15.1 時間コンテキスト

時刻は評価中のスレッドが持つ時間スコープとして渡し、すべて `getEvaluationTime(runtime, util, {reader})` で読む。

| reader | 基準 | スコープ | 使うもの |
| --- | --- | --- | --- |
| `objects` | タイムライン時刻（描画は evaluationTime） | すべて | Objects のレポーター、描画の時間範囲、ビデオ、シミュレーションの読み取り、剛体の姿勢 |
| `timer` | プロジェクトタイマー | legacy 以外 | `operator_easing`、`sensing_timer`（`タイマー` ブロック。インタプリタ・コンパイラとも。シミュレーションのステップの中では固定の 0 のまま） |
| `timeline` | タイムライン時刻 | legacy 以外 | PenFX の `u_time` / `u_frame` |

スコープの外と legacy スコープだけの中では、easing と PenFX の値は以前と同じ。シミュレーションのステップの中では
どの reader もシミュレーション時間を返す。

### 15.2 ローカル時間

`objects_localTime` の `t′` は [`SIMULATION.md`](SIMULATION.md) の表のとおり（offset、speed、posterize、freeze、loop、reverse、remap）。
posterize は `objects_posterizeTime` と同じ式 `floor(t × fps + 1e-9) / fps`（fps ≤ 0 なら無変換）。入れ子は外側から適用する。

### 15.3 時間サンプリング

- `objects_motionBlur`: サンプル時刻 `t + (phase + angle·(i + 0.5)/K) / 360 / fps`、重み `1/K`、K は 1〜64。
- `objects_echo`: i 番目（0 が今）は `t + i·間隔`、不透明度 `減衰^i`、合成は後ろ・前・加算・最大。
- サンプルごとに独立レイヤーへ描き、蓄積バッファー（WebGL2 で `EXT_color_buffer_float` があれば RGBA16F、無ければ RGBA8）
  に premultiplied のまま重み付きで足し、1 枚として合成する。1 サンプルなら C ブロックが無い場合と同じ画像になる。
- ブラーがかかるのは C ブロックの中で時刻を読んだ値だけ。外で計算した値は全サンプルで同じ。
- 基準サンプル（シャッター中心に最も近いもの、エコーは i = 0）を最後に評価し、音とビデオ音声は基準サンプルだけが鳴らす。
- 非同期の描画は既存の保留処理で全サンプルがそろうまで commit しない。
- プラグインは `shading.objects.runTimeSampling` で同じ経路を使える（[`PLUGINS.md`](PLUGINS.md)）。`TimeSample` ノードは
  `composer: {key: '<プラグイン id>/<名前>', params}` と `opacity` を持てる（関数は持たない。合成器は `runtime.timeComposers` からキーで引く）。
- 合成器付きノードの実行順: `beginAccumulation` → `begin(ctx)` → サンプルごと（`order` 順）に `beginLayer` → 描画 → `endLayer` →
  `layer(ctx)` → `releaseLayer` → 最後に `end(ctx)` → `markAccumulationDrawn` → `endAccumulation({opacity})`。
  このとき `accumulateLayer` は呼ばない。各フックの後で GL の状態を戻す。
- 合成器が未登録・無効化済み、またはエンジンに蓄積先が無いときは、各サンプルの `operation` と `weight` で合成する（既定の合成）。
  フックが例外を投げたらエラーを 1 回出し、そのサンプル以降を既定の合成で続ける（`end` は呼ばない）。
- 合成器は決定論的であること: 結果はサンプルのレイヤー・`params`・`sample` だけで決まり、`ctx.state` はノード 1 回の実行限り。
  フレームを何度・どの順で描いても同じ絵になる。

