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
