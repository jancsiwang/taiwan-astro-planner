// Bottom timeline: 12:00 to 12:00 next day (UTC+8), 1-min steps, plus the target body selector.
import type { SkyState } from '../core/astro/night';
import { formatTw } from '../core/time';
import type { HorizontalPos, Target } from '../core/types';
import { fmtAz, fmtDeg, SKY_TEXT } from './fmt';

const MINUTES_PER_NIGHT = 1440;
const TICKS = ['12', '15', '18', '21', '00', '03', '06', '09', '12'];

export function Timeline(props: {
  time: Date;
  minute: number;
  setMinute: (m: number) => void;
  target: Target;
  targets: Target[];
  setTarget: (t: Target) => void;
  body: HorizontalPos;
  sky: SkyState;
  observerLabel: string;
}) {
  const step = (d: number) => props.setMinute(Math.min(MINUTES_PER_NIGHT - 1, Math.max(0, props.minute + d)));
  const key = (t: Target) => (t.kind === 'star' ? t.id : t.kind);
  return (
    <div className="timeline">
      <div className="timeline-row">
        <label>
          目標{' '}
          <select value={key(props.target)} onChange={(e) => props.setTarget(props.targets.find((t) => key(t) === e.target.value)!)}>
            {props.targets.map((t) => (
              <option key={key(t)} value={key(t)}>
                {t.kind === 'star' ? t.name : t.kind === 'sun' ? '太陽' : '月亮'}
              </option>
            ))}
          </select>
        </label>
        <button onClick={() => step(-10)}>−10 分</button>
        <button onClick={() => step(-1)}>−1 分</button>
        <strong className="now">{formatTw(props.time)}</strong>
        <button onClick={() => step(1)}>+1 分</button>
        <button onClick={() => step(10)}>+10 分</button>
        <span>
          方位 {fmtAz(props.body.azimuthDeg)}・仰角 {fmtDeg(props.body.altitudeDeg)}
          {props.body.altitudeDeg < 0 && <span className="muted">（在地平線下）</span>}
        </span>
        <span className="muted">天空：{SKY_TEXT[props.sky]}</span>
        <span className="observer">觀測位置：{props.observerLabel}</span>
      </div>
      <input
        type="range"
        min={0}
        max={MINUTES_PER_NIGHT - 1}
        step={1}
        value={props.minute}
        onChange={(e) => props.setMinute(Number(e.target.value))}
        aria-label="時間"
      />
      <div className="ticks">
        {TICKS.map((t, i) => (
          <span key={i}>{t}</span>
        ))}
      </div>
    </div>
  );
}
