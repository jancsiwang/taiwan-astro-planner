// CelesTrak GP data in CSV: a header line with the OMM keywords, then one line per satellite. Each line becomes
// the record CelesTrak's JSON format gives, so parseOmmList validates both and cached JSON data stays usable.
// Keywords: https://celestrak.org/NORAD/documentation/gp-data-formats.php (read 20261223).
import { NUMERIC_FIELDS } from './orbit';

/** Columns that are numbers in the JSON format; the last three are not needed for the orbit. */
const NUMBER_COLUMNS: ReadonlySet<string> = new Set([...NUMERIC_FIELDS, 'EPHEMERIS_TYPE', 'ELEMENT_SET_NO', 'REV_AT_EPOCH']);
const REQUIRED_COLUMNS = ['OBJECT_NAME', 'OBJECT_ID', 'EPOCH', ...NUMERIC_FIELDS];
/** Decimal numbers as CelesTrak writes them: 51.6298, .0007239, -.13536E-3. */
const DECIMAL = /^[+-]?(\d+\.?\d*|\.\d+)(E[+-]?\d+)?$/i;

/** The fields of one line; a field may be "quoted", with "" for a quote. Null when a quoted field does not end. */
function splitLine(line: string): string[] | null {
  const field = /(?:"((?:[^"]|"")*)"|(?!")([^,]*))(,|$)/y;
  const out: string[] = [];
  for (;;) {
    const m = field.exec(line);
    if (!m) return null;
    out.push(m[1] !== undefined ? m[1].replaceAll('""', '"') : m[2]);
    if (!m[3]) return out;
  }
}

/**
 * One record per data line, or null when the text is not GP CSV (an error message, HTML, missing columns).
 * A line with the wrong number of fields becomes null and a bad number stays text: parseOmmList rejects both.
 */
export function parseGpCsv(text: string): unknown[] | null {
  const [first, ...lines] = text.split(/\r?\n/).filter((l) => l !== '');
  const header = first === undefined ? null : splitLine(first);
  if (!header || new Set(header).size !== header.length || !REQUIRED_COLUMNS.every((c) => header.includes(c))) return null;
  return lines.map((line) => {
    const values = splitLine(line);
    if (!values || values.length !== header.length) return null;
    return Object.fromEntries(header.map((c, i) => [c, NUMBER_COLUMNS.has(c) && DECIMAL.test(values[i]) ? Number(values[i]) : values[i]]));
  });
}
