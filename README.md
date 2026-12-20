# 觀看的坐標：攝影論述譜系推薦 Agent

Seeing Coordinates: a source-traced recommender for the genealogy of photography discourse

(正式名稱 2026-11-09 定案;公開 repo 名 `seeing-coordinates` 不變。「譜系」指圖裡的影響、討論、延伸、對照、師承與流派關係,「推薦」指沿這些關係走知識前緣給出下一步,每一步都附出處。)

把攝影理論與攝影史裡「誰影響誰、哪本書談哪個概念、哪個流派有哪些成員」
這類關係,建成一張**每條連結都附出處與可信度**的知識圖譜,
並以此做個人化的閱讀推薦。

核心原則:**程式能做的用程式,只有判斷才交給 LLM**。
關係不是請模型「生成」出來的,而是經過結構化抽取 → 權威加權評分 →
(低信心的)人工/上網查證三道關卡,confidence 低於門檻就進佇列,不會被當成定論。

---

## 目前狀態(可重現)

從專案根目錄執行 `python graph_build.py`,會重跑出下列數字:

| 指標 | 數 | 說明 |
|---|---|---|
| 節點 | 2048 | 人物 857 · 著作 759 · 館所 152 · 創作團體 24 · 事件 165 · 概念 91 |
| 關係(全) | 4088 | 每條皆附 claim / evidence / source / confidence |
| **正式入圖** | **3781** | 自動通過 15 + 上網查證確認 3766(第 13–15 輪逐頁回查與換源後:除 9 條原典自證外皆附可讀的機構、評論或原文網址,不再有只靠聚合站名單或 wiki 頁的關係;第 21 輪起 `source_ref` 一律指向 evidence 最新查證頁) |
| 待查證 | 276 | 隔離在佇列、不進正式圖:160 條是第 21–26 輪研究者只找到摘要式引句的新關係(多為新聞稿「提及」作品、沒有展品清單,第 22 輪已二查過 63 條、只救回 7 條);13 條是第 26 輪審核或盲測否決(頁面未標示作者、引句截斷、引句談的概念與節點不同);51 條待回原典補頁碼或找到頁面後才採用(其中 40 條已上網查兩次未果);36 條是本專案的詮釋層(找不到外部來源作此連結,依使用者決定保留於此);11 條是把 Monoskop wiki 頁、個人網站、書商列表與拍賣行文案剔出查證來源後查無替代頁的降級 |
| 已剔除 | 31 | 查證不成立或關係類型不成立(如 1977 Pictures 展未含辛蒂·雪曼;Krauss 1977 的〈Notes on the Index〉不可能修正 1980 的《明室》;Steichen 買下少年 Shore 的照片不等於影響) |

2026-12-03 重查 592 條引句後,5 條由正式入圖改回待查證,所以正式入圖由 3786 變為 3781、待查證由 271 變為 276;上表兩列括號內的細目寫於 11 月,尚未逐項改寫。

276 條待查證的明細(依影響力排序,每條註明仍待查證的原因)見 `docs/原典查核清單.md`(xlsx 版附書名、待補頁碼欄、決定欄,由 `tools/make_checklist.py` 產生,不納版控)。
查證來源網址見 `docs/verification-sources.md`。
涵蓋範圍:第 1–7 輪建立西方攝影史與理論的主幹(發明史、分離派到新地誌、後現代理論、主要獎項、選集與 MoMA/Tate 主題展);第 8 輪起轉向東亞:日本(木村伊兵衛賞、土門拳賞、写真新世紀、MoMA 1974《New Japanese Photography》、Provoke 巡迴展)、臺灣(《臺灣攝影家》系列叢書 35 冊、國家攝影文化中心與國美館四個展覽)、中國(《Between Past and Future》、三影堂)與韓國(《Chaotic Harmony》)的首批 hub;第 9 輪回頭補西方「葉節點」:108 位只靠一條收錄/得獎邊掛在圖上的人物,各以其機構頁補上代表作與師承/流派;第 10 輪續補其餘 198 人(西方人物葉節點 299→22);第 11 輪回到東方做縱深:日本 VIVO 與「10人之眼」、Camera Mainichi/山岸章二、Provoke 同人的攝影集、WORKSHOP 寫真學校,臺灣 V-10 視覺藝術群、《人間》雜誌與報導攝影、三劍客與中國攝影學會,中國四月影會與《新攝影》,韓國林應植的生活主義寫實與新線會、具本昌與裴炳雨;第 12 輪不擴充,改做資料流程稽核:新增 `tools/audit_data.py`,122 條無網址或人工給分的關係逐條回查機構頁,只靠維基或聚合站的關係改引機構頁,查不到的降為待查證;第 13 輪把 2,395 條已附網址的核可關係逐頁重讀一遍,頁面沒寫或只支持較窄說法的 111 條降為待查證,155 條把 claim 收窄到頁面原文;第 14 輪把讀不到或偏弱(課程頁、學生彙編、個人網站)的 16 個頁面換成原文、圖書館書目或機構頁,並找到 Campany〈Safety in Numbness〉原文,把 16 條重新掛回;第 15 輪把 48 條只靠聚合站名單的關係(土門拳賞得主、越戰攝影師、《Chaotic Harmony》)逐屆、逐人改引機構頁;第 16 輪依影響力排序處理全部 375 條待查證:248 條找到頁面核可(其中 27 條更正關係類型),23 條剔除,104 條仍待查證並註明原因(查無、純屬詮釋、審核否決、與既有關係重複);第 17 輪盲測第 14–15 輪的 138 條核可、二查其餘 70 條待查證,並把 4 個孤立節點接進圖;第 18–19 輪新增 `role` 與 `year` 欄位,把「屬於」拆成七種意思;第 20 輪替 70 條只靠書的正式關係補上頁面;第 21 輪再擴充 93 個節點、355 條關係,重點是智識關係(影響、討論、延伸、對照)、只有作者邊的作品的展出紀錄,以及非洲、南亞、東南亞、中東、東歐與拉美的首批節點,同時把 Monoskop(wiki)、個人網站與書商列表剔出查證來源,並讓每條關係的 `source_ref` 指向 evidence 裡最新的查證頁;第 22 輪再擴充 130 個節點、314 條關係(港韓中台日人物、沒有智識邊的人物、只有作者邊的作品、非洲南亞東南亞中東東歐拉美第二批、邊數少的概念節點),把 udn 部落格、PZI wiki、拍賣行圖錄換成大學書目資料庫、出版社與藝術家基金會頁,稽核加上弱主機警告;第 23 輪再補 14 個節點、97 條關係,重點是概念節點的提出者與討論文本(靈光、技術影像、裝置、沉思的影像、知面、體制批判、再攝影、Szarkowski 的詞)、Robert Adams 與 Fried 等批評者論及的對象、以及 20 件作品的展出與得獎紀錄,並把拍賣行文案換成美術館頁。第 24–26 輪在外部評估收集期間回到東亞理論層:第 24 輪補日本新興寫真、私寫真、郭力昕的批判與顧錚的論述(34 個節點、69 條關係),第 25 輪用程式從報導者與 artscape 的頁面找出同時提到兩個節點的原文句(20 條),第 26 輪分派 10 位研究者並行查臺灣的評論與運動、日本戰前、戰後與 1980 年後、中國 1900–1976 與 1976 年後、韓國、香港與東南亞、經典譯本,新增 131 個節點、327 條關係(241 條核可),東亞節點由 439 增為 561(22.9%→27.4%)、東亞概念由 7 增為 15(前衛寫真、コンポラ寫真、心象攝影、鄉土文化運動、沙龍攝影、美術攝影、攝影武器論、社會主義現實主義)。

---

## 線上版本與更新方式(2026-12-20)

| 版本 | 網址 | 說明 |
|---|---|---|
| GitHub Pages | https://laiting-mona.github.io/seeing-coordinates/ | 靜態網站,在瀏覽器內作答,不記錄使用紀錄 |
| Cloudflare | https://seeing-coordinates.tingin0615.workers.dev | 同一份網站加上使用紀錄(訪客同意後才記錄)、`/api/answer` 與 `/api/health` |

更新方式:

- GitHub Pages:改動推上 `main` 後,`.github/workflows/publish-site.yml` 會重新建置並發布到 `gh-pages` 分支,幾分鐘後生效,不需要手動操作
- Cloudflare:在 `api/` 執行 `npm run deploy:site`(先重建網站再部署)。需要先 `npm install`、`npx wrangler login`,並把含資料庫 id 的設定存成 `api/wrangler.local.toml`(不納版控)
- 圖譜資料有變動時,D1 的資料副本要另外重新匯出與匯入,步驟見 `docs/deploy-cloudflare.md`

## 2026-12 的改版

- 引句重查:首次檢查找不到或只部分相符的 592 條,453 條在原頁面找到逐字引句、134 條的存檔頁面讀不到、5 條確認不成立並改回待查證(`data/evidence_checks.jsonl`)
- 盲測與校準:第 8 輪盲測抽 150 條,可讀到頁面的 120 條全數成立;可信度改為同一證據狀態的關係在盲測中成立比例的單尾 95% Wilson 下限(`calibration.py`、`docs/calibration.md`)
- 問句解析:改為以別名表與規則解析(錯字、同音字、部分名稱、中英夾雜);調校用的 1,000 題節點命中由 77% 升至 96%,規則凍結後才寫的 180 題一致率由 55% 升至 88%,其中中英夾雜為 67%
- 來源監測:`.github/workflows/source-monitor.yml` 每月執行並以 pull request 提出差異報告(需在 repo 設定允許 Actions 開 pull request)
- 查核成本:`tools/cost_report.py` 產生 `docs/cost-per-relation.md`
- 網站:移除處理過程方塊等說明文字;回答開頭顯示預先撰寫的簡介(`data/node_intros.jsonl`,162 則,由 AI 起草、未逐句查證,頁面上標示「AI 簡介」),回答時仍不呼叫語言模型;側欄可收合,首頁改為置中的提問框

---

## 查證方法怎麼演進(這是方法上的貢獻,比數字大更值得講)

圖從第 1 輪的 298 個節點長到 2048 個,但真正改變的是「什麼算證據」。每一輪的規則都是被前一輪的錯誤逼出來的:

| 輪次 | 發現的問題 | 定下的規則 | 效果 |
|---|---|---|---|
| 1–7 | 依原典與公式自動入圖,confidence ≥ 0.70 即 `auto` | 關係必附 claim、evidence、source、confidence | 建立西方主幹,但 283 條待查證無人回查 |
| 9–12 | 只靠維基、百度百科、聚合站名單的關係撐不住 | 維基與聚合站不算查證來源;新增 `tools/audit_data.py`,硬性錯誤須為 0 | 122 條逐條改引機構頁或降級 |
| 13 | 頁面「沒寫那麼多」:claim 比原文寬 | 2395 條已附網址的關係逐頁重讀;claim 收窄到頁面原文 | 111 條降級、155 條收窄 |
| 14–15 | 課程頁、學生彙編、個人網站、得主名單是弱來源 | 換成原文、圖書館書目或機構頁;名單逐屆逐人查 | 64 條換源 |
| 16–17 | 待查證積壓到 375 條;核可的關係沒被獨立檢查過 | 依影響力排序逐條處理;第一次**盲測**:另一個只看網址與引句、不知研究者判斷的檢查者抽樣重讀 | 第 16 輪 45 條中 2 條不支持(4%);第 17 輪 138 條中 4 條(3%) |
| 18–20 | 「屬於」一詞混了七種意思;只靠書的關係沒有頁面 | 新增 `role`(七種)與 `year` 欄位;70 條補頁面 | 稽核可比對 role 與節點類型 |
| 21 | Monoskop 是 wiki;個人網站與書商列表不是機構頁;`source_ref` 指向舊頁而 evidence 已換新頁 | 三類來源剔除;`source_ref` 一律對齊 evidence 最新查證頁;摘要式引句一律待查證 | 盲測 50 條,1 條不支持(2%) |
| 22 | 部落格、PZI wiki、拍賣行文案仍在正式關係裡;機構頁照抄維基 | 530 個主機普查;稽核加弱主機警告;循環佐證不算 | 盲測 64 條,0 條不支持 |
| 23 | 概念節點只有名字沒有提出者;頁面用語與概念名不同 | 概念必須接上提出者或討論文本;頁面不用該詞就不連該概念 | 盲測 30 條,0 條不支持 |
| 24–26 | 研究者抄引句時會改標點(句號、括號、全半形冒號)、把兩句接成一句,甚至寫出頁面上沒有的句子;頁面掛名不等於該段文字的作者 | 新增來源監測:在使用者電腦上實際抓頁,逐句比對引句是否在頁面文字中;PDF 另行抽字或改用讀頁工具確認;比對不到就不進正式圖;作者關係須頁面標示作者 | 第 26 輪 287 個引句先由程式比對,比對不到的(PDF 字型無法抽字、檔案過大、網站拒絕自動請求)再用讀頁工具逐句確認;修正 8 句,1 句不在頁面上而剔除;盲測 50 條,48 條支持、1 條部分支持、1 條不支持(2%) |

七次盲測合計 377 條抽樣,不支持率從 3–5% 降到 0–2%。現在每條正式關係都能回答三個問題:**哪一頁寫的、原文哪一句、是哪一級的來源**;回答不了的 271 條就留在待查證,不進圖。

這套規則同時解釋了 271 條待查證為什麼不是錯誤:160 條是新聞稿或摘要只「提及」作品、沒有展品清單或原文句;13 條是審核或盲測否決;51 條要回原典補頁碼;36 條是本專案自己的詮釋(找不到外部來源作此連結,保留但標明);11 條是弱來源剔除後查無替代頁。

---

## 接下來(2026-11 起)

第 24–26 輪在外部評估收集期間補完東亞理論層後,結案前做三件事:(1) 以 `data/eval_questions.csv` 的 1000 題跑 Agent(400 題主評估、600 題同內容換寫法的穩健性檢驗),記錄問句、回答、出處與失敗(設計見 `docs/eval-design.md`);(2) 3–5 位使用者的小樣本評估;(3) 乾淨環境的可重現性驗證(`docs/reproducibility.md`)。

---

## 目錄結構

```
.
├── schema.py          資料結構:Entity / Relation(每條關係強制附出處)、方向慣例
├── data_io.py         共用載入器 + 顯示名稱規則(display_label / short_label)
├── authority.py       權威加權評分:confidence = f(來源層級, 佐證數, 直接程度)
├── graph_build.py     建圖、算中心性 → build/graph.json  ★主入口
├── build_viewer.py    graph.json → 單頁互動圖 build/viewer.html
├── recommend.py       個人化推薦(走知識前緣,非熱門)
├── query.py           自然語言問句 → 圖查詢(Python 參考實作;線上服務改用 api/ 的 TypeScript 版,兩者以 1000 題逐字比對)
├── agent.py           Agent v1(可直接 demo)
├── metrics.py         重複率/涵蓋率(函式庫,供 agent.py 呼叫,無獨立入口)
├── extract.py         抽取管線(訂閱制、不亂猜)
├── captures.py        原始擷取紀錄
├── review_queue.py    把 status=review 的關係輸出成待審清單
├── test_core.py       最小回歸測試(純 assert,37 項;會重建 build/graph.json)
├── test_monitor.py    來源監測的回歸測試(28 項;以本機 HTTP 伺服器模擬頁面,不需網路)
│
├── api/               查詢層 TypeScript 版與 Cloudflare Worker(見下方「查詢 API」與 docs/deploy-cloudflare.md)
│   ├── src/           domain、graph、text(Python difflib 移植)、query、recommend、render、io、eval、log(使用紀錄)、
│   │                  worker.ts(網站 + /api/answer + /api/health + /log)、browser.ts(打包成網站用的 engine.js)
│   ├── test/          單元測試 15 項(查詢 8 項,fixture 由 Python difflib 與 networkx 產生;Worker 7 項)
│   ├── migrations/    D1 使用紀錄資料表
│   └── wrangler.toml  Worker 設定(static assets、兩個 D1 資料庫;代碼與登入由帳號擁有者處理)
│
├── site/              試用版網站頁面(index.html、同意說明與使用紀錄 log.js、設定 config.js);建置後放進 api/public/
│
├── data/              正典資料(唯一事實來源)
│   ├── seed_entities.csv      節點(id, type, name_zh, name_en, label_pref)
│   ├── sources.csv            書目/來源
│   ├── raw_relations.jsonl    ★所有關係 + status + 出處
│   ├── captures.jsonl         擷取紀錄
│   ├── review_notes.json      人工註記
│   ├── test_prompts.json      查詢層穩定性題庫(6 題 × 6 種問法)
│   └── eval_questions.csv     Agent 評估問題集(10 角色 × 10 需求面向 × 每格 10 種問法 = 1000 題,見 docs/eval-design.md)
│
├── tools/             一次性/輔助工具(非核心流程)
│   ├── make_checklist.py      產生 docs/原典查核清單.{md,xlsx}
│   ├── audit_data.py          資料流程稽核 → docs/data-audit.md(硬性錯誤須為 0,測試會檢查)
│   ├── source_monitor.py      來源監測:重新檢查正式關係引用的網址是否存活、引句是否仍在頁面上 → build/monitor/(只回報,不改 data/)
│   ├── run_eval_agent.py      評估問題集逐題跑 Agent N 次(每次獨立行程)→ build/eval/agent_runs.jsonl
│   ├── python_answers.py      用 Python query.py 答一次 1000 題,供 TypeScript 版逐字比對
│   ├── build_cloudflare.py    組出 Worker 要提供的網站檔案 → api/public/(index、data.js、graph.json、map.html)
│   ├── export_d1.py           依 docs/schema-v2.sql 把現行資料轉成 D1 可匯入的 SQL → build/d1/v2_data.sql
│   ├── eval_report.py         把 Agent 與外部平台的回答整理成 build/eval/eval_answers.xlsx(需 openpyxl);結果摘要見 docs/eval-results.md
│   └── build_reflection.js    產生學習反思 docx(需 Node + docx;含個資,僅存本機、不在公開 repo 內)
│
├── prompts/extract.txt        抽取用 prompt
├── experiments/               權重敏感度實驗
├── docs/                      文件、查證來源、查核清單、評估設計、可重現性驗證
└── build/                     產出(graph.json / viewer.html;--with-review 另寫 graph_with_review.json / viewer_with_review.html;皆可重建,不納版控)
```

---

## 怎麼跑

```bash
python3 -m venv .venv && source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r requirements.txt       # pydantic, networkx

python graph_build.py                 # 建正式圖(3781 條)→ build/graph.json
python build_viewer.py                # 產生 build/viewer.html,瀏覽器開即可(繪圖程式庫 vis-network 從 cdnjs 載入,需要網路;離線時頁面會說明)
python graph_build.py --with-review   # 另外寫出 build/graph_with_review.json:連 276 條待查證一起(供檢視,非定論;不覆寫 graph.json)
python build_viewer.py --with-review  # 由它產生 build/viewer_with_review.html,頁首標明含待查證、虛線為待查證
python test_core.py                   # 跑 37 項回歸測試
python test_monitor.py                # 跑來源監測的 35 項測試(不需網路)
python tools/source_monitor.py --sample 50 --seed 7   # 來源監測:抽 50 個查證網址檢查存活與引句;不加參數為全部(需網路,同一主機每秒一次請求)
python agent.py                       # Agent demo(replay 模式,零 LLM 成本)
python query.py "讀完《明室》下一本讀什麼"   # 自然語言問句 → 圖查詢
python recommend.py barthes           # 由已讀節點出發的知識前緣推薦;id 是 data/seed_entities.csv 第一欄的小寫 id
python query.py --test                # 查詢層穩定性診斷報表(同一題多種問法),末行有總結,不是通過/失敗測試
```

查詢 API(TypeScript,需 Node 22):

```bash
cd api && npm install && npm run build
node dist/src/cli.js "讀完《明室》下一本讀什麼"          # 與 python query.py 相同的回答
npm test                                              # 單元測試(41 項)
node dist/src/eval/runQuestions.js                    # 1000 題作答 → build/eval/agent_runs_ts.jsonl(約 3 秒)
python ../tools/python_answers.py && node dist/src/eval/parity.js ../build/eval/python_answers.jsonl   # 與 Python 版逐字比對
```

Cloudflare 部署(試用版網站、使用紀錄、D1 資料表):建置指令與七個部署步驟見 `docs/deploy-cloudflare.md`。登入與建立資源由帳號擁有者操作。網站的日常更新方式見上方「線上版本與更新方式」。

輔助工具(需額外套件):

```bash
pip install openpyxl && python tools/make_checklist.py    # 更新查核清單(.md 進 repo;.xlsx 由此產生,不納版控)
npm install docx && node tools/build_reflection.js        # 重建反思 docx(此腳本含個資,不在公開 repo 內)
```

---

## 關係的生命週期(status)

| status | 意思 | 進正式圖? |
|---|---|---|
| `auto` | confidence ≥ 0.70,公式自動通過(第 1 輪依原典;第 20 輪後只剩 15 條,其餘已補上頁面改為 approved) | ✓ |
| `approved` | 人工/上網查證確認,evidence 附來源網址 | ✓ |
| `review` | confidence < 0.70,待回原典查核 | ✗(在佇列) |
| `rejected` | 查證不成立 | ✗(永遠排除) |

可信度公式:`confidence = min(1.0, 來源層級權重 + 0.10 × (佐證數−1)) × 直接程度`。

## 關係的欄位(data/raw_relations.jsonl)

| 欄位 | 內容 | 填法 |
|---|---|---|
| `source_id`、`target_id` | 兩端節點 id | 方向依慣例(見上) |
| `kind` | 關係類型(11 種) | `belongs_to`、`exhibit`、`influence`、`discusses`、`extend`、`contrast`、`critique`、`study`、`interpret`、`translate`、`review` |
| `role` | 只用於 `belongs_to`:這條「屬於」是什麼意思 | 七種:`author` 作者、`contributor` 收錄或刊登、`movement` 流派歸屬、`member` 成員或任職、`award` 得獎、`participant` 參展或參與、`part_of` 主辦、出版或隸屬。由 `data_io.infer_role` 依兩端節點類型自動判定,稽核會比對 |
| `year` | 這段關係成立的年份(出版、得獎、展出、加入) | 作者關係以作品標題所載年份為準;其餘只在 claim 恰好寫了一個年份、或事件節點 id 帶年份時填入;不猜 |
| `claim` | 一句話的主張 | 繁體中文,半形逗號,不加句號,不用破折號 |
| `evidence` | 原文引句、查證網址與歷次查核紀錄 | 以「｜」分段;最新一段在最後 |
| `source_ref`、`source_tier` | 來源 id 與其層級 | 層級必須與 `sources.csv` 一致 |
| `confidence`、`status` | 信心值與狀態 | 信心值由公式算出;`auto`/`approved` 入圖 |

`sources.csv` 的 `year` 欄對網頁來源記的是抓取年份(2026),對書籍與文章才是出版年。`kind` 欄的 `review`(評論)與關係狀態 `review`(待查證)是不同的東西。
`graph_build.py` 預設只納入 `auto` + `approved`;`rejected` 任何情況都不進圖。

---

## 命名與程式慣例

- **顯示名稱(`label_pref`)**:西方來源以英文為主、括號中譯(`en`,預設);華人圈耳熟能詳者以中文為主、括號英譯(`zh_en`,如 班雅明 (Walter Benjamin));華人圈人物與著作只用中文(`zh`),除非原題即為英文。規則集中在 `data_io.display_label`,所有輸出(圖、查詢、推薦、清單)共用。
- **資料方向慣例**(見 `schema.py` 註解):著作 →`belongs_to`→ 作者;人物 →`belongs_to`→ 機構/事件/概念/選集;展覽 →`exhibit`→ 人物/著作;譯本 →`translate`→ 原著。
- **查證來源**:維基百科、百度百科、namu wiki 不算查證來源。只靠它們的 approved/auto 邊、資料檔混用換行符、`auto` 信心值無法由公式重現,`tools/audit_data.py` 都列為硬性錯誤,`test_core.py` 會擋下。
- **產生檔一律 LF**:`docs/review-queue.md`、`docs/原典查核清單.md`、`build/*` 皆經 `data_io.write_text_lf` 寫出,Windows 與 Linux 產出 byte 相同,避免換行符造成的假差異。
- **程式結構**:一個 function 一件事,`main()` 只負責呼叫與組裝;共用載入器集中在 `data_io.py`;只用常見套件(pydantic、networkx、openpyxl)。一次性的擴充腳本不進 repo。
- **推薦的脈絡權重**:`belongs_to` 依目標類型加權(institution 0.5、選集/著作 0.7、展覽 0.8),避免 40 位得主的獎項或 44 篇的選集壓過真正的閱讀路徑;推薦同時走「入邊」:攝影家自身的著作、展出過他的展覽、討論他的文本都是候選(讀 Koudelka 會得到《Gypsies》,而不只是獎項)。

---

## 誠實聲明

這份圖目前最大的價值不是「大」,而是「每條都查得到出處、且把查過與沒查過分得很清楚」。
271 條待查證是一條**正在前進的查驗路徑**,不是被藏起來的缺口:
它們被明確標記、隔離於正式圖之外,任何一條要當成論文證據前,都得回原典補到頁碼級引用。
