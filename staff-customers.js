(()=>{
'use strict';
const ROOT='https://qagsczjxzshjxmmxvkbq.supabase.co/functions/v1/',SESSION='faris_lead_hub_session_v2';
const $=id=>document.getElementById(id),esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const STATUSES={new:'Lead baharu',contacted:'Dihubungi',interested:'Berminat',documents:'Mengumpul dokumen',documents_received:'Dokumen diterima',bank_submitted:'Permohonan bank',approved:'Loan Lulus – Tunggu Delivery',delivery:'Persiapan Delivery',delivered:'Dah Delivery',on_hold:'Tangguh',cancelled:'Tidak diteruskan'};
const BANKS={draft:'Belum dihantar',submitted:'Dihantar ke bank',review:'Dalam semakan',documents:'Bank minta dokumen',approved:'Diluluskan',rejected:'Ditolak',cancelled:'Dibatalkan'};
const PARTIES={HIRER:'Pemohon',GUARANTOR:'Penjamin',REBATE:'COP Rebate',TRADEIN:'Trade In'},CATS={AUTO:'Semak kategori',VSO:'VSO',IC:'Kad pengenalan',LESEN:'Lesen',PAYSLIP:'Slip gaji',BANK:'Penyata bank',OTHER:'Lain-lain',IC_FRONT:'IC hadapan',IC_BACK:'IC belakang',SURAT_KERJA:'Surat kerja',SIJIL_LAHIR:'Sijil lahir',SIJIL_NIKAH:'Sijil nikah',EAUTO:'E-Auto',GERAN:'Geran kereta'};
const WA={new:'Belum diambil',claimed:'Sudah diambil',contacted:'Dihubungi',follow_up:'Follow-up',interested:'Berminat',booked:'Booking',not_interested:'Tidak berminat'};
const when=v=>v?new Date(v).toLocaleString('ms-MY',{timeZone:'Asia/Kuala_Lumpur',day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'}):'—';
const day=v=>v?new Date(v.slice(0,10)+'T12:00:00+08:00').toLocaleDateString('ms-MY',{timeZone:'Asia/Kuala_Lumpur',day:'numeric',month:'short',year:'numeric'}):'Belum ditetapkan';
const money=v=>v===null||v===undefined||v===''?'—':'RM '+Number(v).toLocaleString('ms-MY',{minimumFractionDigits:2,maximumFractionDigits:2});
let user=null,epoch=0,listing=0,opening=0,rows=[],next=null,customer=null,tab='summary',selected=new Set(),busy=false,dirty=false,editRevision=0,editStamp='';
let sharedFlow=null;
const catalogue=window.FARIS_CUSTOMER_CATALOGUE;
const sharedProfileFields={cpName:'customer_name',cpModel:'model',cpVariant:'variant',cpColour:'colour'};
function mountSharedProfile(){
 const details=$('customerSharedDetails'), finance=$('customerSharedFinance');
 const financeFields=[
  ['selling_price','Harga jualan (RM)'],['otr_price','Harga OTR (RM)'],['insurance_amount','Insurans (RM)'],
  ['rebate_amount','Rebat (RM)'],['deposit','Deposit (RM)'],['loan_amount','Jumlah loan dipohon (RM)']
 ];
 function add(host,key,label,type='text',max=300){
  const wrap=document.createElement('label');wrap.textContent=label;
  const field=document.createElement(max===2000?'textarea':'input');field.id='shared_'+key;
  if(field.tagName==='INPUT')field.type=type;
  if(type==='number'){field.min='0';field.max='100000000';field.step='0.01'}else field.maxLength=max;
  wrap.append(field);host.append(wrap);sharedProfileFields[field.id]=key;
 }
 for(const [key,label] of financeFields)add(finance,key,label,'number');
 add(finance,'loan_term','Tempoh pinjaman (tahun)');
 add(finance,'vehicle_year','Tahun kenderaan','text',4);
 for(const f of window.FARIS_APPLICATION_CORE.fields){
  if(['applicant_name','applicant_phone','financing_model','financing_color','financing_term'].includes(f.id))continue;
  const label=f.label.replace(/\s*:\s*$/,'');
  const prefix={employment:'Kerja',spouse:'Pasangan',reference:'Rujukan'}[f.section];
  add(details,f.id,prefix ? prefix+' · '+label : label,'text',/address|scope/.test(f.id)?2000:300);
 }
 for(const [key,label,max] of [
  ['guarantor_name','Nama penjamin',120],['guarantor_nric','IC penjamin',40],['guarantor_phone','Telefon penjamin',40],
  ['guarantor_address','Alamat penjamin',2000],['guarantor_note','Catatan penjamin',500],
  ['rebate_name','Nama untuk dokumen rebat',120],['tradein_name','Nama pemilik trade-in',120]
 ])add(details,key,label,'text',max);
}
function attachSharedProfile(){
 const runtime=window.FARIS_CUSTOMER_WORKFLOW;
 if(!runtime||!customer)return;
 sharedFlow?.close();
 sharedFlow=runtime.create({customer,accountId:user.id,
  render(data, latest){
   if(customer?.lead.id!==latest.lead.id)return;
   const changesInHistory=latest.tracking?.updated_at!==customer.tracking?.updated_at||
    latest.profile.revision!==customer.profile.revision||latest.lead.updated_at!==customer.lead.updated_at;
   customer=latest;
   editRevision=latest.profile.revision;
   editStamp=latest.lead.updated_at;
   if(changesInHistory)resetHistory(true);
   renderSharedValues(data);
   // Preserve unsaved sales-status fields while refreshing names, figures and dates.
   renderProfile(false);
   if(changesInHistory){
    if(tab==='history')loadHistory();
    loadSalesDates();
   }
  },
  notify(message,error){
   const status=$('customerWorkflowStatus');
   status.textContent=message;
   status.classList.toggle('error',error);
  }
 });
 renderSharedValues(sharedFlow.data);
 $('customerWorkflowStatus').textContent='Maklumat yang dikongsi disimpan automatik.';
}
function renderSharedValues(data){
 renderVehicleChoices(data.model,data.variant,data.colour);
 for(const [id,key] of Object.entries(sharedProfileFields)){
  const field=$(id);
  if(field&&field!==document.activeElement&&!['cpModel','cpVariant','cpColour'].includes(id))field.value=data[key]??'';
 }
}
async function leaveForTool(tool,suffix=''){
 if(!customer||busy)return;
 try{
  await sharedFlow?.flush();
  const target=window.FARIS_CUSTOMER_WORKFLOW?.url(tool,customer.lead.id,suffix);
  if(target)location.assign(target);
 }catch(error){notice(error.message,true)}
}
let historyRows=[],historyNext=null,historyLoaded=false,historySeq=0,linkHandoff=null;
const historyPages=new Map();
let salesEvents=null;
let pickerRows=[],pickerNext=null,pickerSelected=new Set(),pickerSeq=0,pickerMeta=null,previewFile=null,previewUrl=null,previewSeq=0;
const operations=new Map();
function notice(text,error=false){$('customersNotice').textContent=text;$('customersNotice').classList.remove('hide');$('customersNotice').classList.toggle('error',error)}
async function request(action,payload={},service='lead-hub-customers',retried=false){
 const token=localStorage.getItem(SESSION);if(!token)throw Error('Log masuk dahulu untuk membuka profil customer.');
 const r=await fetch(ROOT+service,{method:'POST',cache:'no-store',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({action,...payload}),keepalive:service==='lead-hub'&&action==='opened'});
 if(r.status===401&&!retried){if(localStorage.getItem(SESSION)!==token)throw Error('Akaun telah berubah. Buka semula profil.');await window.FARIS_INBOX_CLIENT.renewSession();return request(action,payload,service,true)}
 const d=await r.json().catch(()=>null);if(!r.ok||!d?.ok){const error=Error(d?.error||'Profil tidak dapat dihubungi. Cuba lagi.');error.status=r.status;throw error}return d;
}
async function mutate(action,data,lead=customer?.lead.id){
 const key=JSON.stringify([lead,action,data]);if(!operations.has(key))operations.set(key,crypto.randomUUID());
 const d=await request(action,{lead_id:lead,data,operation_id:operations.get(key)});operations.delete(key);return d;
}
function busyState(on){busy=on;document.querySelectorAll('#customerDetail button,#customerDetail input,#customerDetail select,#customerDetail textarea,#customerCaseDialog button,#customerCaseDialog input,#customerCaseDialog select,#customerCaseDialog textarea,#customerBankDialog button,#customerBankDialog input,#customerBankDialog select,#customerBankDialog textarea,#customerActionDialog button,#customerActionDialog input').forEach(n=>n.disabled=on);$('customersRefresh').disabled=on;if(!on){$('cpLou').disabled=$('customerCaseLou').disabled=!!customer?.lou_letters?.length;selection()}}
const insightCore=window.FARIS_INSIGHTS;
const countNumber=n=>Math.max(0,Number(n)||0).toLocaleString('ms-MY');
const BUCKETS={lou:'Jumlah LOU diterbitkan',lou_review:'LOU Belum Disahkan',lou_estimated:'LOU anggaran',lou_undated:'LOU tanpa tarikh',delivered:'DAH DELIVERY',pending:'PENDING',trade_in:'TRADE IN'};
function exactFilter(id){const value=$(id).value;return value===''?null:JSON.parse(value)}
function insightFilters(){
 const tracking=$('customerDateBasis').value;
 return {...(tracking?{tracking:true,basis:tracking,bank:$('customersBank').value,bank_status:$('customersBankStatus').value,
  bank_from:$('customersBankFrom').value,bank_to:$('customersBankTo').value,follow:$('customersFollow').value}:{}),search:$('customersSearch').value,status:$('customersStatus').value,model:exactFilter('customersModel'),variant:exactFilter('customersVariant'),colour:exactFilter('customersColour'),bucket:$('customersBucket').value,staff_id:user?.role==='admin'?$('customersStaff').value:'',from:$('customerInsightsFrom').value,to:$('customerInsightsTo').value,group:$('customerInsightsGroup').value}}
function insightBars(title,data,total,kind,labels={}){
 return '<section class="insights-panel"><h4>'+esc(title)+'</h4>'+(data.length?'<ul class="insights-bars">'+data.map(x=>{
  const n=Number(x.value)||0,pct=total?Math.max(0,Math.min(100,n/total*100)):0;
  const attr=kind==='vehicle'?'data-insight-model="'+esc(JSON.stringify(x.model))+'" data-insight-variant="'+esc(JSON.stringify(x.variant))+'"':kind==='colour'?'data-insight-colour="'+esc(JSON.stringify(x.key))+'"':'data-insight-status="'+esc(x.label)+'"';
  return '<li><button type="button" class="insights-drill" '+attr+'><span>'+esc(labels[x.label]||x.label)+'</span><b>'+countNumber(n)+'</b><span class="insights-track"><span style="width:'+pct.toFixed(2)+'%"></span></span></button></li>';
 }).join('')+'</ul>':'<p class="insights-empty">Tiada data untuk tapisan ini.</p>')+'</section>';
}
function renderInsights(d,filters){
 const stats=d.stats||{},total=Number(d.total)||0;
 const louHint=stats.lou_open==null?'Satu kiraan bagi setiap pelanggan':countNumber(stats.lou_open)+' menunggu serahan';
 const louBreakdown=stats.lou_confirmed==null?'':countNumber(stats.lou_confirmed)+' disahkan · '+countNumber(stats.lou_estimated)+' anggaran'+
  (!filters.from&&!filters.to&&Number(stats.lou_undated)>0?' · '+countNumber(stats.lou_undated)+' tanpa tarikh':'');
 const cards=[['Jumlah LOU Diterbitkan',stats.lou,louBreakdown||louHint,'lou'],['DAH DELIVERY',stats.delivered,'Kereta telah diserahkan','delivered'],['PENDING',stats.pending,'Aktif, belum LOU / Deliver','pending'],['TRADE IN',stats.trade_in,'Profil ditanda Trade In','trade_in']];
 $('customerInsightsResult').innerHTML='<div class="insights-kpis">'+cards.map(([label,value,hint,key])=>'<button type="button" class="insights-kpi '+key+'" data-insight-bucket="'+key+'" aria-pressed="'+String(filters.bucket===key)+'"><span>'+label+'</span><strong>'+countNumber(value)+'</strong><small>'+esc(hint)+'</small><small class="insights-kpi-link">Lihat senarai →</small></button>').join('')+'</div>'+
 '<div class="customer-lou-review"><button type="button" class="secondary" data-insight-bucket="lou_review" aria-pressed="'+String(filters.bucket==='lou_review')+'">'+BUCKETS.lou_review+' ('+countNumber(stats.lou_review)+')</button><p class="muted small">Semua tarikh · termasuk LOU anggaran dan LOU tanpa tarikh.</p></div>'+
 '<details class="customer-mobile-fold" data-customer-fold="analysis"><summary>Pecahan jualan</summary><div class="insights-meta"><span>Pelanggan unik dalam tapisan <b>'+countNumber(stats.total)+'</b></span><span>Tangguh <b>'+countNumber(stats.on_hold)+'</b></span><span>Tidak diteruskan <b>'+countNumber(stats.cancelled)+'</b></span><span>'+esc(filters.from||'Awal rekod')+' → '+esc(filters.to||'Terkini')+' · Waktu Malaysia</span></div>'+
 '<p class="muted small insights-help">Tekan model / varian, warna atau status untuk lihat senarai pelanggan di bawah.</p><div class="insights-breakdowns">'+insightBars('Model & varian',d.vehicles||[],total,'vehicle')+insightBars('Warna kereta',d.colours||[],total,'colour')+insightBars('Status jualan',d.statuses||[],total,'status',STATUSES)+'</div></details>';
 $('customerInsightsContext').textContent='Dikemas kini '+when(d.generated_at)+' · '+countNumber(total)+' pelanggan dalam senarai'+(filters.bucket?' · '+BUCKETS[filters.bucket]:'')+'. Kotak angka ikut tapisan di bawah; pilih kotak lain untuk tukar kategori.';
 window.FARIS_CUSTOMER_LAYOUT?.sync($('customersDirectory'));
 renderFilterSummary(filters);
}
function renderFilterSummary(filters){
 const labels=[];for(const id of ['customersModel','customersVariant','customersColour','customersStatus','customersStaff','customersFollow','customersBank','customersBankStatus'])if($(id).value)labels.push($(id).selectedOptions[0]?.textContent||'');
 if(filters.bank_from||filters.bank_to)labels.push('Bank submit '+(filters.bank_from||'awal rekod')+' → '+(filters.bank_to||'terkini'));
 if(filters.search)labels.push('Carian: '+filters.search);
 $('customerInsightActive').hidden=!labels.length;
 $('customerInsightActiveText').textContent=labels.length?'Tapisan pelanggan aktif · '+labels.join(' · '):'';
 if(filters.bucket)labels.unshift(BUCKETS[filters.bucket]+(filters.bucket==='lou_review'?' (semua tarikh)':''));
 $('customerActiveFilters').textContent=labels.length?'Senarai: '+labels.join(' · '):'Senarai semua pelanggan dalam tempoh dipilih.';
 $('customersClearFilters').disabled=!labels.length&&!filters.from&&!filters.to&&(!filters.basis||filters.basis==='activity');
}
function fillDashboardOptions(options){
 for(const [id,items] of [
  ['customersModel',(options.models||[]).map(x=>[JSON.stringify(x.model),x.model||'Model belum dipilih'])],
  ['customersVariant',(options.variants||[]).map(x=>[JSON.stringify(x.value),x.label])],
  ['customersColour',(options.colours||[]).map(x=>[JSON.stringify(x.value),x.label])],
  ['customersBank',(options.banks||[]).map(x=>[x.value,x.label])],
  ['customersStaff',(options.staff||[]).map(x=>[x.id,x.display_name+' ('+x.staff_code+')'])]
 ]){
  const node=$(id),previous=node.value,label=node.selectedOptions[0]?.textContent||previous,first=node.options[0].outerHTML;
  if(previous&&!items.some(([v])=>v===previous))items.push([previous,label]);
  node.innerHTML=first+items.map(([v,t])=>'<option value="'+esc(v)+'">'+esc(t)+'</option>').join('');node.value=previous;
 }
}
async function loadInsights(){return directory()}
function insightPreset(){const range=insightCore.preset($('customerInsightsPeriod').value);$('customerInsightsFrom').value=range.from;$('customerInsightsTo').value=range.to}
function louDateText(date,time){
 return date?day(date)+' · '+(time?time.slice(0,5)+' MYT':'Masa tidak dinyatakan'):'Tarikh terbit belum disahkan';
}
function louRow(row){
 if(!row.lou_received)return '';
 return '<small class="customer-lou-row">'+(row.lou_estimated?'LOU anggaran':'LOU')+' · '+esc((row.lou_bank_name?row.lou_bank_name+' · ':'')+louDateText(row.lou_issued_on,row.lou_issued_time))+'</small>';
}
function renderDirectory(){
 const now=Date.now();
 $('customerLoansWaiting').hidden=!!linkHandoff;
 const empty=$('customersBucket').value==='lou_review'?'Tiada LOU belum disahkan dalam tapisan ini.':'Tiada customer dalam tapisan ini. Tukar tapisan atau tempoh.';
 $('customersList').innerHTML=rows.length?rows.map(r=>'<article class="customer-list-row"><div class="customer-row-identity"><button type="button" class="customer-name-open" data-customer-open="'+esc(r.id)+'">'+esc(r.customer_name)+'</button><small>'+esc(r.phone_e164)+'</small></div><div class="customer-row-vehicle"><small class="customer-label">Model / Varian / Warna</small><b>'+esc(r.model||'Belum dipilih')+'</b><small class="customer-vehicle-details">'+esc(r.variant||'Varian belum diisi')+' · '+esc(r.colour||'Warna belum diisi')+'</small>'+mobileFollow(r)+'</div><div class="customer-row-status"><small class="customer-label">Status</small><button type="button" class="customer-status" data-customer-status-open="'+esc(r.id)+'" aria-haspopup="dialog" aria-controls="customerCaseDialog">'+esc(caseStage(r))+' ↗</button><small>'+(r.trade_in?'Trade In':'')+'</small>'+bankSummary(r)+louRow(r)+'</div><div class="customer-row-follow"><small class="customer-label">Follow-up</small><b>'+esc(r.follow_up_due_at?when(r.follow_up_due_at):day(r.follow_up_at))+'</b><small>'+esc(r.next_action||'Belum ditetapkan')+'</small></div>'+directorySalesClock(r.sales_timing,now)+'<button class="customer-row-action '+(linkHandoff?'primary':'secondary')+'" type="button" '+(linkHandoff?'data-customer-link-target':'data-customer-open')+'="'+esc(r.id)+'">'+(linkHandoff?'Pautkan '+linkHandoff.ids.length+' Fail':'Lihat Profil')+'</button></article>').join(''):'<div class="empty">'+empty+'</div>';
 $('customersMore').classList.toggle('hide',next===null);
 $('customerCreateOpen').classList.toggle('hide',!!linkHandoff||!!louRegistryView);
 $('customersLinkBanner').classList.toggle('hide',!linkHandoff);if(linkHandoff)$('customersLinkMessage').textContent='Pilih customer untuk pautkan '+linkHandoff.ids.length+' fail · '+PARTIES[linkHandoff.party]+' / '+CATS[linkHandoff.category]+'.';
}
async function directory(append=false){
 if(!user)return;const gen=epoch,id=++listing,filters=insightFilters(),stamp=JSON.stringify(filters),host=$('customerInsightsResult');
 if(!insightCore.validRange(filters.from,filters.to)){rows=[];next=null;renderDirectory();$('customersTotal').textContent='Semak julat tarikh.';host.innerHTML='<p class="insights-error" role="alert">Semak tarikh mula dan akhir.</p>';host.setAttribute('aria-busy','false');$('customersList').setAttribute('aria-busy','false');$('customersMore').disabled=false;return}
 $('customersList').setAttribute('aria-busy','true');$('customersMore').disabled=true;
 if(!append){rows=[];next=null;renderDirectory();$('customersTotal').textContent='Memuatkan pelanggan…';host.setAttribute('aria-busy','true');host.innerHTML='<p class="insights-empty">Memuatkan kiraan dan senarai pelanggan…</p>'}
 try{
  const d=await request('dashboard',{...filters,offset:append?next||0:0,sales_timing:true});if(gen!==epoch||id!==listing)return;
  if(stamp!==JSON.stringify(insightFilters())){rows=[];next=null;renderDirectory();$('customersTotal').textContent='Tapisan berubah. Tekan Cari / Lihat insight.';host.innerHTML='<p class="insights-empty">Tapisan berubah. Tekan Cari / Lihat insight untuk kemas kini.</p>';return}
  rows=append?[...new Map([...rows,...d.customers].map(r=>[r.id,r])).values()]:d.customers;next=d.next_offset;
  fillDashboardOptions(d.options||{});if(d.reminders)renderReminders(d.reminders);renderInsights(d.insights,filters);$('customersTotal').textContent=rows.length+' daripada '+d.total+' pelanggan sepadan';renderDirectory();
 }catch(e){if(gen===epoch&&id===listing){if(!append){rows=[];next=null;renderDirectory();$('customersTotal').textContent='Senarai belum tersedia.';host.innerHTML='<p class="insights-error" role="alert">'+esc(e.message)+'</p>'}notice(e.message,true)}}
 finally{if(gen===epoch&&id===listing){host.setAttribute('aria-busy','false');$('customersList').setAttribute('aria-busy','false');$('customersMore').disabled=false}}
}
const LOU_REGISTRY_HINTS={
 all:'Satu rekod bagi setiap pelanggan.',
 confirmed:'Tarikh terbit telah disahkan oleh admin.',
 detected:'Tarikh daripada bacaan sistem atau isian staf sedang menunggu pengesahan admin.',
 undated:'LOU direkodkan, tetapi tarikh terbit belum dikenal pasti.'
};
const LOU_REGISTRY_LABELS={confirmed:'Disahkan Admin',detected:'Dikesan Sistem',undated:'Tiada Status'};
let louRegistryView=null,louRegistrySequence=0,louRegistryOffset=null,louRegistrySearch='';

function showCustomerList(){
 $('customersDirectory').classList.toggle('hide',!!louRegistryView);
 $('customerLouRegistry').classList.toggle('hide',!louRegistryView);
 $('customerBack').textContent=louRegistryView?'← Senarai LOU':'← Senarai Pelanggan';
 $('customerCreateOpen').classList.toggle('hide',!!louRegistryView||!!linkHandoff);
 return louRegistryView?loadLouRegistry():Promise.all([directory(),loadLoansWaiting()]);
}

function renderLouRegistryRecord(row){
 const label=row.status==='detected'&&row.date_source==='staff'?'Diisi staf · Belum disahkan':LOU_REGISTRY_LABELS[row.status];
 const customerInfo=[row.model,row.staff_name].filter(Boolean).join(' · ');
 const dateInfo=row.issued_on?louDateText(row.issued_on,row.issued_time):'Tarikh terbit belum diketahui';
 const review=user.role==='admin'&&row.status!=='confirmed';
 return '<article class="lou-registry-record"><div><strong>'+esc(row.customer_name)+'</strong>'+
  (customerInfo?'<p class="muted small">'+esc(customerInfo)+'</p>':'')+'</div><div><strong>'+esc(label)+'</strong>'+
  '<p class="muted small">'+esc([dateInfo,row.bank_name].filter(Boolean).join(' · '))+'</p></div>'+
  '<button type="button" class="secondary" data-lou-registry-customer="'+esc(row.id)+'"'+
  (review?' data-lou-registry-review="'+esc(row.letter_id||'')+'"':'')+'>'+ (review?'Semak LOU':'Lihat profil')+'</button></article>';
}

async function loadLouRegistry(append=false){
 if(!user||!louRegistryView||append&&louRegistryOffset===null)return;
 const gen=epoch,seq=++louRegistrySequence,list=$('customerLouRegistryList'),message=$('customerLouRegistryMessage'),more=$('customerLouRegistryMore');
 const tabs=[...$('customerLouRegistryFilters').querySelectorAll('[data-lou-registry-filter]')];
 for(const button of tabs)button.setAttribute('aria-pressed',String(button.dataset.louRegistryFilter===louRegistryView));
 const period=$('customerLouRegistryPeriod').value;
 const range=insightCore.preset(period);
 const scope=period==='all'?'Semua tarikh':'Tarikh terbit '+day(range.from)+(range.from===range.to?'':' hingga '+day(range.to))+' (MYT)';
 const undatedHint=period!=='all'&&louRegistryView==='undated'?' Pilih Semua tarikh untuk semak rekod tanpa tarikh.':'';
 $('customerLouRegistryHint').textContent=scope+' · '+LOU_REGISTRY_HINTS[louRegistryView]+undatedHint;
 if(!append){
  list.replaceChildren();louRegistryOffset=null;more.classList.add('hide');
 }
 list.setAttribute('aria-busy','true');more.disabled=true;message.textContent='Memuatkan rekod LOU…';
 try{
  const result=await request('lou_registry',{status:louRegistryView,search:louRegistrySearch,...range,offset:append?louRegistryOffset:0});
  if(gen!==epoch||seq!==louRegistrySequence||!louRegistryView)return;
  for(const button of tabs)button.querySelector('span').textContent='('+countNumber(result.counts[button.dataset.louRegistryFilter])+')';
  list.insertAdjacentHTML('beforeend',result.records.map(renderLouRegistryRecord).join(''));
  louRegistryOffset=result.next_offset;
  more.classList.toggle('hide',louRegistryOffset===null);
  message.textContent=list.childElementCount?'Menunjukkan '+countNumber(list.childElementCount)+' daripada '+countNumber(result.counts[louRegistryView])+' rekod.':'Tiada rekod LOU untuk paparan ini.';
 }catch(error){
  if(gen===epoch&&seq===louRegistrySequence)message.textContent=error.message;
 }finally{
  if(gen===epoch&&seq===louRegistrySequence){list.setAttribute('aria-busy','false');more.disabled=false;}
 }
}

function bindLouRegistry(openLou){
 $('customerLouRegistryOpen').addEventListener('click',()=>{
  if(!user||busy||linkHandoff)return;
  louRegistryView='all';louRegistrySearch='';$('customerLouRegistrySearch').reset();
  showCustomerList();$('customerLouRegistryTitle').focus();
 });
 $('customerLouRegistryBack').addEventListener('click',()=>{
  louRegistryView=null;louRegistrySequence++;showCustomerList();$('customerLouRegistryOpen').focus();
 });
 $('customerLouRegistryFilters').addEventListener('click',e=>{
  const button=e.target.closest('[data-lou-registry-filter]');
  if(button&&button.dataset.louRegistryFilter!==louRegistryView){louRegistryView=button.dataset.louRegistryFilter;loadLouRegistry();}
 });
 $('customerLouRegistryPeriod').addEventListener('change',()=>loadLouRegistry());
 $('customerLouRegistrySearch').addEventListener('submit',e=>{
  e.preventDefault();louRegistrySearch=e.currentTarget.elements.search.value.trim();loadLouRegistry();
 });
 $('customerLouRegistrySearch').elements.search.addEventListener('search',e=>{
  if(!e.currentTarget.value&&louRegistrySearch){louRegistrySearch='';loadLouRegistry();}
 });
 $('customerLouRegistryMore').addEventListener('click',()=>loadLouRegistry(true));
 $('customerLouRegistryList').addEventListener('click',async e=>{
  const button=e.target.closest('[data-lou-registry-customer]');
  if(!button||busy)return;
  const id=button.dataset.louRegistryCustomer,reviewId=button.dataset.louRegistryReview;
  if(!await open(id)||customer?.lead.id!==id||reviewId===undefined||user?.role!=='admin')return;
  const letter=customer.lou_letters?.find(item=>item.id===reviewId);
  openLou(letter,true);
 });
}

let whatsappTrendListing=0;
function whatsappTrendFilters(){const range=insightCore.calendarWeek($('whatsappWeekDate').value);return range?{from:range.from,to:range.to,group:'day'}:null}
function whatsappWeekControls(){
 const range=insightCore.calendarWeek($('whatsappWeekDate').value);
 $('whatsappWeekRange').textContent=range?insightCore.bucketLabel(range.from)+' – '+insightCore.bucketLabel(range.to):'Pilih tarikh yang sah';
 $('whatsappWeekPrevious').disabled=!range||!insightCore.calendarWeek(range.from,-1);
 $('whatsappWeekNext').disabled=!range||!insightCore.calendarWeek(range.from,1);
}
function whatsappTrendPreset(){$('whatsappWeekDate').value=insightCore.localDate();whatsappWeekControls()}
function whatsappShiftWeek(offset){const range=insightCore.calendarWeek($('whatsappWeekDate').value,offset);if(!range)return;$('whatsappWeekDate').value=range.from;loadWhatsappTrend()}
function renderWhatsappTrend(d,filters){
 const trend=insightCore.weekRows(d.trend,insightCore.calendarWeek(filters.from)),max=Math.max(1,...trend.map(x=>Number(x.total)||0));
 $('whatsappTrendResult').innerHTML='<section class="insights-panel insights-trend"><div class="insights-panel-title"><h3 id="whatsappTrendTitle">Jumlah harian · 7 hari</h3><span>Isnin–Ahad</span></div><div class="insights-trend-scroll"><table><caption class="sr-only">Jumlah harian dan status semasa lead bagi minggu '+esc(filters.from)+' hingga '+esc(filters.to)+'</caption><thead><tr><th>Tarikh</th><th>Jumlah</th><th>LOU</th><th>Deliver</th><th>Pending</th><th>Trade In</th><th class="insights-trend-bar-cell">Trend</th></tr></thead><tbody>'+trend.map(x=>'<tr><th scope="row">'+esc(insightCore.bucketLabel(x.bucket))+'</th><td>'+countNumber(x.total)+'</td><td>'+countNumber(x.lou)+'</td><td>'+countNumber(x.delivered)+'</td><td>'+countNumber(x.pending)+'</td><td>'+countNumber(x.trade_in)+'</td><td class="insights-trend-bar-cell"><div class="insights-track"><span style="width:'+Math.min(100,Math.max(0,(Number(x.total)||0)/max*100)).toFixed(2)+'%"></span></div></td></tr>').join('')+'</tbody></table></div></section>';
 $('whatsappTrendContext').textContent='Dikemas kini '+when(d.generated_at)+' · Waktu Malaysia. Status semasa mengikut tarikh lead masuk.';
}
async function loadWhatsappTrend(){
 if(!user)return;
 const gen=epoch,id=++whatsappTrendListing,filters=whatsappTrendFilters(),host=$('whatsappTrendResult');
 $('whatsappTrendContext').textContent='';whatsappWeekControls();
 if(!filters){host.innerHTML='<p class="insights-error" role="alert">Pilih tarikh dalam minggu yang sah.</p>';host.setAttribute('aria-busy','false');return}
 host.setAttribute('aria-busy','true');host.innerHTML='<p class="insights-empty">Memuatkan trend lead masuk…</p>';
 try{
  const d=await request('dashboard',{...filters,search:'',status:'',model:null,variant:null,colour:null,bucket:'',staff_id:'',offset:0});
  if(gen!==epoch||id!==whatsappTrendListing)return;
  renderWhatsappTrend(d.insights,filters);
 }catch(e){if(gen===epoch&&id===whatsappTrendListing)host.innerHTML='<p class="insights-error" role="alert">'+esc(e.message)+'</p>'}
 finally{if(gen===epoch&&id===whatsappTrendListing)host.setAttribute('aria-busy','false')}
}
function showTab(value){tab=['summary','documents','banks','history'].includes(value)?value:'summary';document.querySelectorAll('[data-customer-panel]').forEach(n=>n.classList.toggle('hide',n.dataset.customerPanel!==tab));document.querySelectorAll('[data-customer-tab]').forEach(n=>{if(n.dataset.customerTab===tab)n.setAttribute('aria-current','page');else n.removeAttribute('aria-current')});if(tab==='history'&&!historyLoaded)loadHistory()}
function caseStage(profile){
 if(profile.sales_status==='delivered')return STATUSES.delivered;
 if(['approved','delivery'].includes(profile.sales_status))return STATUSES[profile.sales_status];
 if(['on_hold','cancelled'].includes(profile.sales_status))return STATUSES[profile.sales_status];
 if(profile.lou_received)return 'LOU diterima';
 return STATUSES[profile.sales_status]||profile.sales_status;
}
const SALES_STEPS=[
 ['new','Lead baharu'],
 ['contacted','Dihubungi'],
 ['interested','Berminat'],
 ['documents','Kumpul dokumen'],
 ['documents_received','Dokumen diterima'],
 ['bank_submitted','Submit bank'],
 ['lou_received','LOU diterima'],
 ['approved','Loan lulus'],
 ['delivery','Persiapan delivery'],
 ['delivered','Dah Delivery']
];
const timelineDate=new Intl.DateTimeFormat('ms-MY',{timeZone:'Asia/Kuala_Lumpur',day:'numeric',month:'short',year:'numeric'});
const timelineTime=new Intl.DateTimeFormat('ms-MY',{timeZone:'Asia/Kuala_Lumpur',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
function timelineDateMarkup(stamp,className){
 const date=new Date(stamp);
 if(!stamp||!Number.isFinite(date.getTime()))return '';
 return '<time class="'+className+'" datetime="'+date.toISOString()+'"><span>'+
  esc(timelineDate.format(date))+'</span> <span>'+esc(timelineTime.format(date))+'</span></time>';
}
let loansWaitingSequence=0,loansWaitingOffset=null;
function elapsedSinceLoanMark(stamp,now=Date.now()){
 const started=Date.parse(stamp);
 if(!Number.isFinite(started))return 'Masa tanda belum direkodkan';
 const minutes=Math.max(0,Math.floor((now-started)/60000));
 const days=Math.floor(minutes/1440),hours=Math.floor(minutes/60)%24;
 if(days)return days+' hari'+(hours?' '+hours+' jam':'');
 if(hours)return hours+' jam '+minutes%60+' minit';
 return minutes?minutes+' minit':'Baru ditanda';
}
function renderWaitingLoan(row,now){
 const marked=timelineDateMarkup(row.marked_at,'customer-loan-mark');
 return '<li><div><button type="button" class="customer-name-open" data-customer-open="'+esc(row.id)+'">'+
  esc(row.customer_name)+'</button><small>'+[row.model,STATUSES[row.sales_status]].filter(Boolean).map(esc).join(' · ')+
  '</small></div><div class="customer-loan-age"><strong data-loan-marked-at="'+esc(row.marked_at)+'">'+
  elapsedSinceLoanMark(row.marked_at,now)+'</strong>'+(marked?'<small>Ditanda '+marked+'</small>':'')+'</div></li>';
}
function clearLoansWaiting(){
 loansWaitingSequence++;loansWaitingOffset=null;
 $('customerLoansWaitingCount').textContent='';
 $('customerLoansWaitingMessage').textContent='';
 $('customerLoansWaitingList').replaceChildren();
 $('customerLoansWaitingList').setAttribute('aria-busy','false');
 $('customerLoansWaitingMore').classList.add('hide');
 $('customerLoansWaitingMore').disabled=false;
}
async function loadLoansWaiting(append=false){
 if(!user||linkHandoff)return;
 if(!append)clearLoansWaiting();
 const gen=epoch,seq=++loansWaitingSequence,list=$('customerLoansWaitingList');
 const message=$('customerLoansWaitingMessage'),more=$('customerLoansWaitingMore');
 list.setAttribute('aria-busy','true');more.disabled=true;
 message.textContent=append?'':'Memuatkan loan…';
 try{
  const result=await request('loans_awaiting_lou',{offset:append?loansWaitingOffset:0});
  if(epoch!==gen||loansWaitingSequence!==seq)return;
  const visibleIds=new Set([...list.querySelectorAll('[data-customer-open]')].map(row=>row.dataset.customerOpen));
  const now=Date.now();
  list.insertAdjacentHTML('beforeend',result.records.filter(row=>!visibleIds.has(row.id)).map(row=>renderWaitingLoan(row,now)).join(''));
  loansWaitingOffset=result.next_offset;
  $('customerLoansWaitingCount').textContent=countNumber(result.total);
  message.textContent=result.total?'':'Tiada loan bertanda yang masih menunggu LOU.';
  more.classList.toggle('hide',loansWaitingOffset===null);
 }catch(e){
  if(epoch===gen&&loansWaitingSequence===seq)message.textContent='Senarai loan belum dapat dimuatkan. Cuba muat semula.';
 }finally{
  if(epoch===gen&&loansWaitingSequence===seq){list.setAttribute('aria-busy','false');more.disabled=false}
 }
}
function updateLoanAges(){
 if(!user||document.hidden||$('workspace-customers').hidden||$('customersDirectory').classList.contains('hide'))return;
 const now=Date.now();
 $('customerLoansWaitingList').querySelectorAll('[data-loan-marked-at]').forEach(node=>{
  const age=elapsedSinceLoanMark(node.dataset.loanMarkedAt,now);
  if(node.textContent!==age)node.textContent=age;
 });
}
const salesLabels={...STATUSES,bank_submitted:'Submit bank',lou_received:'LOU diterima'};
const closedSales=new Set(['delivered','cancelled']);
function salesTimeline(profile,lead,events,letters){
 const leadAt=profile.lead_received_at||lead.created_at||null;
 let status='new',hasLou=false;
 const visits=[{status,stamp:leadAt}];
 function enter(next,stamp){
  if(visits.at(-1).status!==next)visits.push({status:next,stamp});
 }
 function receiveLou(stamp){
  if(!hasLou&&!closedSales.has(status))enter('lou_received',stamp);
  hasLou=true;
 }
 for(const event of events){
  const {sales_status:next,lou_received:lou,marked_at:stamp}=event;
  if(!Number.isFinite(Date.parse(stamp)))continue;
  if(lou===true&&['approved','delivery','delivered','cancelled','on_hold'].includes(next))receiveLou(stamp);
  if(next&&next!==status){status=next;enter(status,stamp)}
  if(lou===true)receiveLou(stamp);
  if(lou===false){
   hasLou=false;
   if(visits.at(-1).status==='lou_received')enter(status,stamp);
  }
 }
 const saved=profile.sales_status||'new';
 if(saved!==status&&(visits.at(-1).status!=='lou_received'||closedSales.has(saved))){
  enter(saved,saved==='delivered'?profile.delivered_at||null:null);
 }
 if(!closedSales.has(saved)&&profile.lou_received&&!hasLou){
  const firstSave=letters.map(letter=>letter.created_at).filter(stamp=>Number.isFinite(Date.parse(stamp))).sort()[0];
  if(!events.some(event=>event.lou_received===false))enter('lou_received',firstSave||null);
 }else if(!profile.lou_received&&visits.at(-1).status==='lou_received'){
  enter(saved,null);
 }
 const stages=visits.map((visit,index)=>({...visit,end:closedSales.has(visit.status)?visit.stamp:visits[index+1]?.stamp}));
 return {stages,active:stages.at(-1),leadAt};
}
function salesDuration(start,end){
 const milliseconds=Date.parse(start);
 if(!Number.isFinite(milliseconds)||!Number.isFinite(end)||end<milliseconds)return '';
 const seconds=Math.floor((end-milliseconds)/1000);
 const days=Math.floor(seconds/86400);
 const clock=[Math.floor(seconds/3600)%24,Math.floor(seconds/60)%60,seconds%60]
  .map(value=>String(value).padStart(2,'0')).join(':');
 return (days?days+' hari ':'')+clock;
}
function runningSalesDuration(startedAt,now){
 return salesDuration(startedAt,Math.max(now,Date.parse(startedAt)));
}
function salesClockDisplay(active,leadAt,now,loading=false){
 const completed=closedSales.has(active.status);
 const label=completed?'Jumlah tempoh kes':'Masa dalam status ini';
 const startedAt=completed?null:active.stamp;
 const elapsed=completed?salesDuration(leadAt,Date.parse(active.stamp)):runningSalesDuration(startedAt,now);
 const duration=elapsed||(loading?'Memuatkan masa…':completed?'Tempoh belum direkodkan':'Masa mula belum direkodkan');
 const date=timelineDateMarkup(active.stamp,'customer-timeline-stamp');
 return {label,startedAt,duration,dateMarkup:date?'<span>'+(completed?'Disimpan ':'Bermula ')+'</span>'+date:''};
}
function directorySalesClock(timing,now){
 if(!timing)return '<div class="customer-row-clock"><span>Masa dalam status ini</span><strong>Masa belum dapat dimuatkan</strong></div>';
 const letters=timing.first_lou_saved_at?[{created_at:timing.first_lou_saved_at}]:[];
 const {active,leadAt}=salesTimeline(timing,timing,timing.events,letters);
 const clock=salesClockDisplay(active,leadAt,now);
 const label=closedSales.has(active.status)?clock.label:salesLabels[active.status]||active.status;
 const startedAt=clock.startedAt?' data-status-clock-start="'+esc(clock.startedAt)+'"':'';
 return '<div class="customer-row-clock"><span>'+esc(label)+'</span>'+
  '<strong'+startedAt+'>'+esc(clock.duration)+'</strong>'+(clock.dateMarkup?'<small>'+clock.dateMarkup+'</small>':'')+'</div>';
}
function updateDirectorySalesClocks(now){
 $('customersList').querySelectorAll('[data-status-clock-start]').forEach(clock=>{
  const duration=runningSalesDuration(clock.dataset.statusClockStart,now);
  if(clock.textContent!==duration)clock.textContent=duration;
 });
}
function showSalesDuration(duration){
 for(const id of ['customerTimelineDuration','customerSummaryDuration']){
  const output=$(id);
  if(output.textContent!==duration)output.textContent=duration;
 }
}
function updateSalesClock(){
 const clock=$('customerTimelineDuration');
 if(!clock.dataset.startedAt)return;
 showSalesDuration(runningSalesDuration(clock.dataset.startedAt,Date.now()));
}
function renderSalesTimeline(profile,lead,events,letters=[]){
 const {stages,active,leadAt}=salesTimeline(profile,lead,events||[],letters);
 const completed=closedSales.has(active.status);
 const name=salesLabels[active.status]||active.status;
 $('customerSalesTimeline').dataset.state=active.status;
 const position=$('customerTimelinePosition');
 if(position.textContent!==name)position.textContent=name;
 $('customerSummaryStatus').textContent=name;
 const lou=$('customerTimelineLou');
 const first=letters.find(letter=>letter.issued_on);
 lou.hidden=!profile.lou_received&&!letters.length;
 lou.textContent=lou.hidden?'':first?'LOU diterbitkan · '+louDateText(first.issued_on,first.issued_time):'LOU · Tarikh terbit belum disahkan';
 const clock=$('customerTimelineDuration');
 const {label,startedAt,duration,dateMarkup}=salesClockDisplay(active,leadAt,Date.now(),events===null);
 $('customerTimelineDurationLabel').textContent=label;
 $('customerSummaryDurationLabel').textContent=label;
 $('customerTimelineCurrentDate').innerHTML=dateMarkup;
 $('customerSummaryStatusDate').innerHTML=dateMarkup;
 delete clock.dataset.startedAt;
 if(startedAt)clock.dataset.startedAt=startedAt;
 showSalesDuration(duration);
 const latest=new Map(stages.map(visit=>[visit.status,visit]));
 $('customerTimelineSteps').innerHTML=SALES_STEPS.map(([step,label])=>{
  const visit=latest.get(step);
  const state=step===active.status?'current':visit?'past':'pending';
  const current=state==='current'?' aria-current="step"':'';
  const marker=state==='past'?'✓':'';
  const duration=visit&&salesDuration(visit.stamp,Date.parse(visit.end));
  return '<li class="customer-timeline-step" data-state="'+state+'"'+current+
   '><span class="customer-timeline-marker" aria-hidden="true">'+marker+
   '</span><span class="customer-timeline-label">'+esc(label)+'</span>'+
   timelineDateMarkup(visit?.stamp,'customer-timeline-stamp')+
   (duration&&!closedSales.has(step)?'<small class="customer-timeline-step-duration">'+esc(duration)+'</small>':'')+'</li>';
 }).join('');
 const louDates=letters.map(letter=>{
  const bank=letter.bank_name?' · '+esc(letter.bank_name):'';
  return '<li><span>LOU diterbitkan'+bank+'</span><span>'+esc(louDateText(letter.issued_on,letter.issued_time))+'</span></li>'+
   (letter.uploaded_at?'<li><span>LOU dimuat naik'+bank+'</span>'+timelineDateMarkup(letter.uploaded_at,'customer-timeline-stamp')+'</li>':'');
 }).join('');
 const deliveredDate=profile.sales_status==='delivered'&&profile.delivered_at?
  '<li><span>Tarikh serahan sebenar</span>'+timelineDateMarkup(profile.delivered_at,'customer-timeline-stamp')+'</li>':'';
 $('customerTimelineDates').hidden=!stages.some(stage=>stage.stamp)&&!louDates&&!deliveredDate;
 $('customerTimelineDateList').innerHTML=stages.map(visit=>{
  const duration=salesDuration(visit.stamp,Date.parse(visit.end));
  return '<li><span>'+esc(salesLabels[visit.status]||visit.status)+'</span><span>'+
   (visit.stamp?timelineDateMarkup(visit.stamp,'customer-timeline-stamp'):'Masa belum direkodkan')+
   (visit===active&&!completed?' · Sedang berjalan':duration&&!closedSales.has(visit.status)?' · '+duration:'')+'</span></li>';
 }).join('')+deliveredDate+louDates;
}
function caseReasonRequired(){const required=['on_hold','cancelled'].includes($('customerCaseStatus').value);$('customerCaseReason').required=required;$('customerCaseReasonLabel').textContent=required?'Sebab (wajib)':'Catatan sebab tangguh / tidak diteruskan';}
function openCaseStatus(){
 if(!customer||busy)return;
 if(dirty){notice('Simpan perubahan profil dahulu sebelum menukar status kes.',true);showTab('summary');$('customerProfileForm').scrollIntoView({block:'start'});return}
 const p=customer.profile,hasLetters=!!customer.lou_letters?.length;$('customerCaseStatus').value=p.sales_status;$('customerCaseReason').value=p.closure_reason||'';$('customerCaseLou').checked=p.lou_received===true||hasLetters;$('customerCaseLou').disabled=hasLetters;$('customerCaseTradeIn').checked=p.trade_in===true;
 $('customerCaseFeedback').textContent='';caseReasonRequired();$('customerCaseDialog').showModal();
}
function caseStatusValues(){return {...profileValues(),sales_status:$('customerCaseStatus').value,closure_reason:$('customerCaseReason').value.trim(),lou_received:$('customerCaseLou').checked,trade_in:$('customerCaseTradeIn').checked}}
function referenceFilesMarkup(files){
 return files.length?files.map(f=>'<article class="customer-file"><label><input type="checkbox" data-customer-file="'+esc(f.id)+'" '+(selected.has(f.id)?'checked':'')+'><span><b>'+esc(f.original_name)+'</b><small>'+(f.byte_size/1048576).toFixed(2)+' MB · '+esc(when(f.created_at))+'</small></span></label><div class="customer-row-actions"><button type="button" class="secondary" data-customer-preview="'+esc(f.id)+'">Pratonton</button><button type="button" class="secondary" data-customer-download="'+esc(f.id)+'">Download</button><button type="button" class="secondary" data-customer-unlink="'+esc(f.id)+'">Nyahpaut</button></div></article>').join(''):'<div class="empty">Belum ada dokumen rujukan. Upload dokumen lengkap atau dokumen sokongan di sini.</div>';
}
function publishWhatsAppLead(lead,created=false){
 document.dispatchEvent(new CustomEvent('faris:whatsapp-lead-updated',{detail:{accountId:user.id,lead,created}}));
}
async function confirmWhatsAppConsent(lead){
 if(!user||lead.consent_confirmed)return false;
 const {id,phone_e164}=lead,gen=epoch,account_id=user.id;
 if(!window.confirm('Sahkan pelanggan pada nombor +'+phone_e164+' telah memberi izin untuk dihubungi melalui WhatsApp?'))return false;
 await request('record_whatsapp_consent',{lead_id:id,account_id,data:{phone:phone_e164,confirmed:true}});
 if(gen!==epoch||user?.id!==account_id)return false;
 publishWhatsAppLead({id,phone_e164,consent_confirmed:true});
 window.FARIS_CUSTOMER_WORKFLOW?.notify(id);
 return true;
}
function renderProfile(fill=true){
 const {lead:l,profile:p,staff}=customer;
 renderSalesTimeline(p,l,salesEvents,customer.lou_letters);
 $('customerName').textContent=l.customer_name;$('customerIdentity').textContent=l.phone_e164+' · '+(l.model||'Model belum dipilih')+(p.variant?' / '+p.variant:'');$('customerOwner').textContent='Staff urus: '+(staff?staff.display_name+' ('+staff.staff_code+')':'Belum diagih');$('customerStatusBadge').textContent=STATUSES[p.sales_status]||p.sales_status;
 $('customerNextAction').innerHTML='<b>Tindakan seterusnya</b>'+esc(p.next_action||'Belum ditetapkan')+'<br>Follow-up: '+esc(profileFollowStamp(l,p)?when(p.follow_up_due_at):day(l.follow_up_at));
 $('customerFinishFollow').classList.toggle('hide',!l.follow_up_at);$('customerRescheduleFollow').classList.toggle('hide',!l.follow_up_at);
 renderBanks(customer.banks||[]);
 const wa=$('customerWhatsapp');
 wa.classList.toggle('hide',!l.consent_confirmed);
 wa.setAttribute('aria-disabled',String(!l.consent_confirmed));
 if(l.consent_confirmed)wa.href='https://wa.me/'+l.phone_e164;else wa.removeAttribute('href');
 $('customerWhatsAppConsent').classList.toggle('hide',!!l.consent_confirmed);
 $('cpPhone').value=l.phone_e164;
 const additional=customer.additional_phones||[],additionalLabel=$('customerAdditionalPhones');
 additionalLabel.hidden=!additional.length;
 additionalLabel.textContent=additional.length?'Nombor tambahan · '+additional.map(phone=>'+'+phone).join(' · '):'';
 if(fill){renderVehicleChoices(l.model,p.variant,p.colour);for(const [id,value] of Object.entries({cpName:l.customer_name,cpStatus:p.sales_status,cpFollow:l.follow_up_at,cpFollowTime:profileFollowStamp(l,p).slice(11),cpReceived:malaysiaInput(p.lead_received_at),cpDelivered:p.sales_status==='delivered'?malaysiaInput(p.delivered_at):'',cpNext:p.next_action,cpReason:p.closure_reason}))$(id).value=value??'';$('cpGuarantor').checked=p.guarantor_required;$('cpLou').checked=p.lou_received===true;$('cpTradeIn').checked=p.trade_in===true;editRevision=p.revision;editStamp=l.updated_at;dirty=false;reasonRequired();toggleDelivered()}
 renderLouLetters();
 $('customerSourceInfo').textContent='Sumber: '+(l.source||'—')+'\nLead diterima: '+when(p.lead_received_at||l.created_at)+'\nRekod dimasukkan: '+when(l.created_at)+
 '\nKemas kini terakhir: '+when(customer.tracking?.updated_at||p.updated_at||l.updated_at)+(customer.tracking?.updated_by?' · '+customer.tracking.updated_by:'')+
 '\nHubungan terakhir: '+when(p.last_contacted_at||l.pm_confirmed_at)+'\nTarikh serahan: '+when(p.delivered_at)+'\nStatus WhatsApp: '+(WA[l.stage]||l.stage)+(l.pm_confirmed_at?' · PM disahkan '+when(l.pm_confirmed_at):'');
 $('customerLegacyNotes').textContent=l.notes?'Catatan WhatsApp semasa:\n'+l.notes:'Belum ada catatan WhatsApp.';
 $('customerDocCount').textContent=customer.files.length;
 selected=new Set([...selected].filter(id=>customer.files.some(f=>f.id===id)));
 $('customerFiles').innerHTML=referenceFilesMarkup(customer.files);

 $('customerNotes').innerHTML=customer.notes.length?customer.notes.map(n=>'<article class="customer-note"><small>'+esc(n.actor_name+' ('+n.actor_code+') · '+when(n.created_at))+'</small><p>'+esc(n.details.note)+'</p></article>').join(''):'<p class="customer-note-empty">Belum ada nota profil. Catatan WhatsApp sedia ada boleh dilihat dalam Ringkasan.</p>';
 if(customer.notes.length===100)$('customerNotes').insertAdjacentHTML('beforeend','<p class="small muted">100 nota terkini dipaparkan. Nota terdahulu kekal dalam Sejarah.</p>');selection();
}
function selection(){$('customerSelectedCount').textContent=selected.size+' fail dipilih';$('customerOpenCompiler').disabled=busy||!selected.size}
function reasonRequired(){$('cpReason').required=['on_hold','cancelled'].includes($('cpStatus').value)}
async function open(id){
 if(!user||busy)return;
 try{await sharedFlow?.flush()}catch(error){notice(error.message,true);return}
 if(dirty&&!confirm('Buka customer lain dan tinggalkan perubahan profil yang belum disimpan?'))return;
 sharedFlow?.close();sharedFlow=null;
 const gen=epoch,seq=++opening;customer=null;if($('workspace-customers').hidden)window.FARIS_NAV.show('customers',{scroll:false});dirty=false;selected.clear();resetHistory();$('customerTimelineDates').open=false;$('customerDetail').classList.add('hide');$('customersDirectory').classList.add('hide');$('customerLouRegistry').classList.add('hide');notice('Memuatkan profil customer…');
 try{const d=await request('get',{lead_id:id});if(gen!==epoch||seq!==opening)return;customer=d.customer;$('customerDetail').classList.remove('hide');$('customersNotice').classList.add('hide');renderProfile();attachSharedProfile();showTab('summary');loadSalesDates();$('workspace-customers').scrollIntoView({block:'start'});return true}
 catch(e){if(gen===epoch&&seq===opening){notice(e.message,true);showCustomerList()}}
}
function bindCustomerCreation(){
 const dialog=$('customerCreateDialog'),form=$('customerCreateForm'),feedback=$('customerCreateFeedback');
 $('customerCreateOpen').addEventListener('click',()=>{
  if(!user||busy||linkHandoff||dialog.open)return;
  if(dirty){notice('Simpan perubahan profil pelanggan dahulu.',true);return}
  form.reset();
  feedback.textContent='';
  feedback.classList.remove('error');
  fillCatalogueSelect('customerCreateModel','Pilih model',catalogue.vehicles.map(vehicle=>[vehicle.model,vehicle.name]));
  dialog.showModal();
 });
 $('customerCreateClose').addEventListener('click',()=>{if(!busy)dialog.close()});
 dialog.addEventListener('cancel',e=>{if(busy)e.preventDefault()});
 form.addEventListener('submit',async e=>{
  e.preventDefault();
  if(!user||busy||!dialog.open)return;
  const gen=epoch, data=Object.fromEntries(new FormData(form));
  data.consent_confirmed=form.elements.consent_confirmed.checked;
  const controls=dialog.querySelectorAll('button,input,select');
  busyState(true);
  controls.forEach(control=>control.disabled=true);
  feedback.textContent='Menyimpan pelanggan…';
  feedback.classList.remove('error');
  let result;
  try{
   await sharedFlow?.flush();
   if(gen===epoch)result=await request('create_customer',{account_id:user.id,data});
  }
  catch(error){
   if(gen===epoch){feedback.textContent=error.message;feedback.classList.add('error')}
  }finally{
   if(gen===epoch){
    controls.forEach(control=>control.disabled=false);
    busyState(false);
   }
  }
  if(gen!==epoch||!result)return;
  dialog.close();
  if(await open(result.lead_id)&&gen===epoch){
   if(result.created)publishWhatsAppLead(customer.lead,true);
   notice(result.created?'Pelanggan baharu berjaya ditambah.':'Nombor ini sudah berdaftar. Profil sedia ada dibuka.');
  }
 });
}
function bindCustomerPhones(){
 const dialog=$('customerPhoneDialog'),form=$('customerPhoneForm'),feedback=$('customerPhoneFeedback');
 const primary=$('customerPhonePrimary'),additional=$('customerPhoneAdditional');
 let snapshot;
 function feedbackFor(message,error=false){feedback.textContent=message;feedback.classList.toggle('error',error)}
 $('customerPhoneOpen').addEventListener('click',()=>{
  if(!customer||busy)return;
  if(dirty){notice('Simpan perubahan profil dahulu sebelum mengubah nombor telefon.',true);return}
  snapshot={id:customer.lead.id,primary:customer.lead.phone_e164,additional:customer.additional_phones||[]};
  form.reset();
  primary.value='+'+snapshot.primary;
  additional.value=snapshot.additional.map(phone=>'+'+phone).join('\n');
  $('customerPhoneChangeOptions').hidden=true;
  feedbackFor('');
  dialog.showModal();
 });
 primary.addEventListener('input',()=>{
  const next=window.FARIS_CUSTOMER_WORKFLOW.normalizePhone(primary.value);
  const changesPrimary=!!next&&next!==snapshot?.primary;
  $('customerPhoneChangeOptions').hidden=!changesPrimary;
  $('customerPhoneConsent').checked=false;
 });
 $('customerPhoneClose').addEventListener('click',()=>{if(!busy)dialog.close()});
 dialog.addEventListener('cancel',e=>{if(busy)e.preventDefault()});
 dialog.addEventListener('close',()=>{snapshot=null;form.reset();feedbackFor('')});
 form.addEventListener('submit',async e=>{
  e.preventDefault();
  if(!user||busy||!dialog.open||!snapshot||customer?.lead.id!==snapshot.id)return;
  const gen=epoch,id=snapshot.id;
  const data={primary:primary.value,additional:additional.value.split(/\r?\n/).map(line=>line.trim()).filter(Boolean),
   previous_primary:snapshot.primary,previous_additional:snapshot.additional,
   keep_previous:$('customerPhoneKeepPrevious').checked,consent:$('customerPhoneConsent').checked};
  const controls=dialog.querySelectorAll('button,input,textarea');
  busyState(true);
  controls.forEach(control=>control.disabled=true);
  feedbackFor('Menyimpan nombor telefon…');
  try{
   await sharedFlow?.flush();
   if(gen!==epoch||customer?.lead.id!==id)return;
   const reply=await request('save_phones',{lead_id:id,account_id:user.id,data});
   if(gen!==epoch||customer?.lead.id!==id)return;
   customer=reply.customer;
   resetHistory(true);renderProfile();attachSharedProfile();loadSalesDates();
   window.FARIS_CUSTOMER_WORKFLOW.notify(id);
   dialog.close();
   notice('Nombor telefon pelanggan disimpan.');
  }catch(error){
   if(gen!==epoch)return;
   feedbackFor(error.message,true);
   if(error.status===403){dialog.close();try{await refreshProfile()}catch{}notice(error.message,true)}
  }finally{
   controls.forEach(control=>control.disabled=false);
   if(gen===epoch)busyState(false);
  }
 });
}
let louRead=null;
function louDocuments(profile){
 const used=new Set((profile.lou_letters||[]).map(letter=>letter.file_id));
 return profile.files.filter(item=>!used.has(item.id)&&window.FARIS_CUSTOMER_LOU.supports(item));
}
function likelyLouDocuments(choices){
 return choices.filter(item=>/(^|[^a-z])l[ ._-]*o[ ._-]*u([^a-z]|$)|letter[ _-]+of[ _-]+undertaking|surat[ _-]+aku[ _-]*janji/i.test(item.original_name));
}
function readLouDocument(loadFile,deep=false){
 const controller=new AbortController();
 let timer;
 const reading=(async()=>{
  const file=await loadFile();
  if(file.size>20*1048576)throw Error('Fail melebihi 20 MB.');
  return window.FARIS_CUSTOMER_LOU.detect(file,{latest:insightCore.localDate(),signal:controller.signal,deep});
 })();
 return Promise.race([reading,new Promise((_,reject)=>{
  timer=setTimeout(()=>{const error=Error('Bacaan mengambil masa terlalu lama.');controller.abort(error);reject(error);},deep?55000:45000);
 })]).finally(()=>clearTimeout(timer));
}
function savedLouFile(id,retry=false){
 const same=louRead?.epoch===epoch&&louRead.lead===customer.lead.id&&louRead.id===id;
 if(!same||retry&&louRead.failedDownload){
  const entry={epoch,lead:customer.lead.id,id,failedDownload:false};
  entry.file=window.FARIS_INBOX_CLIENT.file(id).then(data=>data.file);
  void entry.file.catch(()=>{entry.failedDownload=true;});
  louRead=entry;
 }
 if(retry)louRead.result=null;
 return louRead;
}
function readSavedLou(id,retry=false){
 const entry=savedLouFile(id,retry);
 if(!entry.result){
  entry.result=readLouDocument(()=>entry.file,retry);
  // The profile and modal share the same authorized download and OCR run.
  void entry.result.catch(()=>{});
 }
 return entry;
}
async function scanAllLou(){
 if(!user)return;
 const generation=epoch,account=user.id,button=$('customerLouScanAll'),status=$('customerLouScanStatus');
 if(button.disabled)return;
 button.disabled=true;status.textContent='Mencari surat LOU dalam profil pelanggan…';
 let processed=0,dated=0,unreadable=0,failed=0;
 try{
  const {files}=await request('lou_scan_queue');
  const today=window.FARIS_INSIGHTS.localDate();
  for(const item of files){
   if(generation!==epoch)return;
   status.textContent='Membaca surat '+(processed+1)+' / '+files.length+'…';
   try{
    const found=await readLouDocument(async()=>(await window.FARIS_INBOX_CLIENT.file(item.file_id)).file);
    if(generation!==epoch)return;
    const date=found.date&&found.date<=today?found.date:'';
    await request('save_lou_scan',{account_id:account,data:{file_id:item.file_id,lead_id:item.lead_id,issued_on:date,issued_time:date?found.time:''}});
    if(date)dated++;else unreadable++;
   }catch{failed++;}
   processed++;
  }
  if(generation!==epoch)return;
  status.textContent=files.length?dated+' surat ada tarikh · '+unreadable+' perlu semakan · '+failed+' gagal dibaca.':'Semua surat dengan tarikh yang dapat dibaca sudah dikira.';
  if(customer)await refreshProfile();else await Promise.all([directory(),loadLoansWaiting()]);
 }catch(error){if(generation===epoch)status.textContent=error.message;}
 finally{if(generation===epoch)button.disabled=false;}
}
function renderLouLetters(){
 const letters=customer.lou_letters||[];
 const first=letters.find(letter=>letter.issued_on);
 const estimated=customer.lou_estimates?.[0];
 if(!first&&!estimated&&!$('customerLouDialog').open){
  const unconfirmed=letters.filter(letter=>letter.file_id);
  const likely=likelyLouDocuments(louDocuments(customer));
  if(unconfirmed.length===1)readSavedLou(unconfirmed[0].file_id);
  else if(!unconfirmed.length&&likely.length===1)readSavedLou(likely[0].id);
 }
 $('cpLou').disabled=busy||!!letters.length;
 if(letters.length)$('cpLou').checked=true;
 $('customerLouSummary').textContent=first?'Dikira sekali · '+louDateText(first.issued_on,first.issued_time):estimated?
  'Tarikh anggaran daripada surat · '+louDateText(estimated.issued_on,estimated.issued_time)+' · Belum disahkan':
  customer.profile.lou_received||letters.length?'LOU direkodkan · Sahkan tarikh terbit untuk kiraan mengikut tempoh.':'Belum ada LOU direkodkan.';
 document.querySelectorAll('[data-lou-open]').forEach(button=>{
  button.textContent=(customer.profile.lou_received||estimated)&&!letters.length?'Sahkan tarikh LOU':'+ Tambah LOU';
 });
 $('customerLouList').innerHTML=letters.map(letter=>'<article class="customer-file"><div><b>'+esc(letter.bank_name||'LOU')+'</b><small>'+esc(louDateText(letter.issued_on,letter.issued_time))+'</small>'+
  (letter.uploaded_at?'<small>'+esc((letter.file_name?letter.file_name+' · ':'')+'Dimuat naik '+when(letter.uploaded_at))+'</small>':'')+
  '</div><div class="customer-row-actions">'+(letter.file_id?'<button type="button" class="secondary" data-lou-preview="'+esc(letter.file_id)+'">Pratonton surat</button>':'')+
  '<button type="button" class="secondary" data-lou-edit="'+esc(letter.id)+'">Edit tarikh / bank</button></div></article>').join('');
}
function bindLouPreview(){
 const status=$('customerLouPreviewStatus'),body=$('customerLouPreviewBody'),tools=$('customerLouPreviewTools');
 const download=$('customerLouPreviewDownload'),previous=$('customerLouPreviewPrev'),next=$('customerLouPreviewNext');
 const pageLabel=$('customerLouPreviewPage'),larger=$('customerLouPreviewLarger'),smaller=$('customerLouPreviewSmaller');
 let version=0,rendered=0,page=1,zoom=1,source,filePromise,name='',label='',originalUrl='',imageUrl='';
 const report=detail=>{status.textContent=[label,name,detail].filter(Boolean).join(' · ')};
 function release(){
  version++;rendered++;page=1;zoom=1;
  if(source?.close)void source.close().catch(()=>{});
  source=null;filePromise=null;name=label='';
  for(const url of [originalUrl,imageUrl])if(url)URL.revokeObjectURL(url);
  originalUrl=imageUrl='';download.hidden=true;download.removeAttribute('href');download.removeAttribute('download');
  body.replaceChildren();body.hidden=true;tools.hidden=true;
  status.textContent='Belum ada fail dipilih.';
 }
 function applyZoom(){
  const element=body.firstElementChild;
  if(element)element.style.width=(zoom*100)+'%';
  smaller.disabled=zoom<=1;larger.disabled=zoom>=2.5;
 }
 async function render(){
  const seq=version,frame=++rendered;
  if(!source||source.kind==='unsupported')return;
  const pdf=source.kind==='pdf',text=source.kind==='text';
  tools.hidden=text;previous.hidden=next.hidden=pageLabel.hidden=!pdf;
  if(pdf){pageLabel.textContent='Halaman '+page+' / '+source.pages;previous.disabled=page<=1;next.disabled=page>=source.pages;}
  body.hidden=false;
  if(text){const content=document.createElement('pre');content.textContent=source.text;body.replaceChildren(content);return;}
  if(!pdf){
   const img=document.createElement('img');img.alt='Pratonton '+name;
   if(!imageUrl)imageUrl=URL.createObjectURL(source.blob);
   img.addEventListener('error',()=>{if(seq===version){body.hidden=true;tools.hidden=true;report('Pratonton tidak dapat dibuka.');}},{once:true});
   img.src=imageUrl;body.replaceChildren(img);applyZoom();return;
  }
  const canvas=document.createElement('canvas');canvas.setAttribute('aria-label','Pratonton halaman '+page);
  try{
   await source.render(page,canvas);
   if(seq!==version||frame!==rendered)return;
   body.replaceChildren(canvas);body.scrollTop=0;applyZoom();report();
  }catch{if(seq===version&&frame===rendered){body.replaceChildren();report('Halaman ini tidak dapat dipratonton.');}}
 }
 async function show(file,saved){
  if(file&&file===filePromise)return;
  release();
  if(!file)return;
  const seq=version;filePromise=file;
  label=saved?'Sudah dimuat naik':'Fail dipilih, belum dimuat naik';report('Memuatkan pratonton…');
  try{
   const documentFile=await file;
   if(seq!==version)return;
   name=documentFile.name;report('Memuatkan pratonton…');
   originalUrl=URL.createObjectURL(documentFile);download.href=originalUrl;download.download=name;download.hidden=false;
   const prepared=await window.FARIS_CUSTOMER_LOU.preview(documentFile);
   if(seq!==version){if(prepared.close)void prepared.close().catch(()=>{});return;}
   source=prepared;
   report(source.kind==='unsupported'?'Pratonton tidak disokong untuk format ini.':source.kind==='text'?'Pratonton teks':'');
   await render();
  }catch{if(seq===version){filePromise=null;report('Pratonton tidak dapat dibuka.');}}
 }
 previous.addEventListener('click',()=>{if(source?.kind==='pdf'&&page>1){page--;void render();}});
 next.addEventListener('click',()=>{if(source?.kind==='pdf'&&page<source.pages){page++;void render();}});
 smaller.addEventListener('click',()=>{zoom=Math.max(1,zoom-.25);applyZoom();});
 larger.addEventListener('click',()=>{zoom=Math.min(2.5,zoom+.25);applyZoom();});
 return {show,clear:release,markStored(){label='Sudah dimuat naik';report();}};
}

function bindCustomerLou(){
 const dialog=$('customerLouDialog'),form=$('customerLouForm'),file=$('customerLouFile'),existing=$('customerLouExisting');
 const date=$('customerLouDate'),time=$('customerLouTime'),bank=$('customerLouBank'),save=$('customerLouSave');
 const switchSource=$('customerLouSwitchSource'),retryRead=$('customerLouRetryRead'),letterPreview=bindLouPreview();
 let selection,version=0,fieldChanges=0;
 const feedback=(message,error=false)=>{const node=$('customerLouFeedback');node.textContent=message;node.classList.toggle('error',error)};
 function showUpload(show){
  $('customerLouUploadLabel').hidden=!show;
  $('customerLouExistingLabel').hidden=show||existing.options.length<2;
  switchSource.hidden=existing.options.length<2;
  switchSource.textContent=show?'Guna surat dalam profil':'Muat naik surat baharu';
 }
 function openLou(letter,approve=false){
  if(!customer||busy||dialog.open)return;
  form.reset();version++;fieldChanges=0;
  selection={lead:customer.lead.id,letter,linkedFile:null};
  const choices=louDocuments(customer);
  const likely=likelyLouDocuments(choices);
  const estimate=!letter?.issued_on&&(letter?customer.lou_estimates?.find(row=>row.file_id===letter.file_id):
   customer.lou_estimates?.find(row=>choices.some(file=>file.id===row.file_id)));
  existing.replaceChildren(new Option('Pilih surat LOU',''),...choices.map(item=>new Option(item.original_name,item.id)));
  showUpload(!choices.length);
  const names=[...new Set([...(customer.banks||[]).map(item=>item.bank_name),...catalogue.banks.map(([name])=>name)])];
  $('customerLouBankChoices').replaceChildren(...names.map(name=>new Option(name,name)));
  $('customerLouFileOptions').hidden=!!letter;
  const needsDate=(customer.profile.lou_received||likely.length>0||estimate)&&!(customer.lou_letters||[]).some(row=>row.issued_on);
  $('customerLouDialogTitle').textContent=approve?'Sahkan tarikh LOU':letter?'Edit LOU':needsDate?'Sahkan tarikh LOU':'Tambah LOU';
  date.required=approve;save.textContent=approve?'Sahkan LOU':'Simpan LOU';
  date.value=letter?.issued_on||'';time.value=letter?.issued_time?.slice(0,5)||'';bank.value=letter?.bank_name||'';
  retryRead.hidden=true;save.disabled=false;feedback('');dialog.showModal();
  if(estimate&&needsDate){
   if(!letter)existing.value=estimate.file_id;
   date.value=estimate.issued_on;time.value=estimate.issued_time?.slice(0,5)||'';
   readExisting({scan:false});
   feedback('Tarikh anggaran diambil daripada surat dalam profil. Semak tarikh sebelum simpan.');
  }else if(letter?.file_id)readExisting({scan:!letter.issued_on});
  else if(!letter&&likely.length===1){
   existing.value=likely[0].id;
   readExisting();
  }
 }
 async function readFile(entry,{saved=false,retry=false,scan=true}={}){
  if(!selection)return;
  const seq=++version,changes=fieldChanges;
  if(!retry)selection.linkedFile=null;
  void letterPreview.show(entry?.file,saved);
  if(scan&&!selection.letter&&!retry){date.value='';time.value='';}
  save.disabled=!!entry&&scan;retryRead.hidden=!entry;
  if(!entry){feedback('');return;}
  if(!scan)return;
  retryRead.disabled=true;
  feedback(saved?'Membaca tarikh terbit daripada surat dalam profil…':'Membaca tarikh terbit daripada fail baharu…');
  try{
   const detected=await entry.result;
   if(seq!==version||!dialog.open)return;
   if(changes===fieldChanges&&detected.date){date.value=detected.date;time.value=detected.time;}
   feedback(detected.ambiguous?'Tarikh atau masa perlu disemak pada surat.':detected.date?
    'Tarikh terbit dikesan. Semak pada surat sebelum simpan.':'Tarikh terbit belum dikesan. Semak pratonton atau cuba baca semula.');
  }catch(error){if(seq===version&&dialog.open)feedback(error.message+' Cuba baca semula atau isi tarikh pada surat.',true);}
  finally{if(seq===version&&dialog.open){save.disabled=false;retryRead.disabled=false;}}
 }
 document.querySelectorAll('[data-lou-open]').forEach(button=>button.addEventListener('click',()=>openLou()));
 $('customerLouList').addEventListener('click',e=>{
  const edit=e.target.closest('[data-lou-edit]'),view=e.target.closest('[data-lou-preview]');
  if(edit){const letter=customer?.lou_letters?.find(row=>row.id===edit.dataset.louEdit);if(letter)openLou(letter);}
  if(view&&!busy)preview(view.dataset.louPreview);
 });
 function readUpload(retry=false){
  existing.value='';
  const picked=file.files[0];
  if(!selection)return;
  if(!retry||!selection.localFile)selection.localFile=picked?Promise.resolve(picked):null;
  const local=selection?.localFile;
  void readFile(local?{file:local,result:readLouDocument(()=>local,retry)}:null,{retry});
 }
 file.addEventListener('change',()=>readUpload());
 function readExisting({retry=false,scan=true}={}){
  file.value='';const id=selection?.letter?.file_id||existing.value;
  const entry=id?(scan?readSavedLou(id,retry):savedLouFile(id)):null;
  void readFile(entry,{saved:true,retry,scan});
 }
 existing.addEventListener('change',()=>readExisting());
 switchSource.addEventListener('click',()=>{
  const upload=$('customerLouUploadLabel').hidden;
  showUpload(upload);
  if(upload)readUpload();else readExisting();
 });
 retryRead.addEventListener('click',()=>{if(file.files.length)readUpload(true);else readExisting({retry:true});});
 for(const field of [date,time])field.addEventListener('input',()=>{fieldChanges++;save.disabled=false;});
 $('customerLouClose').addEventListener('click',()=>{if(!busy)dialog.close()});
 dialog.addEventListener('cancel',e=>{if(busy)e.preventDefault()});
 dialog.addEventListener('close',()=>{version++;selection=null;letterPreview.clear();form.reset();feedback('');retryRead.disabled=false;});
 form.addEventListener('submit',async e=>{
  e.preventDefault();
  if(!user||busy||!dialog.open||!selection||selection.lead!==customer?.lead.id)return;
  if(time.value&&!date.value){feedback('Isi tarikh terbit sebelum memasukkan masa.',true);date.focus();return;}
  const draft=selection,gen=epoch,picked=file.files[0],existingId=existing.value;
  if(picked?.size>20*1048576){feedback('Fail melebihi 20 MB.',true);return;}
  const manual=!picked&&!existingId&&!draft.letter&&(customer.lou_letters||[]).find(letter=>!letter.uploaded_at);
  const letter=draft.letter||manual;
  const data={id:letter?.id,expected_updated_at:letter?.updated_at,file_id:existingId||undefined,bank_name:bank.value.trim(),issued_on:date.value,issued_time:time.value};
  version++;busyState(true);
  const controls=form.querySelectorAll('input,select,button');controls.forEach(control=>control.disabled=true);
  $('customerLouClose').disabled=true;feedback('Menyimpan LOU…');
  try{
   await sharedFlow?.flush();
   if(gen!==epoch||customer?.lead.id!==draft.lead)return;
   if(picked&&!draft.linkedFile){
    const result=await window.FARIS_INBOX_CLIENT.upload(picked,{customer_id:draft.lead,account_id:user.id,party:'HIRER',category:'OTHER'});
    const stored=result.files?.[0];
    if(!stored||stored.customer_id!==draft.lead)throw Error('Surat belum dipautkan kepada profil pelanggan.');
    draft.linkedFile=stored.id;letterPreview.markStored();
   }
   if(gen!==epoch||customer?.lead.id!==draft.lead)return;
   if(draft.linkedFile)data.file_id=draft.linkedFile;
   await mutate('save_lou',data,draft.lead);
   if(gen!==epoch||customer?.lead.id!==draft.lead)return;
   await refreshProfile();
   if(gen!==epoch||customer?.lead.id!==draft.lead)return;
   window.FARIS_CUSTOMER_WORKFLOW.notify(draft.lead);
   dialog.close();notice(data.issued_on?'LOU disimpan.':'LOU disimpan. Tarikh terbit masih perlu disahkan.');
  }catch(error){if(gen===epoch&&dialog.open)feedback(error.message,true);}
  finally{controls.forEach(control=>control.disabled=false);$('customerLouClose').disabled=false;if(gen===epoch)busyState(false);}
 });
 return openLou;
}
async function refreshProfile(force=false){
 if(!customer||!user)return;const gen=epoch,id=customer.lead.id,seq=++opening;
 let d;try{d=await request('get',{lead_id:id})}catch(e){if(gen===epoch&&customer?.lead.id===id&&e.status===403)forgetCustomer();throw e}if(gen!==epoch||seq!==opening||customer?.lead.id!==id)return;
 const sameStage=customer.profile.sales_status===d.customer.profile.sales_status&&customer.profile.lou_received===d.customer.profile.lou_received;
 customer=d.customer;resetHistory(sameStage);renderProfile(force||!dirty);if(sharedFlow&&!sharedFlow.dirty){sharedFlow.close();sharedFlow=null;attachSharedProfile()}if(tab==='history')loadHistory();loadSalesDates();
}
function profileValues(){
 const p=customer?.profile||{};
 const date=$('cpFollow').value,time=$('cpFollowTime').value;
 const timestamps={};
 if(customer?.lead){
  const fields=[['lead_received_at',$('cpReceived').value,p.lead_received_at],['delivered_at',$('cpDelivered').value,p.delivered_at]];
  for(const [key,value,old] of fields)if(value!==malaysiaInput(old))timestamps[key]=value||null;
  const next=date&&time?date+'T'+time:'';
  if(next!==profileFollowStamp(customer.lead,p)||(!next&&p.follow_up_due_at))timestamps.follow_up_due_at=next||null;
 }
 return {...timestamps,customer_name:$('cpName').value.trim(),model:$('cpModel').value.trim(),variant:$('cpVariant').value.trim(),colour:$('cpColour').value.trim(),sales_status:$('cpStatus').value,follow_up_at:$('cpFollow').value||null,next_action:$('cpNext').value.trim(),closure_reason:$('cpReason').value.trim(),guarantor_required:$('cpGuarantor').checked,lou_received:$('cpLou').checked,trade_in:$('cpTradeIn').checked,booking_status:p.booking_status||'none',booking_amount:p.booking_amount??null,selling_price:p.selling_price??null,deposit:p.deposit??null,loan_amount:p.loan_amount??null,expected_revision:editRevision,expected_lead_updated_at:editStamp};
}
async function runWrite(action,data,success,button=null){
 if(busy||!customer)return false;const gen=epoch,id=customer.lead.id;busyState(true);if(button)button.disabled=true;
 try{
  await sharedFlow?.flush();
  if(action==='save_profile'&&sharedFlow){
   data={...data,expected_revision:editRevision,expected_lead_updated_at:editStamp,
    selling_price:customer.profile.selling_price??null,deposit:customer.profile.deposit??null,loan_amount:customer.profile.loan_amount??null};
  }
  await mutate(action,data,id);if(gen!==epoch||customer?.lead.id!==id)return false;if(action==='save_profile')dirty=false;await refreshProfile();if(gen!==epoch)return false;notice(success);return true}
 catch(e){if(gen===epoch){notice(e.message,true);if(e.status===403){try{await refreshProfile()}catch{}}}return false}finally{if(gen===epoch){busyState(false);if(button)button.disabled=false}}
}
async function upload(){
 const files=[...$('customerUpload').files];if(!customer||busy||!files.length)return;
 const gen=epoch,id=customer.lead.id,party='HIRER',category='OTHER';let saved=0,linked=0;busyState(true);
 try{for(const file of files){if(gen!==epoch||customer?.lead.id!==id)return;if(file.size>20*1048576)throw Error(file.name+' melebihi 20 MB.');notice('Menyimpan '+(saved+1)+' / '+files.length+': '+file.name);if(window.FARIS_CUSTOMER_WORKFLOW&&sharedFlow){await sharedFlow.upload(file,party,category);saved++;linked++}
   else{const d=await window.FARIS_INBOX_CLIENT.upload(file);saved++;if(gen!==epoch)return;await mutate('link_files',{ids:d.files.map(f=>f.id),party,category},id);linked++}}
  if(gen===epoch)notice(linked+' dokumen disimpan dan dipautkan kepada customer.');
 }catch(e){if(gen===epoch)notice(linked+' fail dipautkan. '+(saved>linked?'Fail yang sudah diupload kekal dalam Fail Masuk. ':'')+e.message,true)}
 finally{if(gen===epoch){$('customerUpload').value='';busyState(false);try{await refreshProfile()}catch(e){notice(e.message,true)}}}
}
const fieldNames={lou_received:'LOU diterima',trade_in:'Trade In',sales_status:'Status jualan',colour:'Warna kereta',lead_received_at:'Lead diterima',delivered_at:'Serahan sebenar',follow_up_due_at:'Tarikh dan masa reminder',variant:'Varian',next_action:'Tindakan seterusnya',closure_reason:'Sebab',guarantor_required:'Perlu penjamin',booking_status:'Status booking',booking_amount:'Jumlah booking',selling_price:'Harga jualan',deposit:'Deposit',loan_amount:'Jumlah pinjaman',customer_name:'Nama',model:'Model',follow_up_at:'Follow-up'};
function displayField(key,value){if(value===null||value===undefined||value==='')return '—';if(['booking_amount','selling_price','deposit','loan_amount','amount','approved_amount'].includes(key))return money(value);if(key==='sales_status')return STATUSES[value]||value;if(key==='status')return BANKS[value]||value;if(key==='booking_status')return {none:'Belum booking',pending:'Belum dibayar',paid:'Dibayar',refunded:'Dipulangkan'}[value]||value;if(typeof value==='boolean')return value?'Ya':'Tidak';if(key==='follow_up_at')return day(value);if(['lead_received_at','delivered_at','follow_up_due_at'].includes(key))return when(value);return String(value)}
function historyDetail(event){
 const d=event.details||{};
 if(event.event_type==='lou_recorded')return '<p>'+esc((d.bank_name?d.bank_name+' · ':'')+louDateText(d.issued_on,d.issued_time))+'</p>';
 if(event.event_type==='shared_fields_updated')return '<p>Maklumat pelanggan dikemas kini.</p>';
 if(event.event_type==='profile_updated')return '<ul>'+Object.entries(fieldNames).filter(([k])=>JSON.stringify(d.before?.[k])!==JSON.stringify(d.after?.[k])).map(([k,label])=>'<li>'+label+': '+esc(displayField(k,d.before?.[k]))+' → '+esc(displayField(k,d.after?.[k]))+'</li>').join('')+'</ul>';
 if(event.event_type==='follow_up_completed'||event.event_type==='contact_recorded')return '<p>'+esc([d.bank,d.task,d.note].filter(Boolean).join(' · '))+'</p>';
 if(event.event_type==='note_added')return '<p>'+esc(d.note)+'</p>';
 if(event.event_type==='bank_updated'||event.event_type==='bank_removed'){
  const bank=d.after||d.before;
  const changed={...fieldNames,bank_name:'Bank',status:'Status bank',submitted_at:'Tarikh submit',submitted_time:'Masa submit',amount:'Jumlah dipohon',
   term_months:'Tempoh dipohon',approved_amount:'Jumlah lulus',approved_rate:'Kadar lulus',approved_term_months:'Tempoh lulus',
   officer_name:'Nama pegawai',officer_phone:'Telefon pegawai',selected:'Bank pilihan pelanggan',notes:'Catatan'};
  return '<p><b>'+esc(bank?.bank_name||'Bank')+'</b>'+ (d.previous_selected?' · Pilihan sebelumnya '+esc(d.previous_selected):'')+'</p><ul>'+
   Object.entries(changed).filter(([k])=>(d.before?.[k]??null)!==(d.after?.[k]??null))
    .map(([k,label])=>'<li>'+esc(label)+' · '+esc(displayField(k,d.before?.[k]))+' → '+esc(displayField(k,d.after?.[k]))+'</li>').join('')+'</ul>';
 }
 if(event.event_type==='phone_numbers_updated')return '<p>Nombor utama · '+esc(d.primary_before)+' → '+esc(d.primary_after)+'\nNombor tambahan · '+esc((d.additional_after||[]).join(', ')||'—')+'</p>';
 if(event.event_type==='documents_linked')return '<p>'+esc(PARTIES[d.party]+' / '+CATS[d.category])+'\n'+esc((d.files||[]).map(f=>f.name).join('\n'))+'</p>';
 if(event.event_type==='document_unlinked')return '<p>'+esc(d.name)+' · Fail asal kekal dalam Fail Masuk.</p>';
 if(event.event_type==='checklist_updated')return '<p>'+esc(PARTIES[d.party]+' / '+CATS[d.category])+': '+esc(({auto:'Automatik ikut fail',missing:'Belum diterima',received:'Diterima / disemak',replace:'Perlu ganti',not_required:'Tidak diperlukan'})[d.after]||d.after)+'</p>';
 if(['claimed','assigned','legacy_assignment'].includes(event.event_type))return '<p>Penerima: '+esc(d.assignee_name+' ('+d.assignee_code+')')+(event.event_type==='legacy_assignment'?'\nTarikh claim asal tidak direkodkan. Masa ini ialah masa rekod sejarah dimasukkan.':'')+'</p>';
 if(event.event_type==='status_updated')return '<p>Status WhatsApp: '+esc(WA[d.stage_before]||d.stage_before)+' → '+esc(WA[d.stage_after]||d.stage_after)+'</p>';
 if(event.event_type==='whatsapp_details_updated')return '<p>'+esc(d.note_changed?'Catatan sebelum: '+(d.notes_before||'—')+'\nCatatan selepas: '+(d.notes_after||'—'):'')+'\nFollow-up: '+esc(day(d.follow_up_before))+' → '+esc(day(d.follow_up_after))+'</p>';
 if(event.event_type==='lead_created')return '<p>Sumber: '+esc(d.source||'—')+'</p>';return '';
}
function renderHistory(){const labels={lou_recorded:'Maklumat LOU disimpan',phone_numbers_updated:'Nombor telefon dikemas kini',shared_fields_updated:'Maklumat pelanggan diselaraskan',profile_updated:'Profil dikemas kini',note_added:'Nota ditambah',bank_updated:'Permohonan bank dikemas kini',bank_removed:'Rekod bank dipadam',follow_up_completed:'Follow-up selesai',contact_recorded:'Pelanggan dihubungi',documents_linked:'Dokumen dipautkan / dikategorikan',document_unlinked:'Dokumen dinyahpaut',checklist_updated:'Checklist dokumen dikemas kini',claimed:'Nombor diclaim',assigned:'Customer diagihkan',legacy_assignment:'Rekod agihan lama',pm_confirmed:'PM disahkan oleh staff',whatsapp_opened:'WhatsApp dibuka',status_updated:'Status WhatsApp berubah',whatsapp_details_updated:'Catatan / follow-up WhatsApp berubah',lead_created:'Lead diwujudkan'};
 $('customerHistory').innerHTML=historyRows.length?historyRows.map(e=>'<article class="customer-history-item"><b>'+esc(labels[e.event_type]||e.event_type)+'</b><br><small>'+esc(when(e.created_at))+' · '+esc(e.actor_name?e.actor_name+' ('+e.actor_code+')':'Rekod sistem')+'</small>'+historyDetail(e)+'</article>').join(''):'<div class="empty">Belum ada sejarah untuk customer ini.</div>';$('customerHistoryMore').classList.toggle('hide',historyNext===null);
}
function resetHistory(keepSales=false){
 historySeq++;historyRows=[];historyNext=null;historyLoaded=false;historyPages.clear();if(!keepSales)salesEvents=null;
 $('customerHistory').textContent='';
 $('customerHistoryMore').classList.add('hide');
 $('customerHistoryMore').disabled=false;
 $('customerTimelineError').hidden=true;
}
function getHistoryPage(id,offset){
 if(!historyPages.has(offset)){
  const seq=historySeq;
  historyPages.set(offset,request('timeline',{lead_id:id,offset}).catch(error=>{
   if(seq===historySeq)historyPages.delete(offset);
   throw error;
  }));
 }
 return historyPages.get(offset);
}
async function loadHistory(append=false){
 if(!customer||$('customerHistoryMore').disabled||append&&historyNext===null)return;
 const seq=historySeq,id=customer.lead.id;
 $('customerHistoryMore').disabled=true;
 if(!append)$('customerHistory').textContent='Memuatkan sejarah pelanggan…';
 try{
  const page=await getHistoryPage(id,append?historyNext:0);
  if(seq!==historySeq)return;
  historyRows=append?[...historyRows,...page.events]:page.events;
  historyNext=page.next_offset;historyLoaded=true;renderHistory();
 }catch(error){
  if(seq!==historySeq)return;
  if(error.status===403)forgetCustomer();
  else if(append)notice(error.message,true);
  else $('customerHistory').textContent=error.message;
 }finally{if(seq===historySeq)$('customerHistoryMore').disabled=false}
}
async function loadSalesDates(){
 if(!customer)return;
 const seq=historySeq,id=customer.lead.id;
 try{
  const {events}=await request('sales_timeline',{lead_id:id});
  if(seq!==historySeq)return;
  salesEvents=events;
  $('customerTimelineError').hidden=true;
  renderSalesTimeline(customer.profile,customer.lead,salesEvents,customer.lou_letters);
 }catch(error){
  if(seq!==historySeq)return;
  if(error.status===403)forgetCustomer();
  else {
   $('customerTimelineError').hidden=false;
   if(salesEvents===null)showSalesDuration('Masa belum dapat dimuatkan');
  }
 }
}
async function loadPicker(append=false){
 if(!customer)return;const gen=epoch,id=customer.lead.id,seq=++pickerSeq;$('customerInboxLink').disabled=true;$('customerInboxMore').disabled=true;
 try{const d=await request('unlinked_files',{lead_id:id,search:$('customerInboxSearch').value,offset:append?pickerNext||0:0});if(gen!==epoch||seq!==pickerSeq||customer?.lead.id!==id)return;pickerRows=append?[...pickerRows,...d.files]:d.files;pickerNext=d.next_offset;if(!append)pickerSelected.clear();$('customerInboxList').innerHTML=pickerRows.length?pickerRows.map(f=>'<label><input type="checkbox" data-customer-inbox="'+esc(f.id)+'"><span>'+esc(f.original_name)+'<small>'+(f.byte_size/1048576).toFixed(2)+' MB'+(f.customer_name?' · Catatan lama: '+esc(f.customer_name):'')+'</small></span></label>').join(''):'<p class="customer-note-empty">Tiada fail yang belum dipautkan dalam paparan ini.</p>';
  $('customerInboxList').querySelectorAll('input').forEach(n=>n.checked=pickerSelected.has(n.dataset.customerInbox));$('customerInboxMore').classList.toggle('hide',pickerNext===null);$('customerInboxStatus').textContent=d.total+' fail tersedia · '+pickerSelected.size+' dipilih';
 }catch(e){if(gen===epoch&&seq===pickerSeq)$('customerInboxStatus').textContent=e.message}finally{if(gen===epoch&&seq===pickerSeq){$('customerInboxLink').disabled=false;$('customerInboxMore').disabled=false}}
}
function pickInbox(){if(!customer||busy)return;pickerMeta={party:'HIRER',category:'OTHER'};pickerRows=[];pickerNext=null;pickerSelected.clear();$('customerInboxSearch').value='';$('customerInboxList').innerHTML='';$('customerInboxDialog').showModal();loadPicker()}
function clearPreview(){previewSeq++;previewFile=null;if(previewUrl)URL.revokeObjectURL(previewUrl);previewUrl=null;$('customerPreviewBody').innerHTML='';$('customerPreviewTitle').textContent='Pratonton dokumen'}
async function preview(id){
 if(!customer)return;clearPreview();const gen=epoch,seq=previewSeq,leadId=customer.lead.id;const f=customer.files.find(f=>f.id===id);if(!f)return;$('customerPreviewTitle').textContent=f.original_name;$('customerPreviewStatus').textContent='Memuatkan fail asal…';$('customerPreviewDownload').disabled=true;$('customerPreview').showModal();
 try{const d=await window.FARIS_INBOX_CLIENT.file(id);if(gen!==epoch||seq!==previewSeq||customer?.lead.id!==leadId)return;previewFile=d.file;previewUrl=URL.createObjectURL(d.file);const type=d.file.type;
  if(type==='application/pdf'){const frame=document.createElement('iframe');frame.title='Pratonton '+f.original_name;frame.src=previewUrl;$('customerPreviewBody').append(frame)}
  else if(type.startsWith('image/')){const img=document.createElement('img');img.alt=f.original_name;img.src=previewUrl;img.onerror=()=>{if(seq===previewSeq)$('customerPreviewStatus').textContent='Format gambar ini tidak boleh dipratonton pada peranti ini. Download fail asal untuk membukanya.'};$('customerPreviewBody').append(img)}
  else if(type==='text/plain'){const pre=document.createElement('pre');pre.textContent=await d.file.text();if(gen!==epoch||seq!==previewSeq)return;$('customerPreviewBody').append(pre)}
  else $('customerPreviewBody').textContent='Pratonton untuk format ini belum tersedia. Download untuk buka dalam aplikasi dokumen.';
  $('customerPreviewStatus').textContent='Fail asal kekal disimpan.';$('customerPreviewDownload').disabled=false;
 }catch(e){if(gen===epoch&&seq===previewSeq)$('customerPreviewStatus').textContent=e.message}
}
function saveFile(file){const url=URL.createObjectURL(file),a=document.createElement('a');a.href=url;a.download=file.name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000)}
async function download(id,button){const gen=epoch;button.disabled=true;try{const d=await window.FARIS_INBOX_CLIENT.file(id);if(gen===epoch)saveFile(d.file)}catch(e){if(gen===epoch)notice(e.message,true)}finally{button.disabled=false}}
function compiler(){if(!customer||!selected.size||busy)return;const files=customer.files.filter(f=>selected.has(f.id));if(files.length>30||files.reduce((n,f)=>n+f.byte_size,0)>80*1048576)return notice('Pilih maksimum 30 fail dan 80 MB sekali untuk Compiler.',true);sessionStorage.setItem('faris_inbox_compiler_v1',JSON.stringify({ids:[...selected],account_id:user.id,created_at:Date.now()}));leaveForTool('COMPILER','&inbox=1')}
function forgetCustomer(){
 louRead=null;
 sharedFlow?.close();sharedFlow=null;
 opening++;customer=null;dirty=false;selected.clear();resetHistory();
 for(const id of ['customerPreview','customerInboxDialog','customerCaseDialog','customerBankDialog','customerActionDialog','customerPhoneDialog','customerLouDialog'])if($(id).open)$(id).close();clearPreview();
 for(const id of ['customerFiles','customerHistory','customerNotes','customerName','customerIdentity','customerAdditionalPhones','customerLouList','customerLouSummary','customerOwner','customerNextAction','customerSourceInfo','customerLegacyNotes'])$(id).textContent='';
 $('customerProfileForm').reset();$('customerCaseForm').reset();$('customerCaseFeedback').textContent='';$('customerNoteForm').reset();$('customerWhatsapp').removeAttribute('href');$('customerDetail').classList.add('hide');showCustomerList();
}
function reset(){
 clearLoansWaiting();
 louRead=null;louRegistryView=null;louRegistrySequence++;louRegistryOffset=null;louRegistrySearch='';
 $('customerLouRegistry').classList.add('hide');$('customerLouRegistryList').replaceChildren();$('customerLouRegistryList').setAttribute('aria-busy','false');$('customerLouRegistryMessage').textContent='';
 $('customerLouRegistrySearch').reset();$('customerLouRegistryMore').classList.add('hide');
 for(const tab of $('customerLouRegistryFilters').querySelectorAll('button span'))tab.textContent='';
 $('customerLouScanAll').disabled=false;$('customerLouScanStatus').textContent='';
 const createDialog=$('customerCreateDialog');
 if(createDialog.open)createDialog.close();
 $('customerCreateForm').reset();
 createDialog.querySelectorAll('button,input,select').forEach(control=>control.disabled=false);
 sharedFlow?.close();sharedFlow=null;epoch++;whatsappTrendListing++;$('whatsappTrendResult').innerHTML='';$('whatsappTrendResult').setAttribute('aria-busy','false');$('whatsappTrendContext').textContent='';$('whatsappTrendForm').reset();whatsappTrendPreset();$('customerInsightsResult').innerHTML='';$('customerInsightsContext').textContent='';listing++;opening++;pickerSeq++;user=null;customer=null;rows=[];next=null;resetHistory();selected.clear();pickerRows=[];pickerSelected.clear();operations.clear();linkHandoff=null;busy=false;dirty=false;
 for(const id of ['customerPreview','customerInboxDialog','customerCaseDialog','customerBankDialog','customerActionDialog','customerPhoneDialog','customerLouDialog'])if($(id).open)$(id).close();clearPreview();$('customerDetail').classList.add('hide');$('customersDirectory').classList.remove('hide');$('customersList').innerHTML='';$('customerFiles').innerHTML='';$('customerHistory').innerHTML='';$('customerNotes').innerHTML='';$('customerInboxList').innerHTML='';$('customerName').textContent='';$('customerIdentity').textContent='';$('customerAdditionalPhones').textContent='';$('customerLouList').textContent='';$('customerLouSummary').textContent='';$('customerOwner').textContent='';$('customerNextAction').textContent='';$('customerSourceInfo').textContent='';$('customerLegacyNotes').textContent='';$('customerWhatsapp').removeAttribute('href');$('customerProfileForm').reset();$('customerCaseForm').reset();$('customerCaseFeedback').textContent='';$('customerNoteForm').reset();$('customersFilterForm').reset();$('customerDateBasis').value='activity';$('customerReminders').open=false;$('customerReminderItems').replaceChildren();$('customerReminderCounts').textContent='';$('customerBankList').replaceChildren();$('customerBankForm').reset();$('customerActionForm').reset();$('customerActiveFilters').textContent='';$('customersTotal').textContent='';$('customerUpload').value='';$('customersNotice').classList.add('hide');$('customersLinkBanner').classList.add('hide');$('customersRefresh').disabled=false;busyState(false)}
const malaysiaFormDate=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kuala_Lumpur',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
function malaysiaInput(value){
 if(!value)return '';
 const date=new Date(value);if(Number.isNaN(date.getTime()))return '';
 const parts=Object.fromEntries(malaysiaFormDate.formatToParts(date).map(({type,value})=>[type,value]));
 return parts.year+'-'+parts.month+'-'+parts.day+'T'+parts.hour+':'+parts.minute;
}
function profileFollowStamp(lead,profile){
 const stamp=malaysiaInput(profile.follow_up_due_at);
 return stamp&&stamp.slice(0,10)===lead.follow_up_at?stamp:'';
}
function fillCatalogueSelect(id,placeholder,choices,saved=''){
 const field=$(id);
 const selected=saved??'';
 const options=[['',placeholder],...catalogue.optionsWithSaved(choices,selected)];
 if(field.options.length!==options.length||options.some(([value,label],index)=>{
  const current=field.options[index];
  return current.value!==value||current.text!==label;
 })){
  field.replaceChildren(...options.map(([value,label])=>new Option(label,value)));
 }
 if(field.value!==selected)field.value=selected;
}
function renderVehicleChoices(model='',variant='',colour=''){
 const vehicle=catalogue.vehicleFor(model);
 fillCatalogueSelect('cpModel','Pilih model',catalogue.vehicles.map(item=>[item.model,item.name]),model);
 fillCatalogueSelect('cpVariant',model?'Pilih varian':'Pilih model dahulu',vehicle?.variants||[],variant);
 fillCatalogueSelect('cpColour',model?'Pilih warna':'Pilih model dahulu',vehicle?.colours||[],colour);
}
function changeCustomerModel(){
 const previous=sharedFlow?.data.model??customer?.lead.model??'';
 const patch=catalogue.selectionAfterModelChange(previous,$('cpModel').value,$('cpVariant').value,$('cpColour').value);
 renderVehicleChoices(patch.model,patch.variant,patch.colour);
 if(sharedFlow)sharedFlow.queue(window.VSO_VARIANTS?.customerQuote(sharedFlow.data,patch)||patch);
}
function toggleDelivered(){
 $('customerDeliveredField').classList.toggle('hide',$('cpStatus').value!=='delivered');
}
function mobileFollow(row){
 if(!row.follow_up_at)return '';
 return '<small class="customer-mobile-follow">Follow-up · '+esc(row.follow_up_due_at?when(row.follow_up_due_at):day(row.follow_up_at))+'</small>';
}
function bankSummary(row){
 if(row.bank_count===undefined)return '';
 const n=Number(row.bank_count)||0;
 const label=n?n+' bank · '+Number(row.bank_processing)+' diproses · '+Number(row.bank_approved)+' lulus':'Tambah bank';
 return '<button type="button" class="customer-bank-summary'+(n?'':' no-banks')+'" data-customer-open="'+esc(row.id)+'" data-profile-target="banks">'+esc(label)+'</button>';
}
function renderReminders(queue){
 $('customerReminderCounts').textContent=countNumber(queue.today)+' hari ini · '+countNumber(queue.overdue)+' terlepas';
 const items=queue.items||[];
 $('customerReminderItems').innerHTML=items.length?
  '<ul class="customer-reminder-list">'+items.map(item=>'<li><button type="button" class="secondary" data-customer-open="'+esc(item.id)+'"'+
   (item.bank_id?' data-profile-target="banks" data-bank-target="'+esc(item.bank_id)+'"':'')+'><b>'+esc(item.customer_name+(item.bank_name?' · '+item.bank_name:''))+'</b> · '+
   esc(item.next_action||'Follow-up')+' · '+esc(item.due_at?when(item.due_at):day(item.due_date))+(item.staff_name?' · '+esc(item.staff_name):'')+'</button></li>').join('')+'</ul>'+
   (items.length===50?'<p class="muted small">50 reminder terawal. Guna tapisan Hari ini atau Terlepas untuk semak senarai penuh pelanggan.</p>':''):
  '<p class="muted small">Tiada reminder hari ini atau terlepas.</p>';
}
async function openLinkedCustomer(button){
 const id=button.dataset.customerOpen,gen=epoch;
 if(!await open(id))return;
 if(gen!==epoch||customer?.lead.id!==id)return;
 if(button.dataset.profileTarget)showTab(button.dataset.profileTarget);
 if(button.dataset.bankTarget)document.getElementById('customer-bank-'+button.dataset.bankTarget)?.scrollIntoView({block:'center'});
}
const bankFields={
 cbName:'bank_name',cbStatus:'status',cbOfficer:'officer_name',cbPhone:'officer_phone',cbSubmitted:'submitted_at',cbSubmittedTime:'submitted_time',
 cbAmount:'amount',cbTerm:'term_months',cbApprovedAmount:'approved_amount',cbRate:'approved_rate',cbApprovedTerm:'approved_term_months',
 cbDue:'follow_up_due_at',cbNext:'next_action',cbNotes:'notes'
};
let editingBank=null,trackingAction=null;
function renderBanks(banks){
 $('customerBankCount').textContent=banks.length;
 $('customerBankList').innerHTML=banks.length?banks.map(bank=>{
  const submitted=[bank.submitted_at?day(bank.submitted_at):'',bank.submitted_time?bank.submitted_time.slice(0,5)+' MYT':''].filter(Boolean).join(' · ');
  const offer=[bank.approved_amount==null?'':money(bank.approved_amount),bank.approved_rate==null?'':bank.approved_rate+'%',bank.approved_term_months?bank.approved_term_months+' bulan':''].filter(Boolean);
  const lines=submitted?['Submit · '+submitted]:[];
  if(bank.officer_name||bank.officer_phone)lines.push('Pegawai · '+[bank.officer_name,bank.officer_phone].filter(Boolean).join(' · '));
  if(bank.amount!=null||bank.term_months)lines.push('Dipohon · '+[bank.amount!=null?money(bank.amount):'',bank.term_months?bank.term_months+' bulan':''].filter(Boolean).join(' · '));
  if(offer.length)lines.push('Lulus · '+offer.join(' · '));
  if(['submitted','review','documents','approved','rejected'].includes(bank.status)&&bank.amount!=null&&customer?.profile.loan_amount!=null&&Number(bank.amount)!==Number(customer.profile.loan_amount)){
   lines.push('Loan dalam profil kini '+money(customer.profile.loan_amount)+' · Jumlah rekod bank '+money(bank.amount));
  }
  if(bank.next_action||bank.follow_up_due_at)lines.push([bank.next_action,bank.follow_up_due_at?when(bank.follow_up_due_at):''].filter(Boolean).join(' · '));
  if(bank.notes)lines.push(bank.notes);
  return '<article class="customer-bank" id="customer-bank-'+esc(bank.id)+'"><h4>'+esc(bank.bank_name)+'</h4><div class="customer-bank-meta"><span class="customer-status">'+esc(BANKS[bank.status]||bank.status)+'</span>'+
    (bank.selected?'<span class="customer-status">Bank pilihan pelanggan</span>':'')+'</div><p>'+esc(lines.join('\n'))+'</p>'+
    '<small>Kemas kini '+esc(when(bank.updated_at))+'</small><div class="customer-tracking-actions">'+
    '<button type="button" class="secondary" data-bank-edit="'+esc(bank.id)+'">Edit bank</button>'+
    (bank.follow_up_due_at?'<button type="button" class="secondary" data-bank-edit="'+esc(bank.id)+'" data-reschedule-bank>Jadual semula</button><button type="button" class="secondary" data-bank-finish="'+esc(bank.id)+'">Selesai follow-up</button>':'')+'</div></article>';
 }).join(''):'<p class="muted small">Belum ada permohonan bank.</p>';
}
function showBankEditor(bank=null,reschedule=false){
 if(!customer||busy)return;
 editingBank=bank;
 const quote=sharedFlow?.data??{...customer.profile,...customer.profile.shared_fields,model:customer.lead.model};
 $('customerBankForm').reset();
 fillCatalogueSelect('cbName','Pilih nama bank',catalogue.banks,bank?.bank_name);
 for(const [id,key] of Object.entries(bankFields)){
  let value=bank?.[key]??'';
  if(key==='status')value=value||'draft';
  if(key==='amount'&&!bank)value=quote.loan_amount??'';
  if(key==='term_months'&&!bank){
   const years=String(quote.loan_term??'').match(/^([1-9]|10)(?:\s*tahun)?$/i);
   if(years)value=Number(years[1])*12;
  }
  if(key==='follow_up_due_at')value=malaysiaInput(value);
  if(key==='submitted_time')value=value.slice(0,5);
  $(id).value=value;
 }
 $('cbSelected').checked=bank?.selected===true;
 const {loan_amount:loan,selling_price:selling}=quote;
 const car=[quote.model,quote.variant,quote.colour].filter(Boolean).join(' · ');
 $('customerBankQuote').textContent=[car,selling==null?'':'Harga jualan: '+money(selling),loan==null?'':'Loan dipohon: '+money(loan)].filter(Boolean).join(' · ');
 $('customerBankTitle').textContent=bank?'Edit '+bank.bank_name:'Tambah bank';
 $('customerBankFeedback').textContent='';
 $('customerBankOptional').open=reschedule||!!bank&&(bank.selected===true||Object.values(bankFields).some(key=>!['bank_name','status'].includes(key)&&bank[key]!==null&&bank[key]!==undefined&&bank[key]!==''));
 $('customerBankDialog').showModal();
 if(reschedule)$('cbDue').focus();
}
function showTrackingAction(action,bank=null){
 if(!customer||busy)return;
 if(dirty){notice('Simpan perubahan profil dahulu.',true);return}
 trackingAction={action,bank};
 $('customerActionForm').reset();
 $('customerActionTitle').textContent=action==='record_contact'?'Catat pelanggan dihubungi':bank?'Selesai follow-up '+bank.bank_name:'Selesai follow-up';
 $('customerActionFeedback').textContent='';
 $('customerActionDialog').showModal();
}
function bindTracking(){
 for(const id of ['customersBankStatus','cbStatus'])$(id).insertAdjacentHTML('beforeend',Object.entries(BANKS).map(([k,label])=>'<option value="'+k+'">'+label+'</option>').join(''));
 for(const id of ['customerDateBasis','customersFollow','customersBank','customersBankStatus'])$(id).addEventListener('change',()=>directory());
 $('customerReminders').addEventListener('click',e=>{
  const button=e.target.closest('[data-tracking-filter]');if(!button)return;
  $('customersFilterForm').reset();$('customerDateBasis').value='activity';$('customerInsightsPeriod').value='all';insightPreset();
  $('customersFollow').value=button.dataset.trackingFilter;
  directory().then(()=>{if(user&&!customer)$('customerListHeading').scrollIntoView({block:'start',behavior:'smooth'})});
 });
 $('cpModel').addEventListener('change',changeCustomerModel);
 $('cpStatus').addEventListener('change',toggleDelivered);
 $('customerAddBank').addEventListener('click',()=>showBankEditor());
 $('customerBankClose').addEventListener('click',()=>$('customerBankDialog').close());
 $('customerBankDialog').addEventListener('close',()=>{editingBank=null;$('customerBankForm').reset()});
 $('customerBankList').addEventListener('click',e=>{
  const button=e.target.closest('[data-bank-edit],[data-bank-finish]');if(!button)return;
  const bank=customer?.banks?.find(b=>b.id===(button.dataset.bankEdit||button.dataset.bankFinish));if(!bank)return;
  if(button.dataset.bankEdit)showBankEditor(bank,button.hasAttribute('data-reschedule-bank'));else showTrackingAction('complete_follow_up',bank);
 });
 $('customerBankForm').addEventListener('submit',async e=>{
  e.preventDefault();if(!customer||busy)return;
  const data=Object.fromEntries(Object.entries(bankFields).map(([id,key])=>[key,$(id).value.trim()]));
  data.selected=$('cbSelected').checked;
  if(editingBank){data.id=editingBank.id;data.expected_updated_at=editingBank.updated_at}
  if(await runWrite('save_bank',data,'Permohonan bank disimpan.'))$('customerBankDialog').close();
  else $('customerBankFeedback').textContent=$('customersNotice').textContent;
 });
 $('customerRecordContact').addEventListener('click',()=>showTrackingAction('record_contact'));
 $('customerFinishFollow').addEventListener('click',()=>showTrackingAction('complete_follow_up'));
 $('customerRescheduleFollow').addEventListener('click',()=>{$('cpFollow').focus();$('cpFollow').scrollIntoView({block:'center'})});
 $('customerActionClose').addEventListener('click',()=>$('customerActionDialog').close());
 $('customerActionDialog').addEventListener('close',()=>{trackingAction=null;$('customerActionForm').reset()});
 $('customerActionForm').addEventListener('submit',async e=>{
  e.preventDefault();if(!trackingAction||!customer||busy)return;
  const {action,bank}=trackingAction;
  const data={note:$('customerActionNote').value};
  if(action==='complete_follow_up')Object.assign(data,bank?{id:bank.id,expected_updated_at:bank.updated_at}:
   {expected_revision:customer.profile.revision,expected_lead_updated_at:customer.lead.updated_at});
  if(await runWrite(action,data,action==='record_contact'?'Hubungan direkodkan.':'Follow-up ditandakan selesai.'))$('customerActionDialog').close();
  else $('customerActionFeedback').textContent=$('customersNotice').textContent;
 });
}
window.FARIS_CUSTOMERS={onLogin(account){reset();user=account;$('customersStaff').classList.toggle('hide',user.role!=='admin')},onLogout:reset,confirmWhatsAppConsent,onWhatsappShow:loadWhatsappTrend,onShow(){const params=new URLSearchParams(location.search),target=params.get('customer');if(target&&/^[a-f0-9-]{36}$/i.test(target)){const requestedTab=params.get('customer_tab');params.delete('customer');params.delete('customer_tab');history.replaceState(null,'',location.pathname+(params.size?'?'+params:'')+location.hash);open(target).then(()=>{if(customer?.lead.id===target&&requestedTab==='documents')showTab('documents')});return}if(customer){const gen=epoch;Promise.resolve(sharedFlow?.flush()).then(()=>refreshProfile()).catch(e=>{if(gen===epoch)notice(e.message,true)})}else showCustomerList()},open,
 linkFromInbox(data){if(!user||busy||!data.ids?.length)return;louRegistryView=null;louRegistrySequence++;$('customerLouRegistry').classList.add('hide');linkHandoff=data;sharedFlow?.flush().then(()=>{if(!customer){sharedFlow?.close();sharedFlow=null}}).catch(e=>notice(e.message,true));customer=null;dirty=false;$('customerDetail').classList.add('hide');$('customersDirectory').classList.remove('hide');window.FARIS_NAV.show('customers');renderDirectory()}};
document.addEventListener('DOMContentLoaded',()=>{
 if(window.FARIS_CUSTOMER_WORKFLOW&&window.FARIS_APPLICATION_CORE)mountSharedProfile();
 insightPreset();whatsappTrendPreset();bindTracking();bindCustomerCreation();
 bindCustomerPhones();
 bindLouRegistry(bindCustomerLou());
 $('customerLoansWaitingMore').addEventListener('click',()=>loadLoansWaiting(true));
 window.setInterval(updateLoanAges,60000);
 const tickSales=()=>{
  if(!user||document.hidden||$('workspace-customers').hidden)return;
  if(customer&&!$('customerDetail').classList.contains('hide'))updateSalesClock();
  else if(!$('customersDirectory').classList.contains('hide'))updateDirectorySalesClocks(Date.now());
 };
 window.setInterval(tickSales,1000);
 document.addEventListener('visibilitychange',()=>{updateLoanAges();tickSales()});
 document.querySelectorAll('[data-customer-tool]').forEach(button=>button.addEventListener('click',()=>leaveForTool(button.dataset.customerTool)));
 for(const id of Object.keys(sharedProfileFields)){
  if(id==='cpModel')continue;
  const key=sharedProfileFields[id];
  const financial=['selling_price','otr_price','insurance_amount','rebate_amount','deposit','loan_amount'].includes(key);
  if(!financial&&!['variant','colour'].includes(key))$(id)?.addEventListener('input',e=>sharedFlow?.queue({[key]:e.target.value}));
  else {
   const save=e=>{
    if(!sharedFlow||!e.target.validity.valid)return;
    const value=financial?(e.target.value===''?null:Number(e.target.value)):e.target.value.trim();
    const patch={[key]:value};
    sharedFlow.queue(window.VSO_VARIANTS?.customerQuote(sharedFlow.data,patch)||patch);
    renderSharedValues(sharedFlow.data);
   };
   $(id)?.addEventListener('change',save);
  }
 }
 window.addEventListener('focus',()=>sharedFlow?.refresh());
 $('whatsappTrendForm').addEventListener('submit',e=>{e.preventDefault();loadWhatsappTrend()});
 $('whatsappWeekDate').addEventListener('change',loadWhatsappTrend);
 $('whatsappWeekPrevious').addEventListener('click',()=>whatsappShiftWeek(-1));
 $('whatsappWeekNext').addEventListener('click',()=>whatsappShiftWeek(1));
 $('whatsappWeekCurrent').addEventListener('click',()=>{whatsappTrendPreset();loadWhatsappTrend()});
 $('customersClearFilters').addEventListener('click',()=>{
  $('customersFilterForm').reset();$('customerDateBasis').value='activity';$('customerInsightsPeriod').value='all';insightPreset();directory();
 });
 $('customerInsightReset').addEventListener('click',()=>{$('customersFilterForm').reset();directory()});
 $('customerLouScanAll').addEventListener('click',scanAllLou);
 $('customerInsightsResult').addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;if(b.hasAttribute('data-insight-bucket')){$('customersBucket').value=$('customersBucket').value===b.dataset.insightBucket?'':b.dataset.insightBucket}else if(b.hasAttribute('data-insight-model')){$('customersModel').value=b.dataset.insightModel;const v=$('customersVariant');if(![...v.options].some(o=>o.value===b.dataset.insightVariant))v.add(new Option(JSON.parse(b.dataset.insightVariant)||'Varian belum diisi',b.dataset.insightVariant));v.value=b.dataset.insightVariant}else if(b.hasAttribute('data-insight-colour')){$('customersColour').value=b.dataset.insightColour}else if(b.hasAttribute('data-insight-status')){$('customersStatus').value=b.dataset.insightStatus}else return;directory().then(()=>{if(user)$('customerListHeading').scrollIntoView({behavior:'smooth',block:'start'})})});
 $('customerInsightsForm').addEventListener('submit',e=>{e.preventDefault();loadInsights()});
 $('customerInsightsPeriod').addEventListener('change',()=>{if($('customerInsightsPeriod').value!=='custom'){insightPreset();loadInsights()}});
 for(const id of ['customerInsightsFrom','customerInsightsTo'])$(id).addEventListener('change',()=>{$('customerInsightsPeriod').value='custom';loadInsights()});
 $('customerInsightsGroup').addEventListener('change',loadInsights);

 for(const id of ['customersStatus','cpStatus','customerCaseStatus'])$(id).insertAdjacentHTML('beforeend',Object.entries(STATUSES).map(([v,label])=>
  '<option value="'+v+'">'+(v==='bank_submitted'&&id!=='customersStatus'?salesLabels[v]:label)+'</option>').join(''));

 document.addEventListener('click',e=>{const b=e.target.closest('[data-customer-open]');if(b)openLinkedCustomer(b)});
 $('customersFilterForm').addEventListener('submit',e=>{e.preventDefault();directory()});for(const id of ['customersStatus','customersVariant','customersColour','customersBucket','customersStaff'])$(id).addEventListener('change',()=>directory());$('customersModel').addEventListener('change',()=>{$('customersVariant').value='';$('customersColour').value='';directory()});$('customersMore').addEventListener('click',()=>directory(true));
 $('customersRefresh').addEventListener('click',async()=>{if(busy)return;try{if(customer){if((dirty||sharedFlow?.dirty)&&!confirm('Buang perubahan belum disimpan dan refresh profil?'))return;sharedFlow?.close();sharedFlow=null;await refreshProfile(true);attachSharedProfile()}else await showCustomerList()}catch(e){notice(e.message,true)}});
 $('customerBack').addEventListener('click',async()=>{if(busy||dirty&&!confirm('Tinggalkan perubahan profil yang belum disimpan?'))return;try{await sharedFlow?.flush()}catch(error){notice(error.message,true);return}sharedFlow?.close();sharedFlow=null;opening++;customer=null;louRead=null;dirty=false;resetHistory();$('customerDetail').classList.add('hide');showCustomerList()});
 $('customersLinkCancel').addEventListener('click',()=>{linkHandoff=null;renderDirectory();loadLoansWaiting()});
 $('customersList').addEventListener('click',async e=>{const b=e.target.closest('[data-customer-link-target]');if(!b||!linkHandoff||busy)return;const handoff=linkHandoff,gen=epoch;b.disabled=true;busy=true;try{await mutate('link_files',{ids:handoff.ids,party:handoff.party,category:handoff.category},b.dataset.customerLinkTarget);if(gen!==epoch)return;linkHandoff=null;$('customersLinkBanner').classList.add('hide');busy=false;await open(b.dataset.customerLinkTarget);showTab('documents');notice('Fail telah dipautkan kepada profil customer.');window.FARIS_INBOX?.onShow?.()}catch(err){if(gen===epoch)notice(err.message,true)}finally{if(gen===epoch){busy=false;b.disabled=false}}});
 document.querySelectorAll('[data-customer-tab]').forEach(b=>b.addEventListener('click',()=>showTab(b.dataset.customerTab)));
 document.addEventListener('invalid',e=>{if(e.target.form?.id==='customerProfileForm'){const panel=e.target.closest('[data-customer-panel]');if(panel)showTab(panel.dataset.customerPanel)}},true);
 document.addEventListener('input',e=>{if(customer&&(e.target.form?.id==='customerProfileForm')&&(!sharedFlow||!sharedProfileFields[e.target.id]))dirty=true});$('cpStatus').addEventListener('change',reasonRequired);
 $('customerProfileForm').addEventListener('submit',e=>{e.preventDefault();if($('cpFollowTime').value&&!$('cpFollow').value){notice('Pilih tarikh untuk masa follow-up.',true);$('cpFollow').focus();return}runWrite('save_profile',profileValues(),'Profil customer disimpan.')});
 $('customerNoteForm').addEventListener('submit',async e=>{e.preventDefault();if(await runWrite('add_note',{note:$('customerNote').value.trim()},'Nota ditambah ke profil dan sejarah.'))$('customerNote').value=''});
 $('customerStatusBadge').addEventListener('click',openCaseStatus);
 document.addEventListener('click',async e=>{const b=e.target.closest('[data-customer-status-open]');if(!b||busy)return;const gen=epoch,id=b.dataset.customerStatusOpen;await open(id);if(gen===epoch&&customer?.lead.id===id)openCaseStatus()});
 $('customerCaseClose').addEventListener('click',()=>$('customerCaseDialog').close());$('customerCaseCancel').addEventListener('click',()=>$('customerCaseDialog').close());$('customerCaseStatus').addEventListener('change',caseReasonRequired);
 $('customerCaseForm').addEventListener('submit',async e=>{
  e.preventDefault();if(!customer||busy)return;
  const gen=epoch,id=customer.lead.id;$('customerCaseFeedback').textContent='Menyimpan status…';
  if(await runWrite('save_profile',caseStatusValues(),'Status kes dikemas kini dan direkodkan dalam Sejarah.')){if(gen===epoch&&customer?.lead.id===id)$('customerCaseDialog').close()}
  else if(gen===epoch&&customer?.lead.id===id)$('customerCaseFeedback').textContent=$('customersNotice').textContent||'Status belum disimpan. Cuba lagi.';
 });
 $('customerUploadButton').addEventListener('click',()=>$('customerUpload').click());$('customerUpload').addEventListener('change',upload);$('customerPickInbox').addEventListener('click',pickInbox);$('customerOpenCompiler').addEventListener('click',compiler);
 $('customerFiles').addEventListener('change',e=>{const id=e.target.dataset.customerFile;if(id){e.target.checked?selected.add(id):selected.delete(id);selection()}});
 $('customerFiles').addEventListener('click',e=>{const p=e.target.closest('[data-customer-preview]'),d=e.target.closest('[data-customer-download]'),u=e.target.closest('[data-customer-unlink]');if(p)preview(p.dataset.customerPreview);if(d)download(d.dataset.customerDownload,d);if(u&&confirm('Nyahpaut fail daripada customer ini? Fail asal kekal dalam Fail Masuk.'))runWrite('unlink_file',{id:u.dataset.customerUnlink},'Fail dinyahpaut. Fail asal kekal dalam Fail Masuk.')});
 $('customerHistoryMore').addEventListener('click',()=>loadHistory(true));
 $('customerInboxSearchForm').addEventListener('submit',e=>{e.preventDefault();loadPicker()});$('customerInboxMore').addEventListener('click',()=>loadPicker(true));$('customerInboxClose').addEventListener('click',()=>$('customerInboxDialog').close());$('customerInboxDialog').addEventListener('close',()=>{pickerSeq++;pickerSelected.clear();$('customerInboxList').innerHTML=''});
 $('customerInboxList').addEventListener('change',e=>{const id=e.target.dataset.customerInbox;if(id){e.target.checked?pickerSelected.add(id):pickerSelected.delete(id);$('customerInboxStatus').textContent=pickerSelected.size+' fail dipilih'}});
 $('customerInboxLink').addEventListener('click',async()=>{if(!pickerSelected.size||busy)return;$('customerInboxLink').disabled=true;try{if(await runWrite('link_files',{ids:[...pickerSelected],...pickerMeta},'Fail dipautkan kepada profil customer.'))$('customerInboxDialog').close()}finally{$('customerInboxLink').disabled=false}});
 $('customerPreviewClose').addEventListener('click',()=>$('customerPreview').close());$('customerPreview').addEventListener('close',clearPreview);$('customerPreviewDownload').addEventListener('click',()=>{if(previewFile&&user)saveFile(previewFile)});
 $('customerWhatsAppConsent').addEventListener('click',async()=>{
  if(!customer||busy||customer.lead.consent_confirmed)return;
  if(dirty){notice('Simpan perubahan profil dahulu sebelum mengesahkan izin.',true);return;}
  const gen=epoch,id=customer.lead.id;
  busyState(true);
  try{
   await sharedFlow?.flush();
   if(gen!==epoch||customer?.lead.id!==id)return;
   if(await confirmWhatsAppConsent(customer.lead)&&gen===epoch){
    await refreshProfile();
    if(gen===epoch)notice('Izin WhatsApp direkodkan.');
   }
  }catch(error){if(gen===epoch)notice(error.message,true);}
  finally{if(gen===epoch)busyState(false);}
 });
 $('customerWhatsapp').addEventListener('click',e=>{if(!customer?.lead.consent_confirmed){e.preventDefault();return}const gen=epoch;request('opened',{lead_id:customer.lead.id},'lead-hub').catch(err=>{if(gen===epoch)notice(err.message,true)})});
});
})();
