# Moonlight Trainer v0.7.1

「月光」第3楽章、バッハの前奏曲、オリジナル練習曲を、実物のピアノの前で落下ノートを見ながら練習できます。[GitHub Pages で開く](https://keni0506-afk.github.io/moonlight-trainer/)

## 実物のピアノで使う

1. iPhoneを横向きにして、ピアノの譜面台など見やすい場所に置きます。画面の鍵盤はA0〜C8の88鍵に固定し、Cにオクターブを表示します。
2. 上部の曲メニューで曲を選びます。「全曲」を押すと両手で第1小節から終止まで再生します。「月光」は全201小節で、譜面の反復も含めて♩=168で約6分17秒です。バッハは全35小節で、♩=84で約1分40秒です。「星明かりの小径」は全8小節で、♩=90で約21秒です。いずれもアプリの再生速度の目安です。
3. 練習するときは開始・終了小節、速度、右手・左手・両手を選び、「区間再生」を押します。短い区間を繰り返すには「区間リピート」を入れます。「月光」で全曲を選んだときは譜面上の反復が入り、部分区間では選んだ開始・終了位置を使います。
4. 自分のピアノの音だけで練習するには「ガイドのみ」を入れます。ピンクは右手、水色は左手の目安です。ノートの先端が発光ラインに届くタイミングで、実物の対応する鍵盤を弾きます。ピアノの音を聞き取って正誤判定する機能はありません。
5. 「一時停止」で表示位置を保持し、「再開」で続きから進みます。「停止」で再生を終了します。対応環境では、再生中に画面の自動消灯を抑えます。画面の切り替えや音声の中断があった場合も「再開」で続きから進めます。

「画面練習」を押すと、冒頭の4・8・15音練習の操作欄も表示できます。黄色い鍵盤を押すと正誤を表示します。速度は16分音符あたり1,100・750・430 msと、♩=60・96・120と曲ごとのプリセット（「月光」は♩=168、バッハは♩=84、「星明かりの小径」は♩=90）から選べます。バッハは第1〜4小節、「星明かりの小径」は第1〜2小節が初期区間です。練習速度は♩=60から始まります。

## 譜面・音源と利用条件

第3楽章 *Presto agitato* 全曲は、Chris Sawer と Stewart Holmes による Mutopia Project の譜刻（Berners 1908、A. Winterberger 校訂、資料ID Mutopia-2007/02/11-276）から変換しました。第1〜8小節のアプリ用データはWiener版でも照合済みです。[Mutopia掲載譜・LilyPondソース](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=276)・[Wiener版（IMSLP）](https://s9.imslp.org/files/imglnks/usimg/8/82/IMSLP508466-PMLP1458-Beethoven.op27no2.sonata.no14.moonlight.wiener.pdf)

`score-full.js` の改変データは **CC BY-SA 2.5** です。左右を演奏する声部で分け、譜面上の音価と発音時間を変換し、カデンツァ後の左右の時刻を小節線に合わせました。カデンツァの装飾音の間隔は練習用の近似です。フェルマータ、Adagioのテンポ変化やペダルは自動で再現しません。[CC BY-SA 2.5](https://creativecommons.org/licenses/by-sa/2.5/)

バッハのプレリュード ハ長調 BWV 846（平均律クラヴィーア曲集 第1巻）の全35小節は、Mutopia-2011/09/12-5の公開MIDIから左右別に取り込みました。最終小節の和音はMIDIに従い、同時に鳴らします。[バッハの譜面・MIDI（パブリックドメイン）](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=5)

「星明かりの小径」は、このアプリ用に作曲したニ短調の8小節です。右手で分散和音を弾き、左手で長めの低音を支えます。

## ピアノ音

Alexander Holm による Salamander Grand Piano のヤマハC5録音を使用します。Tone.js が配布する MP3 から16音を同梱し、近い音の再生速度を調整して88鍵を鳴らします。初回の音付き再生時に読み込みます。「ガイドのみ」では読み込みません。録音を読み込めない場合は合成音で再生します。[録音の作者・利用条件（CC BY 3.0）](https://github.com/Tonejs/audio/blob/master/salamander/README)・[MP3配布元](https://github.com/Tonejs/audio/tree/master/salamander)

## 構成とテスト

- `index.html` と `trainer.css` が操作画面と固定鍵盤、`trainer.js` が練習判定・再生・落下表示、`piano-sound.js` が録音音源の読み込みを担当します。
- `score.js` は既存の練習用8小節と、`score-full.js` の月光全曲データ、および `score-bach.js` をアプリの小節形式にまとめます。
- `scripts/import-score.cjs` は Mutopia の `moonlight3-a4.ly` と LilyPond 2.24.4 から全曲データを再生成します。使い方は `node scripts/import-score.cjs <moonlight3-a4.ly> <lilypond実行ファイル>` です。バッハのデータは `node scripts/import-bach.cjs <wtk1-prelude1.mid>` で再生成できます。

`index.html` はビルドなしで開けます。ローカルでピアノ録音を試すには、静的HTTPサーバーで開いてください。Node.js 22 のテストは次の手順で実行します。

```sh
npm ci
npx playwright install chromium webkit
npm test
```

GitHub Pagesは `main` のルートを公開します。push後に Actions の **pages build and deployment** の成功と、公開ページ右上のバージョン番号を確認します。

## 更新履歴

| バージョン | 変更 |
| --- | --- |
| v0.7.1 | 分散和音のオリジナル練習曲「星明かりの小径」を追加。 |
| v0.7.0 | 曲切替とバッハのプレリュード ハ長調 BWV 846を追加。 |
| v0.6.2 | お手本と鍵盤の音をグランドピアノ録音に変更。 |
| v0.6.1 | 一部ブラウザーで落下ノートが止まる問題を修正。音声中断時に再生位置を保持。 |
| v0.6.0 | 第3楽章全曲、譜面上の反復、無音のピアノ練習ガイド、固定88鍵。 |
| v0.5.1 | 黒背景、ネオンの落下ノート、音名、鍵盤上の発光ライン。 |
| v0.5.0 | 第1〜8小節、左右別の落下ノート、区間指定・リピート、一時停止・再開、速度追加、バージョン表示。 |

リリース時は `index.html` のバージョン表示と、このREADMEの見出し・更新履歴を同時に更新します。
