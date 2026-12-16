const axios = require('axios');
const { readPort } = require('../shared/ports');
const { spreadsheetRows, pdfRows } = require('./schedule-files');

const scheduleSource = '4370b101-91ce-8061-a24f-000bbcc2ec70';
const portSource = '36e0b101-91ce-80a3-8c4d-000b97c8b2a4';
const api = 'https://api.notion.com/v1';
const aliases = { USLAX: 'USLGB', USCHI: 'USCHI(VIA LA)' };
const origins = { KRPUS: ['BUSAN', 'PUSAN', 'KRPUS'], KRINC: ['INCHEON', 'INCHON', 'KRINC'] };

function options() {
  const token = process.env.NOTION_API_KEY || process.env.NOTION_TOKEN;
  if (!token) throw new Error('Notion API token is missing');
  return {
    headers: { Authorization: `Bearer ${token}`, 'Notion-Version': '2026-03-11' },
    timeout: 12000
  };
}

async function querySchedules(codes) {
  const pages = [];
  const predicates = codes.map(code => ({ property: 'POE', select: { equals: code } }));
  let cursor;
  do {
    const response = await axios.post(`${api}/data_sources/${scheduleSource}/query`, {
      filter: predicates.length === 1 ? predicates[0] : { or: predicates },
      sorts: [{ property: '조회일', direction: 'descending' }, { timestamp: 'created_time', direction: 'descending' }],
      page_size: 100,
      ...(cursor ? { start_cursor: cursor } : {})
    }, options());
    pages.push(...response.data.results);
    cursor = response.data.has_more ? response.data.next_cursor : null;
  } while (cursor);
  return pages;
}

function earliestOoclConnections(schedules) {
  const winners = [];
  const indexes = new Map();

  for (const schedule of schedules) {
    const firstVessel = schedule.vessels?.[0]?.vesselName;
    if (schedule.carrier !== 'OOCL' || !firstVessel) {
      winners.push(schedule);
      continue;
    }

    const connection = [firstVessel, schedule.transshipPortName || '']
      .map(value => value.trim().replace(/\s+/g, ' ').toUpperCase());
    const key = JSON.stringify([schedule.poe, ...connection]);
    const index = indexes.get(key);
    if (index === undefined) {
      indexes.set(key, winners.length);
      winners.push(schedule);
    } else if (schedule.arrivalDate < winners[index].arrivalDate) {
      winners[index] = schedule;
    }
  }

  return winners;
}

module.exports = function registerBookingSchedules(app) {
  app.get('/api/mail/booking/carrier-schedules', async (req, res) => {
    const { portId, from, startDate } = req.query;
    if (typeof portId !== 'string' || !/^[0-9a-f-]{32,36}$/i.test(portId) ||
        typeof from !== 'string' || !Object.hasOwn(origins, from) ||
        typeof startDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(startDate)) {
      return res.status(400).json({ ok: false, error: 'POE, POL 또는 기준일을 확인하세요.' });
    }
    try {
      const { data: port } = await axios.get(`${api}/pages/${portId}`, options());
      if (port.parent?.data_source_id?.replaceAll('-', '') !== portSource.replaceAll('-', '')) {
        return res.status(400).json({ ok: false, error: '항구 코드 DB의 항구를 선택하세요.' });
      }
      const codes = [...new Set(readPort(port.properties).baseCodes.map(code => aliases[code] || code))];
      if (!codes.length) return res.json({ ok: true, schedules: [], issues: [] });

      const latest = new Map();
      for (const page of await querySchedules(codes)) {
        const p = page.properties;
        const carrier = p['선사']?.select?.name;
        const poe = p.POE?.select?.name;
        const pol = p['출발항']?.select?.name?.toUpperCase();
        const files = p['파일과 미디어']?.files || [];
        const key = JSON.stringify([carrier, poe]);
        if (carrier && origins[from].includes(pol) && files.length && !latest.has(key)) {
          latest.set(key, {
            carrier, poe, files, sourceUrl: page.url, snapshotDate: p['조회일']?.date?.start || '',
            destinationName: p['제목']?.title?.map(x => x.plain_text).join('').split('→').at(-1)?.split('|')[0].trim()
          });
        }
      }

      const downloads = [...latest.values()].flatMap(entry => entry.files.map(file => ({ entry, file })));
      const schedules = [];
      const issues = [];
      for (let offset = 0; offset < downloads.length; offset += 3) {
        const batch = downloads.slice(offset, offset + 3);
        const results = await Promise.allSettled(batch.map(async ({ entry, file }) => {
          const url = file.type === 'file' && file.file?.url;
          const extension = file.name?.match(/\.(xlsx|xls|pdf)$/i)?.[1]?.toLowerCase();
          if (!url || !extension || new URL(url).protocol !== 'https:') throw new Error('Unsupported attachment');
          let data;
          try {
            ({ data } = await axios.get(url, {
              responseType: 'arraybuffer', timeout: 10000, maxContentLength: 20 * 1024 * 1024, maxRedirects: 0
            }));
          } catch (error) {
            console.warn('Carrier attachment download failed', entry.carrier, entry.poe,
              error.response?.status || error.code || error.name);
            throw error;
          }
          const bytes = Buffer.from(data);
          let rows;
          try {
            rows = extension === 'pdf' ? await pdfRows(bytes) : spreadsheetRows(bytes, entry.carrier);
          } catch (error) {
            console.warn('Carrier attachment parse failed', entry.carrier, entry.poe, extension,
              error.code || error.name, extension === 'pdf' ? error.message : '');
            throw error;
          }
          return rows.filter(row => row.departureDate.slice(0, 10) >= startDate &&
            (!row.docuCutOffTime || row.docuCutOffTime.slice(0, 10) >= startDate))
            .map(row => ({ ...row, dischargePortName: row.dischargePortName || entry.destinationName || entry.poe,
              carrier: entry.carrier, poe: entry.poe, sourceUrl: entry.sourceUrl, snapshotDate: entry.snapshotDate }));
        }));
        results.forEach((result, i) => {
          if (result.status === 'fulfilled') schedules.push(...result.value);
          else {
            const { entry, file } = batch[i];
            issues.push({ carrier: entry.carrier, filename: file.name, sourceUrl: entry.sourceUrl });
          }
        });
      }
      return res.json({ ok: true, codes, schedules: earliestOoclConnections(schedules), issues });
    } catch (error) {
      console.warn('Carrier schedule lookup failed', error.response?.status || error.code || error.name);
      return res.status(502).json({ ok: false, error: '노션 선사 스케줄 조회에 실패했습니다. DB 연결 권한을 확인하세요.' });
    }
  });
};
