// "使用我的位置": one browser geolocation request, only when the user presses the button.
import type { LatLon } from '../core/types';

export const GEOLOCATION_TIMEOUT_MS = 15_000;
/** A position fix up to this old is accepted from the browser's cache, ms. */
const GEOLOCATION_MAX_AGE_MS = 60_000;

export function geolocationErrorText(code: number): string {
  switch (code) {
    case 1:
      return '已拒絕定位權限：請在瀏覽器網址列的網站設定中允許位置存取，或改用搜尋、點地圖設定拍攝點。';
    case 2:
      return '無法取得目前位置（裝置沒有定位訊號或定位服務關閉）。';
    case 3:
      return `定位逾時（${GEOLOCATION_TIMEOUT_MS / 1000} s 內沒有結果），請再試一次。`;
    default:
      return '定位失敗，請改用搜尋或點地圖設定拍攝點。';
  }
}

export function validFix(lat: number, lon: number, accuracyM: number): boolean {
  return Number.isFinite(lat) && Number.isFinite(lon) && Number.isFinite(accuracyM) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && accuracyM >= 0;
}

export type LocateResult = { ok: true; pos: LatLon; accuracyM: number } | { ok: false; message: string };

export function locate(): Promise<LocateResult> {
  return new Promise((resolve) => {
    if (!('geolocation' in navigator)) {
      resolve({ ok: false, message: '這個瀏覽器不支援定位。' });
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (p) => {
        const { latitude, longitude, accuracy } = p.coords;
        resolve(validFix(latitude, longitude, accuracy) ? { ok: true, pos: { lat: latitude, lon: longitude }, accuracyM: accuracy } : { ok: false, message: '定位結果不合理，未使用。' });
      },
      (e) => resolve({ ok: false, message: geolocationErrorText(e.code) }),
      { enableHighAccuracy: true, timeout: GEOLOCATION_TIMEOUT_MS, maximumAge: GEOLOCATION_MAX_AGE_MS },
    );
  });
}
