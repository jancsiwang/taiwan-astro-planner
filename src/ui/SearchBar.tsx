// Place search: built-in landmarks and coordinates as you type; OSM Nominatim only on button press.
import { useEffect, useMemo, useRef, useState } from 'react';
import { createNominatimClient, NOMINATIM_POLICY_URL, type PlaceResult } from '../core/search/nominatim';
import { parseCoordinates, searchLandmarks } from '../core/search/text';
import type { LatLon } from '../core/types';
import type { Landmark } from '../data/landmarkTypes';
import { LANDMARKS } from '../data/landmarks';
import type { PinId } from '../map/types';
import { fmtElev } from './fmt';

const nominatim = createNominatimClient({
  fetchFn: (input, init) => fetch(input, init),
  now: () => Date.now(),
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
});

const TYPE_TEXT: Record<Landmark['type'], string> = { peak: '山峰', lighthouse: '燈塔', spot: '地點' };

export interface SearchPick {
  pos: LatLon;
  name: string;
  landmark: Landmark | null;
}

export function SearchBar(props: { onGo: (p: SearchPick) => void; onSetPin: (id: PinId, p: SearchPick) => void }) {
  const [q, setQ] = useState('');
  const [osm, setOsm] = useState<PlaceResult[] | null>(null);
  const [osmState, setOsmState] = useState<'idle' | 'loading' | 'error'>('idle');
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  // Close the dropdown on a press outside the search bar, so it never hides the panel tabs.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open]);

  const coord = useMemo(() => parseCoordinates(q), [q]);
  const local = useMemo(() => searchLandmarks(q, LANDMARKS, 8), [q]);

  const runOsm = async () => {
    if (!q.trim()) return;
    setOpen(true);
    setOsmState('loading');
    try {
      setOsm(await nominatim.search(q));
      setOsmState('idle');
    } catch {
      setOsm(null);
      setOsmState('error');
    }
  };

  const row = (key: string, label: string, sub: string, pick: SearchPick) => (
    <li key={key}>
      <button className="link" onClick={() => (props.onGo(pick), setOpen(false))} title="移動地圖到此處">
        {label}
      </button>
      <span className="muted"> {sub}</span>
      <span className="row-actions">
        <button onClick={() => (props.onSetPin('camera', pick), setOpen(false))}>設為拍攝點</button>
        <button onClick={() => (props.onSetPin('landmark', pick), setOpen(false))}>設為地標</button>
      </span>
    </li>
  );

  const showList = open && q.trim() !== '';
  return (
    <div className="searchbar" ref={boxRef}>
      <input
        value={q}
        placeholder="搜尋內建地標、輸入座標（24.1425, 121.2711），或按「OSM 搜尋」查地名"
        onChange={(e) => {
          setQ(e.target.value);
          setOsm(null);
          setOsmState('idle');
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') runOsm();
          if (e.key === 'Escape') setOpen(false);
        }}
      />
      <button onClick={runOsm} disabled={!q.trim() || osmState === 'loading'}>
        OSM 搜尋
      </button>
      {showList && (
        <div className="search-results">
          <button className="close" onClick={() => setOpen(false)} aria-label="關閉">
            ×
          </button>
          <ul>
            {coord && row('coord', `座標 ${coord.lat.toFixed(5)}, ${coord.lon.toFixed(5)}`, '', { pos: coord, name: '座標點', landmark: null })}
            {local.map((l) =>
              row(
                l.id,
                l.name,
                `${TYPE_TEXT[l.type]}${l.elevationM !== null ? `・${fmtElev(l.elevationM)}` : ''}${l.confidence === 'medium' ? '・資料可信度中' : ''}`,
                { pos: { lat: l.lat, lon: l.lon }, name: l.name, landmark: l },
              ),
            )}
            {osmState === 'loading' && <li className="muted">查詢 OSM 中…</li>}
            {osmState === 'error' && <li className="warn">OSM 查詢失敗，請稍後再試。</li>}
            {osm?.length === 0 && <li className="muted">OSM 沒有結果。</li>}
            {osm?.map((p, i) => row(`osm-${i}`, p.name || p.displayName, p.displayName, { pos: { lat: p.lat, lon: p.lon }, name: p.name || p.displayName, landmark: null }))}
          </ul>
          {osm && (
            <p className="attribution">
              地名搜尋資料 © OpenStreetMap contributors，經 Nominatim 查詢（
              <a href={NOMINATIM_POLICY_URL} target="_blank" rel="noreferrer">
                使用政策
              </a>
              ）{__PUBLIC_BUILD__ ? '；同一個瀏覽器每秒最多查詢一次' : '；每秒最多查詢一次'}，只在按下搜尋時查詢。
            </p>
          )}
          {!osm && osmState === 'idle' && local.length === 0 && !coord && <p className="muted">內建地標沒有符合項目；可按「OSM 搜尋」。</p>}
        </div>
      )}
    </div>
  );
}
