'use strict';
const splitCodes = value => [...new Set(String(value || '').split(',').map(v => v.trim()).filter(Boolean))];
const baseCode = value => String(value || '').trim().replace(/^\((?:BUS|INC)\)\s*/i, '').toUpperCase();
function readPort(properties = {}) {
  const raw = (properties['PORT CODE']?.rich_text || []).map(x => x.plain_text ?? x.text?.content ?? '').join('');
  const originalCodes = splitCodes(raw);
  const codes = [...new Set(originalCodes.map(baseCode).filter(Boolean))];
  const polProperty = properties.POL;
  const pols = [...new Set((polProperty?.multi_select || (polProperty?.select ? [polProperty.select] : [])).map(x => String(x.name || '').trim().toUpperCase()).filter(x => ['BUS','INC'].includes(x)))];
  const rateCodes = pols.flatMap(pol => codes.map(code => `(${pol})${code}`));
  return { baseCodes: codes, pols, rateCodes, rawCode: raw };
}
// 타리프의 USATL은 USATL(VIA LA)에도 대응합니다. 원본 코드는 운임 조회에 그대로 사용합니다.
const comparable = value => baseCode(value).replace(/\s+/g, '');
const matchesPoe = (codes, poe) => {
  const target = comparable(poe);
  return !!target && codes.some(code => comparable(code).includes(target));
};
// 운임조회와 부킹메일에서는 도착지비용 전용 항구를 제외합니다.
const destinationOnly = page => page.properties?.['도착지비용']?.checkbox === true;
function ratePorts(pages) {
  return pages.filter(page => !destinationOnly(page));
}
module.exports = { splitCodes, baseCode, readPort, matchesPoe, destinationOnly, ratePorts };
