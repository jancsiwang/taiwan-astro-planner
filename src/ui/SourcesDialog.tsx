// 「來源與授權」: third-party map sources whose terms must be viewable in the tool.
import { useRef } from 'react';
import { RUDY_MAP_LICENSE } from '../data/rudyMapLicense';

/** Not in the public build, which has no 魯地圖. */
function RudySection() {
  return (
    <>
      <h3>魯地圖</h3>
      <p>
        底圖「魯地圖」由 Rudy Chung 製作，資料含 OpenStreetMap 貢獻者的成果。開啟這個底圖時，地圖上標示「魯地圖 © Rudy Chung 與 OpenStreetMap
        貢獻者」。授權條款原文如下：
      </p>
      <pre className="license">{RUDY_MAP_LICENSE}</pre>
      <h4>圖磚伺服器</h4>
      <p>
        圖磚取自 tile.happyman.idv.tw，由第三方營運，沒有公開的使用政策。本工具只供個人、少量使用：只載入畫面上需要的圖磚，不預先下載或批次下載，也不修改影像。
        若日後開放他人使用，需先取得營運者同意，或改用自行架設的圖磚。
      </p>
    </>
  );
}

export function SourcesButton() {
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button onClick={() => dialog.current?.showModal()}>來源與授權</button>
      <dialog ref={dialog} className="sources-dialog" aria-labelledby="sources-title">
        <div className="sources-head">
          <h2 id="sources-title">來源與授權</h2>
          <button onClick={() => dialog.current?.close()} aria-label="關閉">
            ✕
          </button>
        </div>
        <p className="muted">各圖層的出處標示顯示在地圖右下角；以下是需要另外附上的授權條款。</p>
        {__PUBLIC_BUILD__ ? (
          <>
            <p>本網站由個人製作，只供非商業用途。部分資料來源的免費服務也只限非商業使用。</p>
            <p>
              程式碼以 MIT 授權釋出，可用於商業用途；上述非商業的限制只針對這個網站與免費服務。內建地標資料以{' '}
              <a href="https://opendatacommons.org/licenses/odbl/1-0/" target="_blank" rel="noreferrer">
                ODbL 1.0
              </a>{' '}
              授權釋出。MIT 條款、地標資料的授權說明，以及本網站使用的開放原始碼套件與條款：
              <a href="./licenses.txt" target="_blank" rel="noreferrer">
                licenses.txt
              </a>
              。
            </p>
            <h3>內建地標</h3>
            <p>
              內建地標的座標主要取自 OpenStreetMap（©{' '}
              <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
                OpenStreetMap 貢獻者
              </a>
              ，ODbL 1.0）。百岳的海拔與燈塔的燈高、構造高度取自下列政府資料。
            </p>
            <p>
              內政部地政司 2026「臺灣地區一等三角點」「臺灣地區二等三角點」「臺灣地區三等三角點」；內政部國家公園署 2025「玉山國家公園山峰點位」；內政部國土測繪中心 2026「107年至111年經建版地形圖數值資料檔（比例尺二萬五千分之一）」；交通部航港局 2026「燈塔燈質表」。此開放資料依政府資料開放授權條款 (Open Government Data License) 進行公眾釋出，使用者於遵守本條款各項規定之前提下，得利用之。政府資料開放授權條款：
              <a href="https://data.gov.tw/license" target="_blank" rel="noreferrer">
                https://data.gov.tw/license
              </a>
            </p>
            <p>
              小霸尖山與品田山的海拔取自內政部國家公園署網站的
              <a href="https://www.nps.gov.tw/uploads/files/674eef7c8149c707bf58a8e8892c64e4.pdf" target="_blank" rel="noreferrer">
                百岳分級表
              </a>
              ，依該網站的
              <a href="https://www.nps.gov.tw/ch/sglarticle/opendata" target="_blank" rel="noreferrer">
                政府網站資料開放宣告
              </a>
              使用。
            </p>
          </>
        ) : (
          <RudySection />
        )}
        <h3>Open-Meteo（雲量預報）</h3>
        <p>
          「當晚」的雲量預報取自 Open-Meteo（
          <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">
            open-meteo.com
          </a>
          ），資料以{' '}
          <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">
            CC BY 4.0
          </a>{' '}
          授權。免費 API 只限非商業用途{__PUBLIC_BUILD__ ? '' : '；日後若公開或商用，需另行確認方案'}。
        </p>
        <p>查詢時會把觀測位置的座標四捨五入到小數 2 位（約 1 km）後送給 Open-Meteo；同一位置 1 小時內不重複查詢。</p>
        <h3>本機儲存</h3>
        {__PUBLIC_BUILD__ ? (
          <p>
            拍攝點與地標存在你使用的瀏覽器裡（localStorage），重新整理後還原；本網站只有靜態檔案，沒有自己的伺服器程式，不會收到這些資料。地圖與地形圖磚、雲量預報、地名搜尋與衛星資料由瀏覽器直接向各資料來源讀取，對方會看到所請求的圖磚位置、約略座標或搜尋文字。
          </p>
        ) : (
          <p>拍攝點與地標存在這台電腦的瀏覽器裡（localStorage），重新整理後還原；不會送到任何地方。</p>
        )}
        <p>
          由 AWS Terrain Tiles 算出的結果也存在同一個地方：圖釘的地形海拔，以及最近 10 個拍攝點的天際線（每點 3,600 條方位線的最高仰角、距離與缺資料標記，合計最多約 1.5 MB）。地形圖磚本身不儲存。有這些結果時，重新整理後立刻使用；連網時另在背景重新下載圖磚、把天際線重算一次，離線時只用儲存的結果。
        </p>
      </dialog>
    </>
  );
}
