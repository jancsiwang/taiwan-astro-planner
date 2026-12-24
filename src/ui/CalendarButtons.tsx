// .ics buttons for result lists: one per row, and one for the whole list.
import { calendarFile, distinctItems, downloadText, MAX_EXPORT, type CalendarItem, type CalendarPlace } from './calendar';

const ICS_TYPE = 'text/calendar;charset=utf-8';

/** Where exported events are seen, and the plan link for a time. */
export interface CalendarTarget {
  place: CalendarPlace;
  linkAt: (t: Date) => string | null;
}

function save(items: CalendarItem[], to: CalendarTarget, label: string) {
  const f = calendarFile(items, to.place, to.linkAt, label, new Date());
  downloadText(f.name, f.text, ICS_TYPE);
}

export function CalendarButton(props: { item: CalendarItem; to: CalendarTarget }) {
  return (
    <button className="small" title="下載這個事件的 .ics 行事曆檔" onClick={() => save([props.item], props.to, props.item.summary)}>
      行事曆
    </button>
  );
}

export function ExportAllButton(props: { items: CalendarItem[]; to: CalendarTarget; label: string }) {
  const n = distinctItems(props.items).length;
  const over = n > MAX_EXPORT;
  return (
    <p className="small-text">
      <button className="small" disabled={over} onClick={() => save(props.items, props.to, props.label)}>
        全部匯出行事曆（{n} 筆）
      </button>
      {over && <span className="warn"> 超過 {MAX_EXPORT} 筆，請縮短期間後再匯出</span>}
    </p>
  );
}
