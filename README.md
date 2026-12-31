# サブスク管理

iPhone の Safari からホーム画面に追加して使う、個人用のサブスク管理 PWA です。契約データは利用中のブラウザ内に保存します。

## 開発

Node.js 24 と依存パッケージを用意してから実行します。

```sh
npm test
npm run build
npm run dev
```

アイコンを作り直す場合は `npm run make-icons` を実行します。使い方は [docs/usage.md](docs/usage.md)、仕様は [docs/spec/requirements.md](docs/spec/requirements.md) を参照してください。
