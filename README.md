# サブスク管理

iPhone の Safari からホーム画面に追加して使う、個人用のサブスク管理 PWA です。契約データは利用中のブラウザ内に保存します。

## 開発

Node.js 24 と依存パッケージを用意してから実行します。

```sh
npm test
npm run build
npm run dev
```

為替レートは既定で1日1回自動取得し、設定から手入力にも切り替えられます。外部通信は為替レート取得だけです。取得先は `https://api.frankfurter.dev/v1/latest?base=USD&symbols=JPY` で、契約データや端末情報は送りません。詳細は [使い方](docs/usage.md) と [仕様](docs/spec/design.md) を参照してください。

アイコンを作り直す場合は `npm run make-icons` を実行します。使い方は [docs/usage.md](docs/usage.md)、仕様は [docs/spec/requirements.md](docs/spec/requirements.md) を参照してください。
