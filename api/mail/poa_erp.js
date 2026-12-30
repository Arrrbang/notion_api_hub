'use strict';
// 최신 노션 ERP 엑셀에서 고객명을 검색하고 업무에 필요한 열만 반환합니다.
const axios = require('axios');
const XLSX = require('xlsx');
const DB = '4250b10191ce8086b13edbe8375c7463';
const API = 'https://api.notion.com/v1';
function headers(){const token=process.env.NOTION_API_KEY||process.env.NOTION_TOKEN;if(!token)throw Error('Notion token missing');return {Authorization:`Bearer ${token}`,'Notion-Version':'2022-06-28','Content-Type':'application/json'};}
const norm = s => String(s||'').normalize('NFKC').replace(/\s+/g,'').toLocaleLowerCase();
const HEADER_ROW = 6;
const REQUIRED_HEADERS = {customer:'Customer Name',company:'Company',destination:'F.Name',jobNo:'Job No.',workDate:'Work Date',email:'S.E-Mail',phone:'S.HP',address:'고객주소'};
function val(sheet,col,row){const cell=sheet[XLSX.utils.encode_cell({c:col,r:row-1})];if(!cell)return '';return String(cell.w ?? cell.v ?? '').trim();}
function headerColumns(sheet,range){
 const columns={};
 for(const [key,title] of Object.entries(REQUIRED_HEADERS)){
  const found=[];
  for(let c=range.s.c;c<=range.e.c;c++)if(norm(val(sheet,c,HEADER_ROW))===norm(title))found.push(c);
  if(found.length!==1)throw Object.assign(Error(found.length?`ERP 엑셀 6행의 제목이 중복됩니다: ${title}`:`ERP 엑셀 6행에서 필요한 제목을 찾을 수 없습니다: ${title}`),{status:422});
  columns[key]=found[0];
 }
 return columns;
}
function workDate(cell) {if(!cell)return ''; if(cell.v instanceof Date && !isNaN(cell.v))return `${cell.v.getFullYear()}-${String(cell.v.getMonth()+1).padStart(2,'0')}-${String(cell.v.getDate()).padStart(2,'0')}`; if(typeof cell.v==='number'){const d=XLSX.SSF.parse_date_code(cell.v);if(d)return `${d.y}-${String(d.m).padStart(2,'0')}-${String(d.d).padStart(2,'0')}`;}return String(cell.w??cell.v??'').trim();}
async function latest(){let cursor;do{const {data}=await axios.post(`${API}/databases/${DB}/query`,{page_size:100,sorts:[{timestamp:'last_edited_time',direction:'descending'}],...(cursor?{start_cursor:cursor}:{})},{headers:headers(),timeout:20000});for(const page of data.results||[]){const files=page.properties?.['ERP 파일']?.files||[];if(files.length){if(files.length!==1)throw Object.assign(Error('최신 ERP 행에는 파일을 하나만 첨부해 주세요.'),{status:422});return {page,file:files[0]};}}if(data.has_more&&!data.next_cursor)throw Error('Missing next cursor');cursor=data.has_more?data.next_cursor:null;}while(cursor);throw Object.assign(Error('ERP 파일이 첨부된 노션 행이 없습니다.'),{status:404});}
async function readLatest(){const {page,file}=await latest();if(file.type!=='file'||!file.file?.url)throw Object.assign(Error('노션에 직접 업로드한 ERP 파일을 사용해 주세요.'),{status:422});const host=new URL(file.file.url).hostname.toLowerCase();if(!/(^|\.)(notion\.so|notion\.site|notion-static\.com|amazonaws\.com)$/.test(host))throw Error('Unexpected file host');const r=await axios.get(file.file.url,{responseType:'arraybuffer',timeout:30000,maxContentLength:20*1024*1024,maxBodyLength:20*1024*1024});const workbook=XLSX.read(r.data,{type:'buffer',cellDates:true});const sheet=workbook.Sheets.Sheet1;if(!sheet||!sheet['!ref'])throw Object.assign(Error('ERP 엑셀의 Sheet1을 찾지 못했습니다.'),{status:422});const range=XLSX.utils.decode_range(sheet['!ref']);const columns=headerColumns(sheet,range);return {page,file,sheet,range,columns};}
module.exports=app=>app.get('/api/us-partner-mail/erp',async(req,res)=>{try{const name=String(req.query.name||'').trim();if(!name||name.length>100)return res.status(400).json({ok:false,error:'고객명을 입력해 주세요.'});const {page,file,sheet,range,columns}=await readLatest();const target=norm(name),matches=[];for(let r=HEADER_ROW+1;r<=range.e.r+1;r++){const customer=val(sheet,columns.customer,r);if(!norm(customer).includes(target))continue;matches.push({customer,company:val(sheet,columns.company,r),destination:val(sheet,columns.destination,r),jobNo:val(sheet,columns.jobNo,r),workDate:workDate(sheet[XLSX.utils.encode_cell({c:columns.workDate,r:r-1})]),email:val(sheet,columns.email,r),phone:val(sheet,columns.phone,r),address:val(sheet,columns.address,r)});if(matches.length>100)throw Object.assign(Error('일치하는 ERP 행이 너무 많습니다. 고객명을 확인해 주세요.'),{status:422});}res.set('Cache-Control','no-store');res.json({ok:true,fileName:file.name||'',editedAt:page.last_edited_time,matches});}catch(e){console.error('[poa erp]',e.response?.status||e.code||e.message);res.status(e.status||500).json({ok:false,error:e.status?e.message:'최신 ERP 파일을 읽지 못했습니다. 파일과 노션 연결 권한을 확인해 주세요.'});}});
