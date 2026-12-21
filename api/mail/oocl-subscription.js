const sections = {
  'OUT_EUR_KOR_EUROPE.PDF': {
    Algeciras: 'ESALG', Southampton: 'GBSOU', Dunkerque: 'FRDKK', Hamburg: 'DEHAM',
    Rotterdam: 'NLRTM', Zeebrugge: 'BEZEE', 'Le Havre': 'FRLEH', Malta: 'MTMAR',
    Valencia: 'ESVLC', Barcelona: 'ESBCN', 'Fos Sur Mer': 'FRFOS', Genoa: 'ITGOA',
    Beirut: 'LBBEY', 'Istanbul-Izmit': 'TRIZT', Constanza: 'ROCND', Odessa: 'UAODS',
    Mersin: 'TRMER', Trieste: 'ITTRS', Rijeka: 'HRRJK', Venice: 'ITVCE', Koper: 'SIKOP'
  },
  'OUT_NAM_KOR_NORTHAMERICA.PDF': {
    'Long Beach': 'USLGB', Seattle: 'USSEA', Vancouver: 'CAVAN', Savannah: 'USSAV',
    Charleston: 'USCHS', 'New York': 'USNYC', Houston: 'USHOU', Mobile: 'USMOB',
    Miami: 'USMIA', Jacksonville: 'USJAX', Norfolk: 'USORF'
  },
  'OUT_AUS_KOR_AUSTRALIA.PDF': { Melbourne: 'AUMEL', Sydney: 'AUSYD', Brisbane: 'AUBNE' }
};

const normalized = value => value.trim().replace(/\s+/g, ' ').toUpperCase();
const monthNames = 'JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC'.split(' ');
const dateCell = /^(\d{1,2})-([A-Z]{3})$/i;
const dayMs = 86_400_000;

function dateNear(value, reference, position) {
  const parts = value?.match(dateCell);
  if (!parts) return '';
  const month = monthNames.indexOf(parts[2].toUpperCase());
  if (month === -1) return '';
  const year = new Date(reference).getUTCFullYear();
  const day = Number(parts[1]);
  const dates = [year - 1, year, year + 1].map(y => Date.UTC(y, month, day))
    .filter(date => new Date(date).getUTCMonth() === month &&
      (!position || (date - reference) * position >= 0));
  dates.sort((a, b) => Math.abs(a - reference) - Math.abs(b - reference));
  return dates.length ? new Date(dates[0]).toISOString().slice(0, 10) : '';
}

function subscriptionPorts(filename) {
  return sections[normalized(filename || '')];
}

async function subscriptionRows(pdf, filename, snapshotDate, codes) {
  const ports = subscriptionPorts(filename);
  const reference = Date.parse(snapshotDate?.slice(0, 10));
  if (!ports || !Number.isFinite(reference)) throw new Error('OOCL 구독 PDF의 파일명 또는 조회일을 확인하세요.');
  const portLookup = new Map(Object.entries(ports).map(([name, code]) => [normalized(name), code]));
  const schedules = [];
  let layout;
  let sawTable = false;
  for (let number = 1; number <= pdf.numPages; number++) {
    const page = await pdf.getPage(number);
    const viewport = page.getViewport({ scale: 1 });
    const items = (await page.getTextContent()).items.filter(item => item.str?.trim()).map(item => {
      const [left, y] = viewport.convertToViewportPoint(...item.transform.slice(4));
      return { value: item.str.trim(), x: left + item.width / 2, y };
    }).sort((a, b) => a.y - b.y);
    for (const item of items) {
      if (item.value === '(ETD)') {
        const near = items.filter(cell => Math.abs(cell.y - item.y) < 17);
        const origin = near.find(cell => /^Pusan$/i.test(cell.value) && cell.x < item.x);
        const voyage = near.find(cell => cell.value === 'VOY');
        const cy = near.find(cell => cell.value === 'CY');
        const destinations = near.filter(cell => cell.x > item.x + 12 && portLookup.has(normalized(cell.value)))
          .map(cell => ({ ...cell, poe: portLookup.get(normalized(cell.value)) }));
        layout = origin && voyage && cy ? { etd: item, voyage, cy, destinations } : null;
        sawTable ||= !!layout;
      }
      const service = item.value.match(/^([A-Z0-9]+)-[A-Z0-9]+-[A-Z0-9]+\s*[A-Z]$/i)?.[1];
      if (!layout || !service) continue;
      const line = items.filter(cell => Math.abs(cell.y - item.y) < 1.6).sort((a, b) => a.x - b.x);
      const cellAt = (column, pattern) => line.find(cell => Math.abs(cell.x - column.x) < 9 && pattern.test(cell.value));
      const etd = dateNear(cellAt(layout.etd, dateCell)?.value, reference);
      const voyage = cellAt(layout.voyage, /^[A-Z0-9]+$/i);
      const vessel = line.filter(cell => cell.x < layout.voyage.x - 12).map(cell => cell.value).join(' ');
      if (!etd || !voyage || !vessel) continue;
      const departure = Date.parse(etd);
      const cy = dateNear(cellAt(layout.cy, dateCell)?.value, departure, -1);
      for (const port of layout.destinations) {
        if (!codes.includes(port.poe)) continue;
        const eta = dateNear(cellAt(port, dateCell)?.value, departure, 1);
        const transit = (Date.parse(eta) - departure) / dayMs;
        if (!eta || transit > 180) continue;
        schedules.push({
          poe: port.poe, departureDate: etd, arrivalDate: eta,
          docuCutOffTime: '', cutoffNote: '미제공', routeUnknown: true,
          genericCutoff: cy && departure - Date.parse(cy) <= 21 * dayMs ? cy : '',
          totalTransitDay: String(transit), loadingPortName: 'BUSAN', dischargePortName: port.value,
          vessels: [{ vesselName: vessel, voyageNumber: voyage.value, vesselSequence: 1, vesselLoop: service }]
        });
      }
    }
  }
  if (!sawTable) throw new Error('OOCL 구독 PDF의 항차 표를 찾지 못했습니다.');
  return schedules;
}

module.exports = { subscriptionPorts, subscriptionRows };
