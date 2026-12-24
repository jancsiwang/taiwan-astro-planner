// "前提與誤差" list under each result block.
export type PremiseKey =
  | 'observer'
  | 'riseSet'
  | 'terrainRiseSet'
  | 'refraction'
  | 'twilight'
  | 'terrain'
  | 'nearSkip'
  | 'milkyWay'
  | 'meteor'
  | 'eclipse'
  | 'alignment'
  | 'standLine'
  | 'landmarkElevation'
  | 'earth'
  | 'satellite'
  | 'satAlignment'
  | 'aircraft'
  | 'framing'
  | 'pinStorage';

const TEXT: Record<Exclude<PremiseKey, 'observer'>, string> = {
  riseSet: '升落時刻（地平線時刻）以海平面地平線計算，並計入觀測點海拔造成的地平俯角，不計地形；有山擋住時實際看到的升起會較晚、落下會較早，見「地形遮蔽後」的時刻。',
  terrainRiseSet:
    '「地形遮蔽後」的時刻：以拍攝點的地形天際線（與模擬取景相同，取到 200 km）判斷日、月的上緣何時越過稜線；上緣為視中心（含標準大氣折射）加上視半徑。從地平線時刻前 30 分鐘逐分鐘掃描到該天體下一次落下（落下則往回掃到上一次升起），再細算到秒；只回報第一次出現與最後一次沒入。「比沒有地形遮擋時晚／早」是與同一算法、只有海平面地平線時相比；同一算法與上方地平線時刻（astronomy-engine）的地平俯角與折射模型不同，在海拔 3,000 m 約差 1 分鐘、海平面約差 20 秒。天際線缺地形資料的方位不判斷。不含樹木與建物，近處稜線上的樹木可讓實際時刻再差幾分鐘；沒有拍攝點時不計算。',
  refraction: '大氣折射採海平面標準值（地平附近約 0.5°），實際會隨氣溫與氣壓變動，越接近地平線誤差越大；高山上氣壓低，實際折射約少兩到三成（海拔 3,000 m）。',
  twilight: '曙暮光以太陽中心的幾何高度 −6°、−12°、−18° 計；「天文暗空」指太陽低於 −18°。',
  terrain: '地形資料為 SRTM（約 30 m 解析度），不含樹木與建物；尖銳山頂常被低估約 10 到 30 m。',
  nearSkip: '拍攝點 60 m 內的地形不參與遮蔽判斷；近距離前景的仰角與遮蔽判斷誤差較大。',
  milkyWay: '銀河中心「可見」指幾何仰角 10° 以上且為天文暗空；未計地形遮蔽、光害與雲。',
  meteor: '流星雨極大期由 IMO 2027 年曆的太陽黃經推算；實際極大可能提前或延後數小時，ZHR 是輻射點在天頂、極限星等 6.5 時的理想值。',
  eclipse: '日月食時刻由 astronomy-engine 計算；月食本影接觸時刻在擦邊偏食時與 NASA（Danjon 法則）可差約 1 分鐘。',
  alignment: '對位以地標頂端的視仰角判斷（含地球曲率與折射係數 k = 0.13）；先每 5 分鐘粗掃、再逐分鐘細掃。',
  standLine: '站位線每 50 m 取一點地形；「被擋」依地形剖面判斷，「無地形資料」不代表看得到。',
  landmarkElevation: '地標高程優先用資料庫數值；燈塔以燈高（海圖高潮面至燈火中心）為頂端；沒有資料時用地形資料。',
  satellite:
    '衛星位置由 CelesTrak 的軌道根數以 SGP4 推算（satellite.js）；只列現在起 10 天內的過境，根數越舊誤差越大，太空站調整軌道後可能差數分鐘。「看得到」指衛星被陽光照到、觀測位置的太陽低於 −6°、衛星仰角高於門檻；出入地影以太陽中心被地球擋住為準，時刻可能差幾秒。仰角為幾何值，未計大氣折射（10° 時約 0.1°）與地形遮蔽；不估亮度。',
  satAlignment: '衛星對位在每次可見過境中逐秒比對地標頂端的方位與視仰角（含地球曲率與折射係數 k = 0.13）。',
  // Not in the public build, which has no aircraft layer.
  aircraft: __PUBLIC_BUILD__
    ? ''
    : '飛機資料是即時的 ADS-B 位置（adsb.lol 或 adsb.fi 的志願接收站），只能看現在、無法預測；軍機與未開應答機的航空器不會出現，接收站少的地方也可能漏掉。高度優先用 GNSS 高度（橢球高，與海拔差約 20 m），沒有時用氣壓高度；氣壓高度依標準大氣換算，實際高度可差到數百公尺（氣溫每偏離標準 10 °C 約差 4%，巡航高度約 400 m），距離 20 km 時仰角約差 1°。仰角含地球曲率與折射係數 k = 0.13。「即將進入」是以目前航跡與地速、等高度直線外推 5 分鐘（每 10 秒檢查），轉彎或爬升下降時會不準。',
  pinStorage:
    (__PUBLIC_BUILD__
      ? '拍攝點與地標只存在你使用的瀏覽器裡（localStorage），重新整理後還原；本網站沒有自己的伺服器程式，不會收到這些資料。儲存內容損壞時不還原。'
      : '拍攝點與地標只存在這台電腦的瀏覽器裡（localStorage），重新整理後還原，不會送到任何地方；儲存內容損壞時不還原。') +
    '圖釘的地形海拔與最近 10 個拍攝點的天際線也存在這裡，重新整理後直接沿用。天際線在連網時另於背景讀取地形圖磚重算一次，離線時只用儲存的；圖釘的地形海拔不再重新讀取，地形資料日後更新也不會反映。',
  framing:
    '模擬取景的地形天際線取到 200 km：10 km 內用約 17 m 解析度的地形、10 到 40 km 約 70 m、更遠約 280 m，遠山稜線會被平滑而略為偏低；拍攝點高度以地面計，不含身高與腳架。地形含地球曲率與折射係數 k = 0.13，天體高度含標準大氣折射。取景框為直線投影，不含鏡頭變形；不畫星點，也不模擬天空亮度、光害與雲。',
  earth: 'Google Earth 連結是非正式網址格式，可能失效；可改用 KML 匯入 Google Earth。',
};

export function Premises({ items, observerLabel }: { items: PremiseKey[]; observerLabel?: string }) {
  return (
    <details className="premises" open>
      <summary>前提與誤差</summary>
      <ul>
        {items.map((k) => (
          <li key={k}>{k === 'observer' ? `目前觀測位置：${observerLabel ?? '未定'}` : TEXT[k]}</li>
        ))}
      </ul>
    </details>
  );
}
