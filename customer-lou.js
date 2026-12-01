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
  const date=dateValue(year.length===2?2000+Number(year):Number(year),+month,+day);
  if(date)dates.push({date,index:match.index,end:match.index+match[0].length});
 };
 for(const m of line.matchAll(/\b(20\d{2}|2100)\s*[-/.]\s*(\d{1,2})\s*[-/.]\s*(\d{1,2})\b/g))add(m,m[1],m[2],m[3]);
 for(const m of line.matchAll(/\b(\d{1,2})\s*[-/.]\s*(\d{1,2})\s*[-/.]\s*(20\d{2}|2100|\d{2})\b/g))add(m,m[3],m[2],m[1]);
 const dayMonth=new RegExp('\\b(\\d{1,2})(?:st|nd|rd|th)?[\\s./-]*('+monthPattern+')[\\s,./-]*(20\\d{2}|2100|\\d{2})\\b','gi');
 for(const m of line.matchAll(dayMonth))add(m,m[3],monthByName.get(m[2].toLowerCase()),m[1]);
 const monthDay=new RegExp('\\b('+monthPattern+')[\\s./-]+(\\d{1,2})(?:st|nd|rd|th)?[\\s,./-]+(20\\d{2}|2100|\\d{2})\\b','gi');
 for(const m of line.matchAll(monthDay))add(m,m[3],monthByName.get(m[1].toLowerCase()),m[2]);
 return dates;
}
function timesIn(text){
 const times=[];
 for(const m of text.matchAll(/\b(\d{1,2})([:.])(\d{2})(?::\d{2})?(?:\s*(a\.?m\.?|p\.?m\.?|pagi|petang|tengah\s+hari|malam))?\b/gi)){
  let hour=+m[1];const minute=+m[3],period=(m[4]||'').toLowerCase().replace(/\./g,'');
  if(minute>59||hour>23||(m[2]==='.'&&!period)||period&&(hour===0||hour>12))continue;
  if(period)hour=hour%12+(/^(pm|petang|tengah|malam)/.test(period)?12:0);
  times.push(pad(hour)+':'+pad(minute));
 }
 return times;
}
const issue=/(?:\btarikh\s+(?:dan\s+masa\s+)?(?:terbit(?:an)?|diterbitkan|dikeluarkan|surat|lou)\b|\b(?:date\s+(?:and\s+time\s+)?of\s+issu(?:e|ance)|date\s+(?:issued|of\s+(?:the\s+)?lou)|(?:lou|letter|issu(?:e|ance|ed))\s+date|issued\s+(?:on|at)|dated\s+on)\b)/i;
const other=/\b(?:upload(?:ed)?|muat\s+naik|print(?:ed|ing)?|cetakan|timestamp|application|permohonan|approval|kelulusan|expir\w*|luput|valid(?:ity)?|tamat|birth|lahir|delivery|serahan|penerimaan|received|ref(?:erence)?|rujukan)\b/i;
const generic=/(?:^|[|;]|\s{2,})\s*(?:tarikh\s*\/\s*date|date\s*\/\s*tarikh|tarikh|date)\b(?=\s*[:=;|.-]|\s*$|\s+(?:\d|[a-z]{3,}\s+\d))/i;
const timeLabel=/^(?:masa(?:\s+terbit)?|time(?:\s+issued)?)\s*[:=;|.-]?\s*\d/i;
function readIssued(text,{latest}={}){
 const lines=String(text).normalize('NFKC').replace(/\p{Pd}/gu,'-').split(/[\r\n]+/).map(line=>line.trim()).filter(Boolean);
 const candidates=[];
 for(let i=0;i<lines.length;i++){
  const line=lines[i];
  const explicit=line.match(issue),label=explicit||line.match(generic);
  if(!label)continue;
  const before=line.slice(0,label.index);
  const preceding=before.trim().split(/\s+/).slice(-2);
  if(!explicit&&other.test(preceding.join(' '))&&!/[:=/\d]/.test(preceding.at(-1)))continue;
  const after=line.slice(label.index+label[0].length);
  // Other named date fields may share a line in PDF text or OCR output.
  let source=after.split(other,1)[0];
  const next=lines[i+1]||'';
  const nextIsValue=/^[:=;|.\s-]*(?:\d|[A-Za-z]{3,}\s+\d)/.test(next)&&!other.test(next)&&!issue.test(next);
  const usesNext=!datesIn(source).length&&!other.test(after)&&nextIsValue;
  if(usesNext)source+=' '+next;
  const following=lines[i+(usesNext?2:1)]||'';
  const nextTime=!other.test(following)&&timeLabel.test(following)?following:'';
  for(const match of datesIn(source)){
   const inline=source.slice(match.end);
   candidates.push({date:match.date,times:timesIn(inline+' '+nextTime),rank:explicit?2:1});
  }
 }
 const rank=Math.max(0,...candidates.map(x=>x.rank));
 const best=candidates.filter(x=>x.rank===rank);
 const dates=[...new Set(best.map(x=>x.date))];
 if(dates.length!==1)return {date:'',time:'',ambiguous:dates.length>1};
 if(latest&&dates[0]>latest)return {date:'',time:'',ambiguous:true};
 const times=[...new Set(best.flatMap(x=>x.times))];
 return {date:dates[0],time:times.length===1?times[0]:'',ambiguous:times.length>1};
}

const loads=new Map();
const cdn='https://cdn.jsdelivr.net/npm/';
const pdfBase='https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/';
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
const format=file=>String(file.name||file.original_name||'').split('.').pop().toLowerCase();
const supports=file=>/^(pdf|jpe?g|png|webp|hei[cf]|docx|xlsx?|txt)$/.test(format(file));
const pdfFile=file=>format(file)==='pdf';
async function openPdf(file){
 const pdfjs=await script(pdfBase+'pdf.min.js','pdfjsLib');
 pdfjs.GlobalWorkerOptions.workerSrc=pdfBase+'pdf.worker.min.js';
 const task=pdfjs.getDocument({data:new Uint8Array(await file.arrayBuffer()),isEvalSupported:false,enableXfa:false});
 try{return await task.promise;}catch(error){await task.destroy();throw error;}
}
async function renderPage(pdf,n,canvas,size){
 const page=await pdf.getPage(n);
 const base=page.getViewport({scale:1});
 const viewport=page.getViewport({scale:size/Math.max(base.width,base.height)});
 canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
 await page.render({canvasContext:canvas.getContext('2d'),viewport}).promise;
}
const conversions=new WeakMap();
function converted(file){
 if(!conversions.has(file))conversions.set(file,readSupportedFile(file).catch(error=>{conversions.delete(file);throw error;}));
 return conversions.get(file);
}
async function readSupportedFile(file){
 const ext=format(file);
 if(/^(jpe?g|png|webp)$/.test(ext))return {kind:'image',blob:file};
 if(/^hei[cf]$/.test(ext)){
  const convert=await script(cdn+'heic2any@0.0.4/dist/heic2any.min.js','heic2any');
  const result=await convert({blob:file,toType:'image/jpeg',quality:.96});
  return {kind:'image',blob:Array.isArray(result)?result[0]:result};
 }
 if(ext==='txt')return {kind:'text',text:await file.slice(0,512000).text()};
 if(ext==='docx'){
  const mammoth=await script(cdn+'mammoth@1.8.0/mammoth.browser.min.js','mammoth');
  const {value}=await mammoth.extractRawText({arrayBuffer:await file.arrayBuffer()});
  return {kind:'text',text:value.slice(0,200000)};
 }
 if(/^xlsx?$/.test(ext)){
  const xlsx=await script('https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js','XLSX');
  const book=xlsx.read(await file.arrayBuffer(),{sheetRows:500,cellFormula:false,cellHTML:false});
  const text=book.SheetNames.slice(0,8).map(name=>name+'\n'+xlsx.utils.sheet_to_csv(book.Sheets[name],{FS:'  ',blankrows:false})).join('\n\n');
  return {kind:'text',text:text.slice(0,200000)};
 }
 return {kind:'unsupported'};
}
async function preview(file){
 if(!pdfFile(file))return converted(file);
 const pdf=await openPdf(file);
 return {kind:'pdf',pages:pdf.numPages,render:(n,canvas)=>renderPage(pdf,n,canvas,1400),close:()=>pdf.destroy()};
}
async function withImage(blob,read){
 const url=URL.createObjectURL(blob),image=new Image();
 try{image.src=url;await image.decode();return await read(image);}
 finally{URL.revokeObjectURL(url);}
}
function ocrCanvas(image,{fraction=1,rotate=false,contrast=false}={}){
 const iw=image.naturalWidth||image.width,ih=image.naturalHeight||image.height;
 const height=Math.round(ih*fraction),scale=Math.min(2,1900/Math.max(iw,height));
 const width=Math.max(1,Math.round(iw*scale)),scaledHeight=Math.max(1,Math.round(height*scale));
 const canvas=document.createElement('canvas');
 canvas.width=rotate?scaledHeight:width;canvas.height=rotate?width:scaledHeight;
 const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
 if(rotate){ctx.translate(canvas.width,0);ctx.rotate(Math.PI/2);}
 if(contrast)ctx.filter='grayscale(1) contrast(1.6)';
 ctx.drawImage(image,0,0,iw,height,0,0,width,scaledHeight);
 return canvas;
}
async function detect(file,{latest,signal,deep=false}={}){
 const options={latest},check=()=>signal?.throwIfAborted();
 let worker;
 async function readImage(image,passes){
  let ambiguous=false;
  for(const [mode,settings] of passes){
   check();
   const canvas=ocrCanvas(image,settings);
   try{
    if(!worker){
     const tess=await script(cdn+'tesseract.js@5.1.1/dist/tesseract.min.js','Tesseract');
     check();worker=await tess.createWorker('eng',1,{logger:()=>{}});
    }
    check();await worker.setParameters({tessedit_pageseg_mode:mode});
    const result=await worker.recognize(canvas);
    const found=readIssued(result.data.text,options);
    if(found.date)return found;
    ambiguous ||= found.ambiguous;
   }finally{canvas.width=canvas.height=0;}
  }
  return {date:'',time:'',ambiguous};
 }
 const whole=['3',{}],header=['6',{fraction:.55,contrast:true}],sparse=['11',{contrast:true}],rotated=['11',{rotate:true,contrast:true}];
 try{
  if(!pdfFile(file)){
   const source=await converted(file);check();
   if(source.kind==='text')return readIssued(source.text,options);
   if(source.kind==='image')return await withImage(source.blob,image=>readImage(image,deep?[header,sparse,rotated,whole]:[whole,header,sparse]));
   return {date:'',time:'',ambiguous:false};
  }
  const pdf=await openPdf(file);
  try{
   const texts=[];
   for(let n=1;n<=Math.min(pdf.numPages,12);n++){
    check();
    const page=await pdf.getPage(n);
    const {items}=await page.getTextContent();
    texts.push(items.map(item=>item.str+(item.hasEOL?'\n':' ')).join(''));
   }
   const embedded=readIssued(texts.join('\n'),options);
   if(embedded.date||embedded.ambiguous)return embedded;
   let ambiguous=false;
   // Logos and selectable text do not rule out a scanned date in the same page.
   for(let n=1;n<=Math.min(pdf.numPages,deep?5:3);n++){
    check();
    const canvas=document.createElement('canvas');
    try{
     await renderPage(pdf,n,canvas,1800);
     const found=await readImage(canvas,n===1?(deep?[header,sparse,rotated,whole]:[whole,header,sparse]):[sparse]);
     if(found.date)return found;
     ambiguous ||= found.ambiguous;
    }finally{canvas.width=canvas.height=0;}
   }
   return {date:'',time:'',ambiguous};
  }finally{await pdf.destroy();}
 }finally{if(worker)await worker.terminate();}
}
const api={readIssued,supports,preview,detect};
if(typeof module==='object'&&module.exports)module.exports=api;
else root.FARIS_CUSTOMER_LOU=api;
})(typeof window==='object'?window:globalThis);
