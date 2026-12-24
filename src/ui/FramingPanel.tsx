// 模擬取景 controls: lens, crop factor, orientation, direction, skyline progress and premises.
import { useEffect, useState } from 'react';
import type { Lens, ViewDir } from '../core/view/lens';
import type { SiteInView } from '../core/view/sky';
import { fmtAz, fmtDist } from './fmt';
import { VIEW_ALT_MAX_DEG, VIEW_ALT_MIN_DEG } from './FramingView';
import { LongExposureSection, type ExposureCheck } from './LongExposureCheck';
import { Premises } from './Premises';
import type { SkylineRun } from './useSkyline';

const FOCAL_PRESETS_MM = [14, 20, 24, 35, 50, 85, 135, 200];
const CROP_PRESETS = [1, 1.5, 1.6, 2];

/** Number input that commits only values inside [min, max]; shows the committed value again on blur. */
function NumberField(props: { value: number; min: number; max: number; step: number; digits: number; onCommit(v: number): void; label: string }) {
  const show = (v: number) => String(Number(v.toFixed(props.digits)));
  const [text, setText] = useState(show(props.value));
  useEffect(() => setText(show(props.value)), [props.value]);
  return (
    <input
      type="number"
      aria-label={props.label}
      min={props.min}
      max={props.max}
      step={props.step}
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        const v = Number(e.target.value);
        if (e.target.value !== '' && Number.isFinite(v) && v >= props.min && v <= props.max) props.onCommit(v);
      }}
      onBlur={() => setText(show(props.value))}
    />
  );
}

export interface FramingPanelProps {
  /** 'none': no camera pin; 'loading'/'noElevation': pin without a known ground elevation yet. */
  camera: 'none' | 'loading' | 'noElevation' | 'ready';
  lens: Lens;
  setLens(l: Lens): void;
  fov: { horizontalDeg: number; verticalDeg: number };
  view: ViewDir;
  setView(v: ViewDir): void;
  isDefault: boolean;
  defaultLabel: string;
  resetView(): void;
  run: SkylineRun;
  selected: (SiteInView & { name: string }) | null;
  exposure: ExposureCheck;
}

export function FramingPanel(p: FramingPanelProps) {
  if (p.camera === 'none') return <p>請先放拍攝點</p>;
  if (p.camera === 'loading') return <p className="muted">拍攝點高程讀取中…</p>;
  if (p.camera === 'noElevation') return <p className="warn">拍攝點沒有地形高程資料，請在「圖釘」分頁輸入高程。</p>;
  const { run } = p;
  return (
    <section>
      <h3>鏡頭</h3>
      <div className="form">
        焦距
        {FOCAL_PRESETS_MM.map((f) => (
          <button key={f} className={p.lens.focalMm === f ? 'active' : ''} onClick={() => p.setLens({ ...p.lens, focalMm: f })}>
            {f}
          </button>
        ))}
        <label>
          自訂 <NumberField label="焦距（mm）" value={p.lens.focalMm} min={8} max={800} step={1} digits={0} onCommit={(v) => p.setLens({ ...p.lens, focalMm: v })} /> mm
        </label>
      </div>
      <div className="form">
        裁切係數
        {CROP_PRESETS.map((c) => (
          <button key={c} className={p.lens.crop === c ? 'active' : ''} onClick={() => p.setLens({ ...p.lens, crop: c })}>
            {c === 1 ? '1.0（全片幅）' : c.toFixed(1)}
          </button>
        ))}
        <label>
          自訂 <NumberField label="裁切係數" value={p.lens.crop} min={0.5} max={6} step={0.1} digits={2} onCommit={(v) => p.setLens({ ...p.lens, crop: v })} />
        </label>
      </div>
      <div className="form">
        <label>
          <input type="radio" checked={p.lens.orientation === 'landscape'} onChange={() => p.setLens({ ...p.lens, orientation: 'landscape' })} /> 橫幅
        </label>
        <label>
          <input type="radio" checked={p.lens.orientation === 'portrait'} onChange={() => p.setLens({ ...p.lens, orientation: 'portrait' })} /> 直幅
        </label>
        <span>
          視角 水平 {p.fov.horizontalDeg.toFixed(1)}° × 垂直 {p.fov.verticalDeg.toFixed(1)}°
        </span>
      </div>

      <h3>方向</h3>
      <div className="form">
        <label>
          方位 <NumberField label="方位（度）" value={p.view.azimuthDeg} min={0} max={360} step={0.1} digits={1} onCommit={(v) => p.setView({ ...p.view, azimuthDeg: v % 360 })} />°
        </label>
        <label>
          仰角{' '}
          <NumberField label="仰角（度）" value={p.view.altitudeDeg} min={VIEW_ALT_MIN_DEG} max={VIEW_ALT_MAX_DEG} step={0.1} digits={1} onCommit={(v) => p.setView({ ...p.view, altitudeDeg: v })} />°
        </label>
        <button onClick={p.resetView} disabled={p.isDefault}>
          回到預設
        </button>
      </div>
      <p className="muted">
        {p.isDefault ? '目前為預設方向：' : '預設方向：'}
        {p.defaultLabel}。在畫面上拖曳可轉動方向（不做傾斜）。
      </p>
      {p.selected && (
        <p>
          地標「{p.selected.name}」：方位 {fmtAz(p.selected.azimuthDeg)}、頂端視仰角 {p.selected.elevationDeg.toFixed(2)}°、距離 {fmtDist(p.selected.distanceM)}
          {p.selected.status === 'hidden' ? '，被前方地形擋住' : p.selected.status === 'unknown' ? '，前方地形資料不全，無法判定是否被擋' : ''}
        </p>
      )}

      <h3>地形天際線</h3>
      {run.status === 'running' && (
        <div>
          <p>
            {!run.progress
              ? '列出需要的地形圖磚…'
              : run.progress.phase === 'tiles'
                ? `讀取地形圖磚 ${run.progress.done} / ${run.progress.total}`
                : `計算天際線 ${run.progress.done} / ${run.progress.total} 個方位`}{' '}
            <button onClick={run.cancel}>取消</button>
          </p>
          {run.progress && <progress value={run.progress.done} max={run.progress.total} />}
        </div>
      )}
      {run.status === 'cancelled' && (
        <p className="warn">
          已取消，畫面上的地形未知。<button onClick={run.retry}>重新計算</button>
        </p>
      )}
      {run.status === 'error' && (
        <p className="warn">
          無法計算天際線（{run.error}）。<button onClick={run.retry}>重試</button>
        </p>
      )}
      {run.status === 'done' && run.noDataRays === 0 && <p className="muted">已完成：3,600 個方位（每 0.1°），取到 200 km。</p>}
      {run.status === 'done' && run.noDataRays > 0 && (
        <p className="warn">
          有 {run.noDataRays.toLocaleString('zh-TW')} 個方位（共 3,600）的地形有缺漏，畫面上以紅色斜線標示；那些方向的天際線可能更高，天體標為「無法判定」。
          <button onClick={run.retry}>重新讀取缺漏的圖磚</button>
        </p>
      )}
      {run.status === 'done' && run.storedOn && (
        <p className="muted">
          使用已儲存的天際線（{run.storedOn} 計算）。{run.background && '正在背景重新計算… '}
          <button onClick={run.retry}>重新計算</button>
          {run.keptStored && (
            <>
              <br />
              剛才重新計算時有地形圖磚讀不到（可能沒有網路），結果比已儲存的缺更多，所以繼續使用已儲存的天際線。
            </>
          )}
          <br />
          儲存的天際線只記得每個方向最高點的仰角與距離；比那個最高點更近的地標，無法判定是否被地形擋住，標為「無法判定」。有網路時按「重新計算」可判定。
        </p>
      )}

      <LongExposureSection check={p.exposure} />

      <h3>圖例</h3>
      <ul className="legend">
        <li>白框：實際入鏡範圍；框外較暗的部分是多看到的周圍</li>
        <li>紫線：銀道面（銀河帶的中線）</li>
        <li>黃線：時間軸目標當天中午到隔天中午的軌跡，數字是整點（UTC+8）</li>
        <li>實心圓：看得到；虛線空心圓或虛線：被山擋住；點線：地形資料不全、無法判定</li>
        <li>三角形：地標資料庫中看得到頂端的地標；粉紅圈：目前的地標</li>
        <li>青色線：長曝衛星檢查找到的衛星軌跡，標示名稱與進入時刻</li>
      </ul>
      <Premises items={['observer', 'framing', 'terrain', 'nearSkip', 'refraction']} observerLabel="拍攝點" />
    </section>
  );
}
