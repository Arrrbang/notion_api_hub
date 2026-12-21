const XLSX = require('xlsx');

const months = 'JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC'.split(' ');
const pad = n => String(n).padStart(2, '0');
const clean = value => String(value ?? '').trim();
const lines = value => clean(value).split(/\n+/).map(clean).filter(Boolean);

function dateValue(value) {
  if (typeof value === 'number') {
    const d = XLSX.SSF.parse_date_code(value);
    return d && d.y >= 2000 ? `${d.y}-${pad(d.m)}-${pad(d.d)}${d.H || d.M ? `T${pad(d.H)}:${pad(d.M)}` : ''}` : '';
  }
  const text = clean(value);
  const iso = text.match(/\b(20\d{2})\s*[-/]\s*(\d{1,2})\s*[-/]\s*(\d{1,2})(?:[T\s]+(\d{1,2}):(\d{2}))?\b/);
  if (iso) return `${iso[1]}-${pad(iso[2])}-${pad(iso[3])}${iso[4] ? `T${pad(iso[4])}:${iso[5]}` : ''}`;
  const english = text.match(/\b(\d{1,2})[- ]([A-Z]{3})[- ](20\d{2})\b(?:,?\s+(\d{1,2}):(\d{2})\s*(AM|PM)?)?/i);
  if (!english) return '';
  const [, day, mon, year, hour, minute, meridiem] = english;
  const month = months.indexOf(mon.toUpperCase()) + 1;
  if (!month) return '';
  const hrs = meridiem ? Number(hour) % 12 + (meridiem.toUpperCase() === 'PM' ? 12 : 0) : hour;
  return `${year}-${pad(month)}-${pad(day)}${hour ? `T${pad(hrs)}:${minute}` : ''}`;
}

function portName(value) {
  return lines(value)[0]?.split(/\s+20\d{2}-\d{2}-\d{2}/)[0] || '';
}

function sailing(values) {
  const { departure, arrival, cutoff, transit, vessels, loading, discharge, transfers = [], route = [], genericCutoff } = values;
  const departureDate = dateValue(departure);
  const arrivalDate = dateValue(arrival);
  if (!departureDate || !arrivalDate || !vessels[0]) return null;
  return {
    departureDate, arrivalDate, docuCutOffTime: dateValue(cutoff),
    cutoffNote: dateValue(cutoff) ? '' : clean(cutoff),
    genericCutoff: dateValue(genericCutoff),
    totalTransitDay: clean(transit).match(/\d+/)?.[0] || '',
    loadingPortName: loading, dischargePortName: discharge,
    vessels: vessels.map((vesselName, i) => ({ vesselName, vesselSequence: i + 1, vesselLoop: route[i] || '', dischargePort: transfers[i] || '' })),
    transshipPortName: transfers.join(' → ')
  };
}

function ooclDate(value, reference, direction) {
  const match = clean(value).match(/^(\d{1,2}) ([a-z]{3}) \([a-z]{3}\)(?: (\d{2}):(\d{2}))?$/i);
  if (!match) return '';
  const [, day, monthName, hour, minute] = match;
  const month = months.indexOf(monthName.toUpperCase()) + 1;
  if (!month) return '';
  const year = Number(reference.slice(0, 4));
  const candidates = [year - 1, year, year + 1]
    .map(y => `${y}-${pad(month)}-${pad(day)}`)
    .filter(date => new Date(date).toISOString().slice(0, 10) === date);
  const target = Date.parse(reference.slice(0, 10));
  const date = candidates
    .filter(candidate => !direction || (Date.parse(candidate) - target) * direction >= 0)
    .sort((a, b) => Math.abs(Date.parse(a) - target) - Math.abs(Date.parse(b) - target))[0];
  return date && hour ? `${date}T${hour}:${minute}` : date || '';
}

function ooclRows(rows) {
  const heading = rows.flat().map(clean).find(value => /^Sailing from /i.test(value));
  const range = heading?.match(/Sailing from (\d{1,2}) ([a-z]+), (20\d{2})/i);
  const start = range && dateValue(`${range[1]} ${range[2].slice(0, 3)} ${range[3]}`);
  const header = rows.findIndex(row => row.includes('ETD at POL') && row.includes('Vessel Voyage'));
  if (!start || header < 0) return [];

  const column = name => rows[header].indexOf(name);
  const output = [];
  for (let i = header + 1; i + 1 < rows.length; i++) {
    const first = rows[i];
    const second = rows[i + 1];
    const si = clean(second[column('Cutoff')]).match(/^SI Cutoff:\s*(.*)$/i);
    if (!si || !/^CY Cutoff:/i.test(clean(first[column('Cutoff')]))) continue;
    const departure = ooclDate(first[column('ETD at POL')], start);
    if (!departure) continue;
    const arrival = ooclDate(second[column('Destination')], departure, 1);
    const transfer = clean(first[column('Transshipment Port')]);
    const vessels = [first[column('Vessel Voyage')], second[column('Vessel Voyage')]].map(clean);
    const item = sailing({
      departure,
      arrival,
      cutoff: ooclDate(si[1], departure, -1) || '미제공',
      transit: first[column('Est. Transit Time')],
      vessels: transfer && vessels[1] ? vessels : vessels.slice(0, 1),
      loading: clean(first[column('Origin')]),
      discharge: clean(first[column('Destination')]),
      transfers: transfer ? [transfer] : [],
      route: [first[column('Service')], second[column('Service')]].map(clean)
    });
    if (item) output.push(item);
    i++;
  }
  return output;
}

function spreadsheetRows(bytes, carrier) {
  const book = XLSX.read(bytes, { type: 'buffer' });
  const output = [];
  for (const sheet of Object.values(book.Sheets)) {
    const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', blankrows: false });
    if (carrier === 'OOCL') {
      output.push(...ooclRows(rows));
      continue;
    }
    const index = rows.findIndex(row => row.some(cell => ['부산 etd', 'vessel/voyage', 'voyage ref.'].includes(clean(cell).toLowerCase())));
    if (index < 0) continue;
    const headers = rows[index].map(cell => clean(cell).toLowerCase().replace(/\s+/g, ' '));
    for (const row of rows.slice(index + 1)) {
      const get = (...names) => {
        for (const name of names) {
          const column = headers.indexOf(name);
          if (column >= 0 && clean(row[column])) return row[column];
        }
        return '';
      };
      const departure = get('부산 etd', 'departure date', 'loading port', 'origin');
      const arrival = get('도착 eta', '함부르크 eta', 'arrival date', 'destination', 'discharging port');
      const cutoff = get('si cut-off', 'doc/vgm cut off');
      const item = sailing({
        departure, arrival,
        cutoff: headers.includes('doc/vgm cut off') ? clean(cutoff).split('/')[0] : cutoff,
        transit: get('소요일', 'transit time', 'est. transit time'),
        vessels: lines(get('vessel/voyage') || [get('선명','vessel name'), get('항차','voyage ref.')].filter(Boolean).join(' ')),
        loading: portName(get('origin')) || 'BUSAN',
        discharge: portName(get('destination')),
        transfers: lines(get('환적항 코드', 'transhipment port/etd')).map(portName),
        route: lines(get('service name', 'service'))
      });
      if (item) output.push(item);
    }
  }
  if (!output.length) throw new Error(`${carrier} Excel 형식에서 항차를 찾지 못했습니다.`);
  return output;
}

function coscoDirectRows(items, heading, ports) {
  const headers = items.filter(item => Math.abs(item.y - heading.y) < 2);
  const vesselHeader = headers.find(item => item.value === 'Vessel/Service/Voyage');
  const availableHeader = headers.find(item => item.value === 'Available');
  if (!vesselHeader || !availableHeader) return [];

  const body = items.filter(item => item.y < heading.y - 2);
  const voyageLeft = (vesselHeader.x + heading.x) / 2;
  const voyageRight = (heading.x + availableHeader.x) / 2;
  const voyage = body.filter(item => item.x >= voyageLeft && item.x < voyageRight)
    .sort((a, b) => b.y - a.y);
  const anchors = voyage.filter(item => /^\d{4}-\d{2}-\d{2}$/.test(item.value) &&
    body.some(other => other.x < voyageLeft && Math.abs(other.y - item.y) < 2 &&
      /^\d{4}-\d{2}-\d{2}$/.test(other.value)));

  return anchors.flatMap((anchor, index) => {
    const nextY = anchors[index + 1]?.y ?? -Infinity;
    const segment = voyage.filter(item => item.y <= anchor.y + 1 && item.y > nextY + 1);
    const dates = segment.filter(item => /^\d{4}-\d{2}-\d{2}$/.test(item.value));
    const timeAfter = item => segment[segment.indexOf(item) + 1]?.value.match(/^\d{2}:\d{2}/)?.[0] || '';
    const cutoff = body.find(item => item.x < voyageLeft && Math.abs(item.y - anchor.y) < 2 &&
      /^\d{4}-\d{2}-\d{2}$/.test(item.value));
    if (dates.length !== 2 || !cutoff || !segment.some(item => item.value === 'Direct')) return [];

    const cutoffTime = body.find(item => Math.abs(item.x - cutoff.x) < 2 && item.y < cutoff.y &&
      cutoff.y - item.y < 15 && /^\d{2}:\d{2}$/.test(item.value));
    const vessel = body.filter(item => item.x > cutoff.x + 2 && item.x < voyageLeft &&
      item.y <= anchor.y + 1 && item.y > nextY + 1).sort((a, b) => b.y - a.y)
      .map(item => item.value).join(' ');
    const [vesselName, service, voyageNumber] = vessel.split('/').map(clean);
    const row = sailing({
      departure: [dates[0].value, timeAfter(dates[0])].join(' '),
      arrival: [dates[1].value, timeAfter(dates[1])].join(' '),
      genericCutoff: [cutoff.value, cutoffTime?.value].filter(Boolean).join(' '),
      transit: segment.find(item => /^Transit \d+/i.test(item.value))?.value,
      vessels: [[vesselName, voyageNumber].filter(Boolean).join(' ')],
      loading: ports?.[1],
      discharge: ports?.[2],
      route: [service || '']
    });
    return row ? [row] : [];
  });
}

async function pdfRows(bytes, subscription) {
  const canvas = require('@napi-rs/canvas');
  globalThis.DOMMatrix ??= canvas.DOMMatrix;
  globalThis.ImageData ??= canvas.ImageData;
  globalThis.Path2D ??= canvas.Path2D;
  // Load the worker explicitly so Vercel includes it in the function bundle.
  globalThis.pdfjsWorker ??= await import('pdfjs-dist/legacy/build/pdf.worker.mjs');
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = getDocument({ data: new Uint8Array(bytes), isEvalSupported: false, useSystemFonts: true });
  const output = [];
  let legs = [];
  let directPorts;
  const flush = () => {
    if (!legs.length) return;
    const first = legs[0];
    const last = legs.at(-1);
    const row = sailing({
      departure: first.ETD, arrival: last.ETA, genericCutoff: first['Cut Off'],
      transit: last.Transit || first.Transit, vessels: legs.map(leg => [leg.Vessel, leg.Voyage].filter(Boolean).join(' ')),
      loading: first.POL, discharge: last.POD, transfers: legs.slice(0, -1).map(leg => leg.POD), route: legs.map(leg => leg.Service)
    });
    if (row) output.push(row);
    legs = [];
  };
  try {
    const pdf = await task.promise;
    if (subscription) {
      const { subscriptionRows } = require('./oocl-subscription');
      return await subscriptionRows(pdf, subscription.filename, subscription.snapshotDate, subscription.codes);
    }
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n);
      const items = (await page.getTextContent()).items.filter(i => i.str?.trim()).map(i => ({
        value: i.str.trim(), x: i.transform[4], y: i.transform[5]
      }));
      const directHeading = items.find(item => item.value === 'Voyage Info');
      if (directHeading) {
        directPorts ||= items.map(item => item.value.match(/^COSCO \| (.+?) → (.+?) \| DIRECT$/i)).find(Boolean);
        output.push(...coscoDirectRows(items, directHeading, directPorts));
        continue;
      }
      const top = items.find(i => i.value === 'ID' && items.some(j => j.value === 'ETA' && Math.abs(j.y - i.y) < 2));
      if (!top) continue;
      const columns = items.filter(i => Math.abs(i.y - top.y) < 2).sort((a,b) => a.x - b.x);
      const start = columns.find(i => i.value === 'POL');
      const following = columns[columns.indexOf(start) + 1];
      if (!start || !following) continue;
      const body = items.filter(i => i.y < top.y - 11 && i.y > 90);
      const anchors = body.filter(i => i.x >= start.x - 0.5 && i.x < following.x - 0.5).sort((a,b) => b.y - a.y);
      anchors.forEach((anchor, index) => {
        const upper = index ? (anchors[index - 1].y + anchor.y) / 2 : top.y - 11;
        const lower = index + 1 < anchors.length ? (anchor.y + anchors[index + 1].y) / 2 : anchor.y - 18;
        const leg = {};
        for (const item of body.filter(i => i.y < upper && i.y >= lower).sort((a,b) => b.y - a.y || a.x - b.x)) {
          const column = columns.findLast(i => i.x - 0.5 <= item.x)?.value;
          if (column) leg[column] = [leg[column], item.value].filter(Boolean).join(' ');
        }
        if (!dateValue(leg.ETD) || !dateValue(leg.ETA) || !leg.Vessel) return;
        if (/^\d+$/.test(leg.ID || '')) flush();
        if (legs.length || /^\d+$/.test(leg.ID || '')) legs.push(leg);
      });
    }
    flush();
    if (!output.length) throw new Error('PDF에서 읽을 수 있는 COSCO 항차 표를 찾지 못했습니다.');
    return output;
  } finally {
    await task.destroy();
  }
}

module.exports = { spreadsheetRows, pdfRows };
