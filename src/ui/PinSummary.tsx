// Always-visible summary of the camera and landmark pins (every tab): name, position, elevation, and the
// actions that apply to both (locate, remove, swap, undo, use my location, copy the plan link).
import type { PinId } from '../map/types';
import { fmtElev } from './fmt';
import { baseElevation, PIN_HINT, type PinState } from './PinPanel';

const TITLE: Record<PinId, string> = { camera: '拍攝點', landmark: '地標' };

/** Result of 複製連結: copied, shown for copying by hand, or not made. */
export interface ShareResult {
  kind: 'copied' | 'manual' | 'error';
  /** The link, or why there is none. */
  text: string;
  /** The page is served from this computer only, so the link opens nowhere else. */
  localOnly: boolean;
}
/** A plan link from the address bar: loaded, or rejected as a whole. */
export interface LinkNote {
  kind: 'loaded' | 'rejected';
  text: string;
  /** For 'loaded': the pin history right after the link's pins arrived (see nextLinkNote). */
  past?: object;
}

/** The share result while the current plan still encodes to it; null once the plan has changed. */
export function currentShare(share: ShareResult | null, link: { ok: true; url: string } | { ok: false; reason: string }): ShareResult | null {
  if (!share) return null;
  const same = share.kind === 'error' ? !link.ok && link.reason === share.text : link.ok && link.url === share.text;
  return same ? share : null;
}

/**
 * The loaded-link note holds until the pins change again, undo included. Every such change makes a new pin
 * history array (`past`), while a terrain elevation filled in later keeps it, so the note is bound to the
 * history right after the link and dropped when that changes. A rejected-link note is left as it is.
 */
export function nextLinkNote(note: LinkNote | null, past: object): LinkNote | null {
  if (!note || note.kind !== 'loaded') return note;
  if (note.past === undefined) return { ...note, past };
  return note.past === past ? note : null;
}

function Row(props: { id: PinId; pin: PinState | null; onLocate: (id: PinId) => void; onRemove: (id: PinId) => void }) {
  const { id, pin } = props;
  if (!pin)
    return (
      <div className={`pin-summary-row pin-${id}`}>
        <span className={`pin-chip pin-chip-${id}`}>{TITLE[id]}</span>
        <span className="muted">尚未設定</span>
      </div>
    );
  const b = baseElevation(pin);
  const structure = id === 'landmark' && pin.structureM > 0 ? `＋構造 ${fmtElev(pin.structureM)}` : '';
  return (
    <div className={`pin-summary-row pin-${id}`}>
      <span className={`pin-chip pin-chip-${id}`}>{TITLE[id]}</span>
      <strong className="pin-summary-name" title={pin.name}>
        {pin.name}
      </strong>
      <button className="small" onClick={() => props.onLocate(id)} title="把地圖移到這個圖釘">
        定位到這裡
      </button>
      <button className="small" onClick={() => props.onRemove(id)}>
        移除
      </button>
      <span className="pin-summary-detail muted">
        {pin.pos.lat.toFixed(5)}, {pin.pos.lon.toFixed(5)}・海拔 {b.m !== null ? `${fmtElev(b.m)}（${b.source}）` : b.source}
        {structure}
      </span>
    </div>
  );
}

export function PinSummary(props: {
  camera: PinState | null;
  landmark: PinState | null;
  canUndo: boolean;
  onLocate: (id: PinId) => void;
  onRemove: (id: PinId) => void;
  onSwap: () => void;
  onUndo: () => void;
  onUseMyLocation: () => void;
  locating: boolean;
  locateMessage: string | null;
  onCopyLink: () => void;
  share: ShareResult | null;
  onCloseShare: () => void;
  linkNote: LinkNote | null;
  onCloseLinkNote: () => void;
}) {
  const share = props.share;
  const none = !props.camera && !props.landmark;
  return (
    <div className="pin-summary">
      <Row id="camera" pin={props.camera} onLocate={props.onLocate} onRemove={props.onRemove} />
      <Row id="landmark" pin={props.landmark} onLocate={props.onLocate} onRemove={props.onRemove} />
      <div className="pin-summary-actions">
        <button className="small" onClick={props.onSwap} disabled={none} title="拍攝點與地標互換">
          交換
        </button>
        <button className="small" onClick={props.onUndo} disabled={!props.canUndo} title="復原上一次放置、移動、移除或交換">
          復原
        </button>
        <button className="small" onClick={props.onUseMyLocation} disabled={props.locating} title="向瀏覽器要求目前位置，設為拍攝點">
          {props.locating ? '定位中…' : '使用我的位置'}
        </button>
        <button className="small" onClick={props.onCopyLink} title="把目前的計畫編進網址，複製到剪貼簿">
          複製連結
        </button>
      </div>
      {share && (
        <div className="small-text share-result">
          {share.kind === 'error' ? (
            <p className="warn">{share.text}</p>
          ) : share.kind === 'copied' ? (
            <p>已複製連結到剪貼簿。</p>
          ) : (
            <>
              <p>無法使用剪貼簿，請手動複製：</p>
              <input className="share-url" readOnly value={share.text} autoFocus onFocus={(e) => e.target.select()} aria-label="計畫連結" />
            </>
          )}
          {share.kind !== 'error' && share.localOnly && <p className="muted">這個連結只能在執行本工具的這台電腦上開啟。</p>}
          <button className="small" onClick={props.onCloseShare}>
            關閉
          </button>
        </div>
      )}
      {props.linkNote && (
        <p className={props.linkNote.kind === 'loaded' ? 'small-text' : 'warn small-text'}>
          {props.linkNote.text}{' '}
          <button className="small" onClick={props.onCloseLinkNote}>
            知道了
          </button>
        </p>
      )}
      {(!props.camera || !props.landmark) && <p className="muted small-text">{PIN_HINT}</p>}
      {props.locateMessage && <p className="warn small-text">{props.locateMessage}</p>}
    </div>
  );
}
