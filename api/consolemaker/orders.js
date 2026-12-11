const database = '2760b10191ce80799f5fe13cd365ddad';

function extract(page) {
  const p = page.properties;
  const day = (key, edge = 'start') => p[key]?.date?.[edge]?.slice(0,10) || '';
  const relation = key => (p[key]?.relation || []).map(item => item.id);
  return {
    id: page.id,
    name: p['고객명'].title.map(t => t.plain_text).join(''),
    port: p.POE?.select?.name || '',
    cbm: p.CBM?.number,
    date: day('포장일'), last: day('포장일','end') || day('포장일'),
    start: day('컨작업일정'), end: day('컨작업일정','end'),
    due: day('서류마감'), etd: day('ETD'),
    lane: p['교체정보']?.select?.name || '',
    waiting: p['컨테이너/콘솔'].select.name === '콘솔대기',
    masters: relation('콘솔마스터/또는본짐'),
    houses: relation('콘솔하우스/또는추가짐'),
    incomplete: !!p['콘솔하우스/또는추가짐']?.has_more
  };
}

module.exports = async function orders(req,res) {
  res.set('Cache-Control','private, no-store');
  const authorization = req.get('Authorization') || '';
  if (!/^Bearer \S+$/.test(authorization)) return res.sendStatus(401);
  try {
    const auth = await fetch('https://backend-beta-lemon.vercel.app/verifyToken',{
      method:'POST', headers:{Authorization:authorization,'Content-Type':'application/json'}
    });
    if (!auth.ok || !(await auth.json()).success) return res.sendStatus(401);
    const token = process.env.NOTION_API_KEY || process.env.NOTION_TOKEN;
    if (!token) return res.sendStatus(503);
    const kind = equals => ({property:'컨테이너/콘솔',select:{equals}});
    const body = {
      page_size:100,
      filter:{or:[
        kind('CONSOLE'),
        {and:[kind('콘솔대기'),{property:'보관유무',status:{equals:'바로선적'}}]}
      ]}
    };
    if (req.query.cursor) body.start_cursor = String(req.query.cursor);
    const response = await fetch('https://api.notion.com/v1/databases/'+database+'/query',{
      method:'POST',body:JSON.stringify(body),
      headers:{Authorization:'Bearer '+token,'Notion-Version':'2022-06-28','Content-Type':'application/json'}
    });
    if (!response.ok) return res.sendStatus(response.status===429 ? 429 : 502);
    const data = await response.json();
    res.json({rows:data.results.map(extract).filter(r=>r.lane!=='타업체'),cursor:data.next_cursor});
  } catch {
    res.sendStatus(502);
  }
};
