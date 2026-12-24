# 台灣天文攝影規劃

在地圖上選好拍攝點與地標，查出太陽、月亮、銀河與衛星在什麼時候、從哪個方向出現，會不會被山擋住。以台灣的高山、燈塔與海邊為主。

網站：<https://jancsiwang.github.io/taiwan-astro-planner/>

個人製作，網站只供非商業用途。計算結果供規劃參考，出發前請自行確認路況、天氣與入山規定。

## 功能

- **圖釘**：放拍攝點與地標，算出方位、仰角、距離，檢查視線是否被地形擋住，匯出 KML。
- **事件查詢**：日月升落、曙暮光、銀河中心、流星雨、日月食、衛星過境，可加入行事曆（.ics）。
- **當晚**：一晚的時刻表，含地形遮蔽後的日月出沒時刻與每小時雲量預報。
- **對位搜尋**：找出太陽、月亮、銀河中心或衛星與地標對齊的日期與時刻。
- **衛星**：在地圖上顯示衛星目前的位置。
- **模擬取景**：依焦距畫出地形天際線與天體位置，檢查長曝時會不會有衛星入鏡。
- **複製連結**：把目前的計畫編進網址，傳給別人或存起來。

圖釘與計算結果只存在你的瀏覽器裡；這個網站沒有自己的伺服器程式。

## 本機執行

需要 Node.js 24。

```
npm ci
npm run dev          # http://localhost:5173
npm test
npm run build:public # 公開網站的版本，輸出到 dist/
```

`npm run dev` 與 `npm run build` 比公開網站多兩項功能，只適合個人在自己的電腦上少量使用：

- **魯地圖底圖**：圖磚伺服器由第三方營運，沒有公開的使用政策；公開提供給他人使用前，需先取得營運者同意。
- **飛機圖層**：要經過本機開發伺服器轉送，資料來源限個人、非商業使用。

推送到 `main` 時，`.github/workflows/deploy-pages.yml` 會執行測試、建置公開版並部署到 GitHub Pages（儲存庫的 Settings → Pages → Source 需選「GitHub Actions」）。

## 資料來源

| 內容 | 來源 |
|---|---|
| 電子地圖、正射影像 | 內政部國土測繪中心 |
| OpenStreetMap 底圖、地名搜尋（Nominatim） | © [OpenStreetMap 貢獻者](https://www.openstreetmap.org/copyright)，ODbL 1.0 |
| 地形高程 | AWS Terrain Tiles；SRTM and GMTED2010 terrain data courtesy of the U.S. Geological Survey |
| 夜間燈光 | NASA Black Marble 2016，由 NASA GIBS（ESDIS）提供 |
| 衛星軌道 | [CelesTrak](https://celestrak.org/) |
| 雲量預報 | [Weather data by Open-Meteo.com](https://open-meteo.com/)，CC BY 4.0，免費服務只限非商業用途 |
| 內建地標 | 座標主要取自 OpenStreetMap（ODbL 1.0）；百岳海拔取自內政部地政司三角點，以及內政部國家公園署、內政部國土測繪中心的開放資料，燈塔的燈高與構造高度取自交通部航港局燈塔燈質表；每筆的來源列在 `src/data/landmarks.json` |

政府開放資料的標示：內政部地政司 2026「臺灣地區一等三角點」「臺灣地區二等三角點」「臺灣地區三等三角點」；內政部國家公園署 2025「玉山國家公園山峰點位」；內政部國土測繪中心 2026「107年至111年經建版地形圖數值資料檔（比例尺二萬五千分之一）」；交通部航港局 2026「燈塔燈質表」。此開放資料依政府資料開放授權條款 (Open Government Data License) 進行公眾釋出，使用者於遵守本條款各項規定之前提下，得利用之。政府資料開放授權條款：<https://data.gov.tw/license>

小霸尖山與品田山的海拔取自內政部國家公園署網站的[百岳分級表](https://www.nps.gov.tw/uploads/files/674eef7c8149c707bf58a8e8892c64e4.pdf)，依該網站的[政府網站資料開放宣告](https://www.nps.gov.tw/ch/sglarticle/opendata)使用。

各來源可隨時限制或停止服務。請勿大量下載圖磚，也不要自動重複查詢。

## 限制

- 地形資料約 30 m 解析度，不含樹木與建物，尖銳山頂常被低估約 10 到 30 m。
- 大氣折射採標準值，接近地平線時誤差較大；高山上實際折射較小。
- 衛星過境只預報未來 10 天；清單只含約 150 顆亮衛星與太空站，不含星鏈。
- 雲量預報來自全球模式，分不出山谷與稜線。

每個結果下方的「前提與誤差」有更完整的說明。

## 授權

- **程式碼**：[MIT](LICENSE) 授權。
- **內建地標資料**（`src/data/landmarks.json`）：[ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/)，© OpenStreetMap contributors。其中取自政府資料的數值另依原條款，見 [`src/data/LICENSE-landmarks.md`](src/data/LICENSE-landmarks.md)。

下列內容來自第三方，依各自的授權，不在 MIT 授權範圍內：

- npm 套件（公開網站使用的套件與條款列在網站的 `licenses.txt`）。
- 地圖與地形圖磚、夜間燈光影像、衛星軌道與雲量預報：程式執行時才向各來源讀取。
- 流星雨資料：取自國際流星組織（IMO）的流星雨年曆。
- 測試資料：從 CelesTrak、Open-Meteo、NASA（含 JPL Horizons）、中央氣象署、美國海軍天文台、IMO、Heavens-Above 與 GeographicLib 擷取的樣本與對照值。
- `src/data/rudyMapLicense.ts` 內的魯地圖授權條款原文。

**商業用途**：MIT 授權的程式碼可以用於商業用途。「只供非商業用途」說的是這個網站本身，以及它使用的 Open-Meteo 免費服務，兩者不衝突。要把程式碼用在商業服務時，請改用 Open-Meteo 的付費方案或其他來源，並自行確認其他資料服務的條款。
