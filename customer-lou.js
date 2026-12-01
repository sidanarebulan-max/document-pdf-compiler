(function(root){
'use strict';
const months=[
 'jan january januari','feb february februari','mar march mac','apr april','may mei','jun june','jul july julai',
 'aug august ogos ogo','sep sept september','oct october okt oktober','nov november','dec december dis disember'
];
const monthByName=new Map(months.flatMap((aliases,i)=>aliases.split(' ').map(alias=>[alias,i+1])));
const monthPattern=[...monthByName.keys()].sort((a,b)=>b.length-a.length).join('|');
const pad=n=>String(n).padStart(2,'0');
function dateValue(year,month,day){
 if(year<2000||year>2100)return '';
 const formatted=year+'-'+pad(month)+'-'+pad(day);
 const value=new Date(formatted+'T00:00:00Z');
 return Number.isFinite(+value)&&value.toISOString().slice(0,10)===formatted?formatted:'';
}
function datesIn(line){
 const dates=[];
 const add=(match,year,month,day)=>{
  const date=dateValue(+year,+month,+day);
  if(date)dates.push({date,index:match.index,end:match.index+match[0].length});
 };
 const yearDay=/\b(20\d{2}|2100)\s*[-/.]\s*(\d{1,2})\s*[-/.]\s*(\d{1,2})\b/g;
 for(const m of line.matchAll(yearDay))add(m,m[1],m[2],m[3]);
 const dayYear=/\b(\d{1,2})\s*[-/.]\s*(\d{1,2})\s*[-/.]\s*(20\d{2}|2100)\b/g;
 for(const m of line.matchAll(dayYear))add(m,m[3],m[2],m[1]);
 const dayMonth=new RegExp('\\b(\\d{1,2})(?:st|nd|rd|th)?[\\s./-]+('+monthPattern+')[\\s,./-]+(20\\d{2}|2100)\\b','gi');
 for(const m of line.matchAll(dayMonth))add(m,m[3],monthByName.get(m[2].toLowerCase()),m[1]);
 const monthDay=new RegExp('\\b('+monthPattern+')[\\s./-]+(\\d{1,2})(?:st|nd|rd|th)?[\\s,./-]+(20\\d{2}|2100)\\b','gi');
 for(const m of line.matchAll(monthDay))add(m,m[3],monthByName.get(m[1].toLowerCase()),m[2]);
 return dates;
}
function timesIn(text){
 const times=[];
 for(const m of text.matchAll(/\b\d{1,2}:\d{2}:\d{2}\b|\b\d{1,2}[:.]\d{2}(?:\s*(?:a\.?m\.?|p\.?m\.?|pagi|petang|tengah\s+hari|malam))?\b/gi)){
  const value=m[0].match(/^(\d{1,2})([:.])(\d{2})(?::\d{2})?\s*(.*)$/);
  if(!value)continue;
  let hour=+value[1];const minute=+value[3],period=value[4].toLowerCase().replace(/\./g,'');
  if(minute>59||hour>23||(value[2]==='.'&&!period)||period&&(hour===0||hour>12))continue;
  if(period)hour=hour%12+(/^(pm|petang|tengah|malam)/.test(period)?12:0);
  times.push(pad(hour)+':'+pad(minute));
 }
 return times;
}
const issue=/(?:\btarikh\s+(?:dan\s+masa\s+)?(?:terbit(?:an)?|diterbitkan|dikeluarkan|surat|lou)\b|\b(?:date\s+(?:and\s+time\s+)?of\s+issu(?:e|ance)|date\s+(?:issued|of\s+(?:the\s+)?lou)|(?:lou|letter)\s+date|issu(?:e|ance|ed)\s+(?:date|on|at)|dated\s+on)\b)/i;
const other=/\b(?:upload(?:ed)?|muat\s+naik|print(?:ed|ing)?|cetakan|timestamp|application|permohonan|approval|kelulusan|expir\w*|luput|valid(?:ity)?|tamat|birth|lahir|delivery|serahan|penerimaan|received)\b/i;
const generic=/^(?:tarikh\s*\/\s*date|date\s*\/\s*tarikh|tarikh|date)\b\s*[:=\u2013-]?/i;
function readIssued(text){
 const lines=String(text).normalize('NFKC').replace(/\p{Pd}/gu,'-').split(/[\r\n]+/).map(line=>line.trim()).filter(Boolean);
 const candidates=[];
 for(let i=0;i<lines.length;i++){
  const line=lines[i];
  const explicit=issue.test(line),plain=generic.test(line)&&!other.test(line);
  if(!explicit&&!plain)continue;
  // Keep dates under their own labels when a PDF extractor puts several fields on one line.
  const segment=explicit?line.slice(line.search(issue)):line;
  const hasOtherLabel=other.test(segment.replace(issue,''));
  let source=segment;
  if(!datesIn(source).length&&!hasOtherLabel&&lines[i+1]&&/^(?:\d{1,4}\b|[A-Za-z]+\s+\d{1,2}\b)/.test(lines[i+1]))source+=' '+lines[i+1];
  if(hasOtherLabel)continue;
  for(const match of datesIn(source)){
   const following=lines[i+1]||'';
   const nextTime=!other.test(following)&&/^(?:masa(?:\s+terbit)?|time(?:\s+issued)?)\s*[:=\u2013-]?\s*\d/i.test(following)?following:'';
   const inline=source.slice(0,match.index)+' '+source.slice(match.end);
   candidates.push({date:match.date,times:timesIn(inline+' '+nextTime),rank:explicit?2:1});
  }
 }
 const rank=Math.max(0,...candidates.map(x=>x.rank));
 const best=candidates.filter(x=>x.rank===rank);
 const dates=[...new Set(best.map(x=>x.date))];
 if(dates.length!==1)return {date:'',time:'',ambiguous:dates.length>1};
 const times=[...new Set(best.flatMap(x=>x.times))];
 return {date:dates[0],time:times.length===1?times[0]:'',ambiguous:times.length>1};
}
const loads=new Map();
function script(url,global){
 if(root[global])return Promise.resolve(root[global]);
 if(!loads.has(global))loads.set(global,new Promise((resolve,reject)=>{
  const element=document.createElement('script');element.src=url;
  element.onload=()=>{if(root[global])resolve(root[global]);else reject(Error('Pembaca dokumen belum tersedia.'));};
  element.onerror=()=>reject(Error('Pembaca dokumen belum tersedia.'));
  document.head.append(element);
 }).catch(error=>{loads.delete(global);throw error;}));
 return loads.get(global);
}
async function ocr(image){
 const tess=await script('https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js','Tesseract');
 const result=await tess.recognize(image,'eng',{logger:()=>{}});
 return result.data.text;
}
function isPdf(file){return file.type==='application/pdf'||/\.pdf$/i.test(file.name);}
async function detect(file){
 if(!isPdf(file))return readIssued(await ocr(file));
 const base='https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/';
 const pdfjs=await script(base+'pdf.min.js','pdfjsLib');
 pdfjs.GlobalWorkerOptions.workerSrc=base+'pdf.worker.min.js';
 const pdf=await pdfjs.getDocument({data:new Uint8Array(await file.arrayBuffer())}).promise;
 try{
  const scans=[],texts=[];
  for(let n=1;n<=Math.min(pdf.numPages,5);n++){
   const page=await pdf.getPage(n);
   const {items}=await page.getTextContent();
   const words=items.map(item=>item.str+(item.hasEOL?'\n':' ')).join('');
   if(words.trim().length<25&&scans.length<3)scans.push(page);
   else texts.push(words);
  }
  for(const page of scans){
   const base=page.getViewport({scale:1}),viewport=page.getViewport({scale:1800/Math.max(base.width,base.height)});
   const canvas=document.createElement('canvas');canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
   try{await page.render({canvasContext:canvas.getContext('2d'),viewport}).promise;texts.push(await ocr(canvas));}
   finally{canvas.width=canvas.height=0;}
  }
  return readIssued(texts.join('\n'));
 }finally{await pdf.destroy();}
}
const api={readIssued,detect};
if(typeof module==='object'&&module.exports)module.exports=api;
else root.FARIS_CUSTOMER_LOU=api;
})(typeof window==='object'?window:globalThis);
