import { describe, expect, it } from 'vitest';
import { satelliteStatusText } from './SatelliteStatus';

// 2026/12/11（五）14:45 and 17:50 in Taiwan (UTC+8).
const fetchedAt = Date.UTC(2026, 11, 11, 6, 45);
const errorAt = Date.UTC(2026, 11, 11, 9, 50);
const iss = { label: '國際太空站（ISS）', epoch: new Date(Date.UTC(2026, 11, 10, 20, 0)) };
const sats = new Array(156);

describe('satelliteStatusText', () => {
  it('after a download without a later failure, names the download time and when a reload downloads again', () => {
    const t = satelliteStatusText({ sats, fetchedAt, error: null, errorAt: null }, null);
    expect(t.download).toBe(
      '目視衛星群組 156 顆，下載於 2026/12/11（五）14:45；CelesTrak 每 2 小時才更新一次，2026/12/11（五）16:45 之後重新整理頁面才會重新下載。',
    );
    expect(t.warning).toBeNull();
    expect(satelliteStatusText({ sats, fetchedAt, error: null, errorAt: null }, iss).download).toBe(
      '目視衛星群組 156 顆，下載於 2026/12/11（五）14:45；CelesTrak 每 2 小時才更新一次，2026/12/11（五）16:45 之後重新整理頁面才會重新下載；國際太空站（ISS）的軌道根數時間 2026/12/11（五）04:00。',
    );
  });

  it('when an update failed after the download, keeps only the download time and says when it is tried again', () => {
    const t = satelliteStatusText({ sats, fetchedAt, error: '無法連線到 CelesTrak', errorAt }, iss);
    expect(t.download).toBe('目視衛星群組 156 顆，下載於 2026/12/11（五）14:45；國際太空站（ISS）的軌道根數時間 2026/12/11（五）04:00。');
    expect(t.warning).toBe(
      '無法取得衛星軌道資料（無法連線到 CelesTrak，2026/12/11（五）17:50）。目前沿用上次下載的資料。CelesTrak 會封鎖一再失敗的請求，所以 2026/12/11（五）19:50 之後重新整理頁面才會再試；也可以按「重試」。',
    );
    expect(satelliteStatusText({ sats, fetchedAt, error: '無法連線到 CelesTrak', errorAt }, null).download).toBe(
      '目視衛星群組 156 顆，下載於 2026/12/11（五）14:45。',
    );
  });

  it('with no data at all, shows only the failure and when it is tried again', () => {
    const t = satelliteStatusText({ sats: [], fetchedAt: null, error: 'CelesTrak 回應 HTTP 403', errorAt }, null);
    expect(t.download).toBeNull();
    expect(t.warning).toBe(
      '無法取得衛星軌道資料（CelesTrak 回應 HTTP 403，2026/12/11（五）17:50）。CelesTrak 會封鎖一再失敗的請求，所以 2026/12/11（五）19:50 之後重新整理頁面才會再試；也可以按「重試」。',
    );
  });
});
