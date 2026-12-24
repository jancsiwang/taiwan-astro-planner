// CelesTrak data status shown wherever satellites are used: source, download time, element epoch, errors.
import { CELESTRAK_MIN_REFETCH_MS, type CatalogState } from '../core/satellite/celestrak';
import type { Satellite } from '../core/satellite/orbit';
import { formatTw } from '../core/time';
import { satLabel, type SatelliteCatalog } from './useSatellites';

/** Element sets older than this get a warning (SGP4 errors grow by roughly a few km per day for LEO). */
const OLD_EPOCH_MS = 3 * 86_400_000;

/**
 * The text after the CelesTrak link and the warning before the 重試 button. Both name actual times, so they stay
 * right however long the page has been open: when a reload downloads again (only while no update has failed since
 * the download), and when a reload tries a failed update again.
 */
export function satelliteStatusText(
  s: Pick<CatalogState, 'fetchedAt' | 'error' | 'errorAt'> & { sats: { length: number } },
  sat: { label: string; epoch: Date } | null,
): { download: string | null; warning: string | null } {
  const hours = CELESTRAK_MIN_REFETCH_MS / 3_600_000;
  const at = (ms: number) => formatTw(new Date(ms));
  const failedSince = s.errorAt !== null && (s.fetchedAt === null || s.errorAt > s.fetchedAt);
  const download =
    s.fetchedAt === null
      ? null
      : `目視衛星群組 ${s.sats.length} 顆，下載於 ${at(s.fetchedAt)}` +
        (failedSince ? '' : `；CelesTrak 每 ${hours} 小時才更新一次，${at(s.fetchedAt + CELESTRAK_MIN_REFETCH_MS)} 之後重新整理頁面才會重新下載`) +
        (sat ? `；${sat.label}的軌道根數時間 ${formatTw(sat.epoch)}` : '') +
        '。';
  const warning = !s.error
    ? null
    : `無法取得衛星軌道資料（${s.error}，${at(s.errorAt!)}）。${s.fetchedAt !== null ? '目前沿用上次下載的資料。' : ''}` +
      `CelesTrak 會封鎖一再失敗的請求，所以 ${at(s.errorAt! + CELESTRAK_MIN_REFETCH_MS)} 之後重新整理頁面才會再試；也可以按「重試」。`;
  return { download, warning };
}

export function SatelliteStatus({ catalog, sat }: { catalog: SatelliteCatalog; sat: Satellite | null }) {
  const s = catalog.state;
  if (!s) return <p className="muted">{catalog.loading ? '正在從 CelesTrak 下載衛星軌道資料…' : ''}</p>;
  const text = satelliteStatusText(s, sat && { label: satLabel(sat), epoch: sat.epoch });
  return (
    <>
      {text.download !== null && (
        <p className="muted">
          衛星軌道：
          <a href="https://celestrak.org/" target="_blank" rel="noreferrer">
            CelesTrak
          </a>{' '}
          {text.download}
        </p>
      )}
      {sat && Date.now() - sat.epoch.getTime() > OLD_EPOCH_MS && <p className="warn">這組軌道根數已超過 3 天，預測的時刻與位置誤差可能較大。</p>}
      {text.warning !== null && (
        <p className="warn">
          {text.warning}{' '}
          <button onClick={() => catalog.load(true)} disabled={catalog.loading}>
            重試
          </button>{' '}
          <span className="muted">（與上次請求需間隔 1 分鐘）</span>
        </p>
      )}
    </>
  );
}
