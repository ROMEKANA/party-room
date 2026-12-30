# ゲーム追加雛形

## 構成

| 作成・更新する場所 | 内容 |
| --- | --- |
| `web/games.js` | 固定ID、正式名、対応人数、必要なカタログ情報。 |
| `shared/games/<id>/settings.js` | 標準設定の `key`、`label`、`type`、`default`、`choices` または範囲、`group`。単位や無制限の表示を必要に応じて宣言。 |
| `server/games/<id>/index.js` | `id`、`meta`、`start`、`isFinished`、`project`、`history`。必要に応じて設定、操作、進行と名簿変更のフック。 |
| `web/games/<id>/index.js` | `id`、`create`、`screen`、`history`。必要に応じて設定、ルール、盤面、効果音、専用スタイル。 |
| `server/entry.js` と `web/core/game-registration.js` | 各登録を追加。 |

設定は `restoreDeclaredSettings(fields,stored)` で復元し、`checkSettingsPatch(fields,current,patch)` で検証する。画面は登録から `fields` と `read` を返し、標準の設定UIにつなぐ。メタデータ・設定・サーバー・画面を備える最小の実装例は [ナンバークラッシュの登録](../server/games/number-clash/index.js) と [クライアント登録](../web/games/number-clash/index.js)。小規模な模擬ゲームの作業用雛形は [登録の契約テスト](../test/contracts/registered-game.test.js) にある。

## 設定の宣言と初期化

標準設定は `shared/core/setting-presets.js` のファクトリーを第一候補とする。いずれも `(key,label,options = {})` で、永続キーと表示名はゲーム側で指定する。従来のオブジェクト宣言も使える。

| 関数 | 省略時の選択肢と既定値 |
| --- | --- |
| `timeLimit` | 共通の秒数と「なし」、10秒 |
| `displayTime` | 共通の描画時間、1000ms、詳細 |
| `toggle` | ON、OFFの順、OFF |
| `integerRange` | 1〜10を1刻み、1 |
| `enumChoice` | `choices` を指定し、最初の有効な選択肢を既定値にできる |
| `playerChoice` | `[null,...ids]`、`null` は「ランダム」 |
| `lives` | 1〜30を1刻み、3 |
| `percentage` | 0〜100%を10刻み、70% |
| `cardCount` | 1〜10枚を1刻み、3枚 |

```js
import {enumChoice,playerChoice,timeLimit,toggle} from '../../core/setting-presets.js';

export const FIELDS = [
  timeLimit('seconds','回答制限時間'),
  timeLimit('revealSeconds','公開制限時間',{default:60,choices:[15,30,60,90,120,null]}),
  enumChoice('mode','モード',{choices:['match','distinct'],labels:{match:'全員一致',distinct:'バラバラ'}}),
  playerChoice('setter','お題決定者',{nullLabel:'自動'}),
  toggle('showAuthors','記入者を表示',{default:true,group:'detail'}),
];
```

`options` で既定値、選択肢、範囲、単位、グループ、表示・編集条件、検証、`format`・`nullLabel` を指定できる。明示した `choices` が範囲より優先される。動的な選択肢では `default` を選択可能な値にし、設定の読み込み・検証・描画に `ids` など必要な文脈を渡す。選択肢を絞る場合もその文脈で既定値が有効であること。ゲーム固有の特殊設定は既存のカスタムUIで扱う。

初期化は設定登録の `read(state)` を、`state[storageKey]` に保存値がない状態で呼ぶ。登録の `read` は名簿・版・配役なども踏まえた正規の既定値を返す。別の永続設定項目に補助データを保存する場合は、`settings.onReset(state)` でそのゲームの設定だけを初期化する。既存の `onSettingsChanged` は初期化後も呼ばれる。履歴、累計、対戦スナップショットなどは設定と分けて保存する。変更可能な設定がない固定ルールのゲームでは、初期化操作による値の変更はない。

## テキスト入力

[共通テキスト入力支援](ARCHITECTURE.md#共通のテキスト入力支援) の属性を使う。お題や回答対象を含む領域は、編集中もスクロールで閲覧できる構造にする。同じ受付中の同期では、入力値、フォーム、フォーカスおよびIMEを保持する。

## お題選択

用意されたお題からのランダム抽選と任意のお題入力を提供するゲームは、[共通のお題選択コンポーネント](ARCHITECTURE.md#共通のお題選択ui)を使う。入力項目や特殊な候補表示はゲーム側から宣言・登録し、共通側に個別ゲーム依存の分岐を追加しない。既存ゲームに組み込む場合は、文字数の数え方、入力値の整形、既存の操作名と権限を確認する。

## 共通プレイヤー列の役割

進行中の役割や行動マークは `player(entry,state)`、結果に残す公開済みの役割は `playerOnResult(entry,state)` に登録する。結果で役割を表示するゲームはサーバー登録に `resultParticipants:true` を指定する。役割は公開済みの `state.round` から読み取り、手番・次回の指名・秘密情報は含めない。ラウンドのない設定画面や結果のラウンド未参加者にも出す累計点は `playerOutsideRound(entry,state)` を使う。役割や参加者データが欠けているときは表示を省略する。

## ゲームの表示順

ロビーのゲーム切り替え、ゲーム一覧、ゲームルール一覧は、初回追加が古い順に並ぶ共通の `GAME_IDS` を使用する。

- 新規ゲームは必ず `web/games.js` の `GAMES` の末尾に登録し、ゲーム一覧の最後に追加する。
- 既存ゲームの改修・名称変更・リファクタリングでは登録順を変更しない。
- 明示的な指示がない限り、ゲームの並べ替えを行わない。

## 登録と試験の順番

1. 固定IDと対応人数を登録する。対戦の状態、操作の権限、競合時に照合するキー、参加者・観戦者別の公開項目を決める。
2. 開始と操作をサーバーで実装する。終了判定と履歴の保存・読取を登録する。公開状態は返してよい項目から組み立てる。
3. 画面側に設定、盤面、結果、履歴を登録する。既存の同期、選択操作、タイマー、テキスト入力を利用する。
4. 権限、秘匿、同時操作、期限、切断・復帰、結果からの再戦とロビー復帰、履歴の保存・読取を追加試験する。
5. `npm test` と [テスト方針](TEST_POLICY.md) の対象ケースを実行し、縦画面で盤面と操作欄、設定、入力を確認する。
