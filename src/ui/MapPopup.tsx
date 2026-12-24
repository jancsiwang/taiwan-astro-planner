// Content of the map popup: a clicked point or a built-in landmark, with the two pin buttons.
import type { LatLon } from '../core/types';
import type { Landmark } from '../data/landmarkTypes';
import type { PinId } from '../map/types';
import { fmtElev } from './fmt';

const KIND_TEXT: Record<Landmark['type'], string> = { peak: '山峰', lighthouse: '燈塔', spot: '地點' };

export interface PopupState {
  pos: LatLon;
  landmark: Landmark | null;
  /** Terrain elevation at pos; undefined while loading, null without data. */
  groundM: number | null | undefined;
}

export function MapPopup(props: { popup: PopupState; onSet: (id: PinId) => void }) {
  const { pos, landmark, groundM } = props.popup;
  const terrain = groundM === undefined ? '讀取中…' : groundM === null ? '無資料' : fmtElev(groundM);
  return (
    <div className="map-popup">
      <div className="map-popup-title">
        {landmark ? (
          <>
            {landmark.name} <span className="muted">（{KIND_TEXT[landmark.type]}）</span>
          </>
        ) : (
          '地圖上的這一點'
        )}
      </div>
      <div className="kv">
        <span>座標</span>
        <span>
          {pos.lat.toFixed(5)}, {pos.lon.toFixed(5)}
        </span>
        {landmark && (
          <>
            <span>資料庫海拔</span>
            <span>
              {landmark.elevationM !== null ? fmtElev(landmark.elevationM) : landmark.lightHeightM !== null ? `燈高 ${fmtElev(landmark.lightHeightM)}` : '無資料'}
            </span>
          </>
        )}
        <span>地形海拔</span>
        <span>{terrain}</span>
      </div>
      <div className="map-popup-actions">
        <button onClick={() => props.onSet('camera')}>設為拍攝點</button>
        <button onClick={() => props.onSet('landmark')}>設為地標</button>
      </div>
    </div>
  );
}
