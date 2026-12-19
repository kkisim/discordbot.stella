# Stella — Discord 配信通知 Bot

[한국어](README.ko.md)

![Stella](assets/banner.png)

韓国の配信グループ Stellive の公開配信情報を Discord に通知する非公式ファン Bot です。

## 使用技術
Node.js 22 / JavaScript / Discord API / JSON / Docker Compose

## 主な機能
- 配信開始通知、配信一覧、終了時の通知メッセージ更新
- サーバー別の通知チャンネル設定、ユーザー別のお気に入り・DM 通知
- 公開ニュースや YouTube フィードの通知
- 配信履歴・統計、通知の停止時間帯、個人設定の削除

## 設計上の工夫
| 課題 | 対応 |
| --- | --- |
| 同一配信の重複通知 | 最後に通知した配信開始時刻を保存 |
| 一時的な取得失敗 | 取得エラーを配信終了と区別 |
| 複数サーバーへの対応 | サーバー別設定とユーザー別設定を分離 |
| 再起動後の設定保持 | JSON と Docker ボリューム |
| 異常終了 | 再起動待機時間の調整と同一ホスト内の重複起動防止 |

## ソース構成
- `src/live.js`：配信情報
- `src/storage.js`：状態保存
- `src/personal.js`：個人設定
- `src/news.js`：ニュース取得
- `src/supervise.js`：プロセス監視

## 実行・テスト
Node.js 22 で `npm ci` を実行し、`.env.example` から `.env` を作成してトークンを設定します。`npm run check` で接続確認、`npm test` で模擬テスト、`npm start` で起動します。Docker Compose による実行にも対応しています。

詳細な設定・コマンド・制約は [韓国語マニュアル](README.ko.md) を参照してください。本 Bot は公式サービスではありません。公開情報の取得には外部サービスの仕様変更や通知漏れの可能性があります。[プライバシー案内](PRIVACY.md)
