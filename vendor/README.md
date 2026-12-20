# vendor

第三方程式庫的固定版本，隨 repo 保存，讓知識地圖離線也能開啟。

| 檔案 | 來源 | 版本 | 授權 |
|---|---|---|---|
| `vis-network-9.1.9.min.js` | npm 套件 `vis-network` 的 `standalone/umd/vis-network.min.js` | 9.1.9 | Apache-2.0 或 MIT（雙授權） |

`build_viewer.py` 產生 `build/viewer.html` 時把這個檔案內嵌進頁面，不再從 cdnjs 載入。

更新方式：`npm pack vis-network@<版本>`，解開後複製 `package/standalone/umd/vis-network.min.js` 到這裡並改檔名與 `build_viewer.py` 的 `VIS_JS`。
