# my-first-project

這個資料夾集中放我做的幾個小專案。每個專案都是獨立可執行的，依需求分成純前端、離線 Flask 版與線上部署版。

## 目錄結構

```text
my-first-project/
├── projects/
│   ├── neko-sudoku/                 純前端貓咪數獨（單一 HTML）
│   ├── neko-sudoku-online/          貓咪數獨線上排行榜（Flask + SQLite / Turso）
│   ├── math-logic-survey/           離線版數學邏輯問卷（Flask）
│   ├── math-logic-survey-online/    線上版問卷（Flask + Turso，獨立 Git repo）
│   └── grade-entry/                 一／三／五年級成績輸入與統計（純前端）
├── archive/                         舊的壓縮檔備份（不進版控）
├── notes/                           零散筆記
└── README.md
```

## 專案說明

### 1. neko-sudoku（貓咪數獨）

- 位置：`projects/neko-sudoku/index.html`
- 單一 HTML 的純前端數獨遊戲，直接用瀏覽器開啟即可，不需要伺服器。

### 2. neko-sudoku-online（貓咪數獨線上版）

- 位置：`projects/neko-sudoku-online/`
- Flask 後端，支援本機 SQLite 與 Vercel + Turso 兩種資料庫。
- 本機執行：雙擊 `start.bat`（會自動建立 `.venv` 並安裝套件），預設開啟 <http://127.0.0.1:8000/>。
- 環境變數：複製 `.env.example` 為 `.env.local` 後填入 Turso 設定；`.env.local` 已被 Git 忽略。

### 3. math-logic-survey（數學邏輯問卷．離線版）

- 位置：`projects/math-logic-survey/`
- Flask 應用，資料存在 `data/store.json`，可匯出 CSV。
- 本機執行：雙擊 `start.bat`。
- `data/` 內的資料庫與問卷資料屬於執行期資料，不納入版控。

### 4. math-logic-survey-online（數學邏輯問卷．線上版）

- 位置：`projects/math-logic-survey-online/`
- 這是獨立的 Git repo，透過 submodule 掛在此專案下。
- 遠端：<https://github.com/f161717/math-logic-survey>
- 環境變數：複製 `.env.example` 為 `.env.local`，填入 Turso 與 Flask 相關設定。
- 若修改這裡的程式，請進入該資料夾單獨 commit / push，母 repo 只會記錄它指向的 commit。

### 5. grade-entry（成績輸入系統）

- 位置：`projects/grade-entry/`
- 純前端靜態網頁，直接用瀏覽器開啟 `index.html` 即可，不需要伺服器。
- 支援一、三、五年級共 14 班，座號與姓名由 `各班資料.xlsx` 整理成 `roster.js`。
- 可調整各項比例、違規次數換算、加分明細，並提供統計、CSV 匯出、JSON 備份／還原與列印。
- 支援分數範圍換算（例如原始 `-25`～`+3` 換算成 `75`～`105`），每個年級可各自設定。
- 資料存在瀏覽器的 `localStorage`，請定期使用「備份」下載 JSON。
- 詳細說明見 `projects/grade-entry/README.md`。

## Git 使用方式

```bash
git clone --recurse-submodules https://github.com/f161717/my-vercel-project.git
```

- 母 repo：`my-first-project`（GitHub：`f161717/my-vercel-project`）
- 整理前的本機快照保留在分支 `backup/local-snapshot-20261202`。

## 部署注意事項

專案移進 `projects/` 後，Vercel 專案設定的 **Root Directory** 需要同步調整：

| Vercel 專案 | 舊路徑 | 新路徑 |
| --- | --- | --- |
| neko-sudoku-online | `neko-sudoku-online` | `projects/neko-sudoku-online` |
| math-logic-survey-online | `math-logic-survey-online` | `projects/math-logic-survey-online` |

若 Vercel 是直接連到獨立的 `math-logic-survey` repo，則不受母 repo 搬動影響。
