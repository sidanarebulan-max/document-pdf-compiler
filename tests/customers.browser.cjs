const uiAsset=require('./ui-assets.cjs');
const {chromium}=require('playwright');
const {PDFDocument}=require('pdf-lib');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64');
const leadId='00000000-0000-4000-8000-000000000001',manualId='00000000-0000-4000-8000-000000000002',fileId='10000000-0000-4000-8000-000000000001',unlinkedId='10000000-0000-4000-8000-000000000002',uploadId='10000000-0000-4000-8000-000000000003';
(async()=>{const browser=await chromium.launch({headless:true,executablePath:process.env.FARIS_TEST_CHROMIUM_PATH||undefined,args:['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--disable-gpu-sandbox']});
try{for(const role of ['staff','admin'])for(const mobile of [true,false]){
 const user={id:'00000000-0000-4000-8000-000000000009',role,display_name:'Faris Test',staff_code:role==='admin'?'FARIS01':'SAZ0001'};
 let revoked=false,tick=0,events=[],allFiles=[{id:fileId,customer_id:leadId,original_name:'IC-customer.png',mime_type:'image/png',byte_size:png.length,party:'HIRER',category:'IC',created_at:'2026-10-28T01:00:00Z'},{id:unlinkedId,customer_id:null,original_name:'Penyata-bank.png',mime_type:'image/png',byte_size:png.length,party:'HIRER',category:'BANK',created_at:'2026-10-28T01:00:00Z'}];
 const customer={lead:{id:leadId,customer_name:'Customer Ujian',phone_e164:'60100000111',model:'e.MAS 5',source:'Browser Test',stage:'claimed',notes:'Catatan WhatsApp asal',consent_confirmed:true,assigned_id:user.id,follow_up_at:null,created_at:'2026-10-28T01:00:00Z',updated_at:'2026-10-28T01:00:00Z'},profile:{lead_id:leadId,sales_status:'new',variant:'Premium',colour:'White',lou_received:false,trade_in:false,next_action:'',closure_reason:'',guarantor_required:false,booking_status:'none',booking_amount:null,selling_price:null,deposit:null,loan_amount:null,revision:0},staff:user,files:[],banks:[],checklist:[],notes:[]};
 const {validate}=await import('../supabase/functions/lead-hub-customers/validation.mjs');
 let manualCustomer,createCalls=0,consentCalls=0,pmCalls=0,louUploads=0,louReads=0;
 const salesMarks=[];
 const loanMark=new Date(Date.now()-((4*24+2)*60+10)*60000).toISOString();
 const legacyId='60000000-0000-4000-8000-000000000001';
 const ctx=await browser.newContext({viewport:mobile?{width:390,height:844}:{width:1400,height:1000},isMobile:mobile,hasTouch:mobile,acceptDownloads:true});await ctx.addInitScript(()=>localStorage.setItem('faris_lead_hub_session_v2','customer-fixture-session'));
 const page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async route=>{
  const req=route.request(),url=new URL(req.url());if(await uiAsset(route,url))return;
  if(url.hostname==='customers.test'){
   const f=url.pathname.slice(1);if(/^(staff\.html|staff\.css|staff-gallery\.css|staff-gallery\.js|staff-customers\.css|staff-customers\.js|customer-insights-core\.js|customer-lou\.js|customer-catalogue\.js|customer-workflow\.js|application-form-core\.js|staff-navigation\.js|staff-passcode\.js|telegram-hub\.js|inbox-client\.js|staff-inbox\.js)$/.test(f))return route.fulfill({contentType:f.endsWith('html')?'text/html':f.endsWith('css')?'text/css':'text/javascript',body:fs.readFileSync(path.join(process.cwd(),f))});
  }
  if(/\/pdf(?:\.worker)?\.min\.js$/.test(url.pathname))return route.fulfill({contentType:'text/javascript',body:fs.readFileSync(require.resolve('pdfjs-dist/build/'+path.basename(url.pathname)))});
  if(url.pathname.endsWith('/tesseract.min.js'))return route.fulfill({contentType:'text/javascript',body:"window.Tesseract={createWorker:async()=>{let mode;return {setParameters:async p=>{mode=p.tessedit_pageseg_mode},recognize:async()=>({data:{text:mode==='3'?'Logo tanpa tarikh':'Tarikh surat: 02Dis-2026'}}),terminate:async()=>{}}}}"});
  if(url.hostname==='files.test')return route.fulfill({contentType:'image/png',headers:{'Access-Control-Allow-Origin':'*'},body:png});
  if(url.hostname.endsWith('.supabase.co')){
   const headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization,content-type','Access-Control-Allow-Methods':'POST'};if(req.method()==='OPTIONS')return route.fulfill({status:204,headers});
   const b=url.searchParams.has('action')?{action:url.searchParams.get('action')}:req.postDataJSON();let result;
   if(url.pathname.endsWith('/lead-hub-customers')){
    if(revoked&&b.action==='get')return route.fulfill({status:403,contentType:'application/json',headers,body:JSON.stringify({ok:false,error:'Profile access changed'})});
    customer.files=allFiles.filter(f=>f.customer_id===leadId);
    if(b.action==='loans_awaiting_lou'){
     const active=customer.profile.sales_status==='bank_submitted'&&!customer.profile.lou_received;
     result={ok:true,total:active?1:0,records:active?[{id:leadId,customer_name:customer.lead.customer_name,
      model:customer.lead.model,sales_status:customer.profile.sales_status,marked_at:loanMark}]:[],next_offset:null};
    }
    else if(b.action==='lou_registry'){
     const letter=customer.lou_letters?.find(row=>row.issued_on),estimate=customer.lou_estimates?.[0];
     const status=letter&&role==='admin'?'confirmed':letter||estimate?'detected':'undated';
     const nameMatches=!b.search||customer.lead.customer_name.toLowerCase().includes(b.search.toLowerCase());
     const found={id:leadId,customer_name:customer.lead.customer_name,model:customer.lead.model,staff_name:user.display_name,status,
      letter_id:letter?.id,issued_on:letter?.issued_on||estimate?.issued_on,date_source:letter?'staff':estimate?'system':null};
     const matched=nameMatches&&(!b.from||found.issued_on>=b.from)&&(!b.to||found.issued_on<=b.to);
     result={ok:true,counts:{all:matched?1:0,confirmed:0,detected:0,undated:0,...(matched?{[status]:1}:{})},
      records:matched&&(b.status==='all'||b.status===status)?[found]:[],next_offset:null};
    }
    else if(b.action==='lou_scan_queue')result={ok:true,files:[{file_id:legacyId,lead_id:leadId,can_retry:false}]};
    else if(b.action==='save_lou_scan'){
     assert.equal(b.account_id,user.id);
     const scan=validate(b.action,b.data);
     assert.equal(scan._file,legacyId);
     customer.lou_estimates=[{file_id:scan._file,issued_on:scan._date,issued_time:scan._time}];
     result={ok:true};
    }
    else if(b.action==='list')result={ok:true,customers:[{...customer.lead,...customer.profile,id:leadId,staff_name:user.display_name,staff_code:user.staff_code,doc_count:customer.files.length}],total:1,next_offset:null,staff:[user],models:[{model:'e.MAS 5'}]};
    else if(b.action==='dashboard'){
     const row={...customer.lead,...customer.profile,id:leadId,staff_name:user.display_name,staff_code:user.staff_code,doc_count:customer.files.length},norm=s=>String(s||'').trim().toLowerCase(),outcome=['on_hold','cancelled'].includes(row.sales_status)?'inactive':row.sales_status==='delivered'?'delivered':row.lou_received?'lou':'pending';
     const confirmed=customer.lou_letters?.find(letter=>letter.issued_on);
     const estimate=!confirmed&&customer.lou_estimates?.[0];
     if(b.sales_timing)row.sales_timing={
      created_at:customer.lead.created_at,lead_received_at:customer.profile.lead_received_at,
      delivered_at:customer.profile.delivered_at,sales_status:customer.profile.sales_status,
      lou_received:customer.profile.lou_received,events:salesMarks
     };
     const needsReview=(row.lou_received||!!estimate)&&!confirmed;
     if(estimate){row.lou_estimated=true;row.lou_issued_on=estimate.issued_on;row.lou_issued_time=estimate.issued_time;}
     const base=(!b.model||row.model===b.model)&&(b.variant==null||norm(row.variant)===b.variant)&&(b.colour==null||norm(row.colour)===b.colour)&&(!b.status||row.sales_status===b.status),visible=base&&(!b.bucket||(b.bucket==='lou_review'?needsReview:b.bucket==='lou_estimated'?!!estimate:b.bucket==='trade_in'?row.trade_in:outcome===b.bucket)),n=visible?1:0;
     result={ok:true,customers:visible?[row]:[],total:n,next_offset:null,options:{models:[{model:row.model}],variants:[{value:norm(row.variant),label:row.variant}],colours:[{value:norm(row.colour),label:row.colour}],staff:[user]},insights:{total:n,stats:{total:base?1:0,lou:base&&(outcome==='lou'||estimate)?1:0,lou_confirmed:base&&confirmed?1:0,lou_estimated:base&&estimate?1:0,lou_review:base&&needsReview?1:0,delivered:base&&outcome==='delivered'?1:0,pending:base&&outcome==='pending'?1:0,trade_in:base&&row.trade_in?1:0,on_hold:0,cancelled:0},vehicles:visible?[{model:row.model,variant:norm(row.variant),label:row.model+' · '+row.variant,value:1}]:[],colours:visible?[{key:norm(row.colour),label:row.colour,value:1}]:[],statuses:visible?[{label:row.sales_status,value:1}]:[],trend:visible?[{bucket:'2026-10-28',total:1,lou:outcome==='lou'?1:0,delivered:outcome==='delivered'?1:0,pending:outcome==='pending'?1:0,trade_in:row.trade_in?1:0}]:[],generated_at:'2026-10-30T01:00:00Z'}};
    }
    else if(b.action==='insights')result={ok:true,insights:{total:1,confirm:0,pending:1,on_hold:0,cancelled:0,coloured:0,missing_colour:1,colours:[{label:'Belum diisi',value:1}],models:[{label:'e.MAS 5',value:1}],statuses:[{label:'new',value:1}],trend:[{bucket:'2026-10-28',total:1,confirm:0,pending:1}],generated_at:'2026-10-30T01:00:00Z'}};
    else if(b.action==='create_customer'){
     createCalls++;
     assert.equal(b.account_id,user.id);
     const respond=(status,data)=>route.fulfill({status,headers,contentType:'application/json',json:data});
     let values;
     try{values=validate(b.action,b.data)}catch(error){return respond(400,{ok:false,error:error.message})}
     if(values.phone_e164==='60120000999')return respond(409,{ok:false,error:'Nombor ini sudah berdaftar. Hubungi admin untuk semak agihan pelanggan.'});
     if(manualCustomer)return respond(200,{ok:true,created:false,lead_id:manualId});
     manualCustomer={...structuredClone(customer),additional_phones:[],lou_letters:[],lead:{...customer.lead,...values,id:manualId,stage:'new',pm_confirmed_at:null,notes:'',follow_up_at:null},
      profile:{...customer.profile,lead_id:manualId,sales_status:'new',variant:'',colour:'',lou_received:false,trade_in:false,next_action:'',revision:0},files:[],banks:[],notes:[]};
     return respond(201,{ok:true,created:true,lead_id:manualId});
    }
    else if(b.action==='record_whatsapp_consent'){
     consentCalls++;
     assert.equal(b.account_id,user.id);
     assert.equal(b.lead_id,manualId);
     assert.equal(validate(b.action,b.data)._expected_phone,manualCustomer.lead.phone_e164);
     manualCustomer.lead.consent_confirmed=true;
     result={ok:true};
    }
    else if(b.action==='save_phones'){
     assert.equal(b.account_id,user.id);
     assert.equal(b.lead_id,leadId);
     const respond=(status,json)=>route.fulfill({status,headers,json});
     let values;
     try{values=validate(b.action,b.data)}catch(error){return respond(400,{ok:false,error:error.message})}
     const { _primary:primary,_additional:additional,_previous_primary:previous,_previous_additional:previousAdditional,_consent:consent }=values;
     assert.equal(previous,customer.lead.phone_e164);
     assert.deepEqual(previousAdditional,customer.additional_phones||[]);
     if([primary,...additional].includes('60120000999'))return respond(409,{ok:false,error:'Satu nombor sudah digunakan pada profil lain.'});
     if(primary!==previous)customer.lead.consent_confirmed=consent;
     customer.lead.phone_e164=primary;
     customer.additional_phones=additional;
     events.unshift({key:'phone-'+(++tick),event_type:'phone_numbers_updated',actor_name:user.display_name,actor_code:user.staff_code,created_at:'2026-10-28T01:14:00Z',details:{primary_before:previous,primary_after:primary,additional_after:additional}});
     result={ok:true,customer};
    }
    else if(b.action==='save_lou'){
     const d=validate(b.action,b.data),doc=allFiles.find(item=>item.id===d.file_id);
     const records=customer.lou_letters??=[];
     const existing=d.id&&records.find(item=>item.id===d.id);
     if(existing)Object.assign(existing,{issued_on:d.issued_on,issued_time:d.issued_time,bank_name:d.bank_name});
     else records.push({...d,id:'40000000-0000-4000-8000-'+String(records.length+1).padStart(12,'0'),
      uploaded_at:doc?.created_at,file_name:doc?.original_name,updated_at:'2026-12-03T04:00:00Z'});
     records.sort((a,b)=>(a.issued_on||'9999').localeCompare(b.issued_on||'9999'));
     customer.profile.lou_received=true;
     salesMarks.push({marked_at:new Date().toISOString(),lou_received:true});
     result={ok:true};
    }
    else if(b.action==='get'||b.action==='shared_profile')result={ok:true,customer:b.lead_id===manualId?manualCustomer:customer,account_id:user.id};
    else if(b.action==='timeline')result={ok:true,events,next_offset:null};
    else if(b.action==='sales_timeline')result={ok:true,events:b.lead_id===leadId?salesMarks:[]};
    else if(b.action==='unlinked_files')result={ok:true,files:allFiles.filter(f=>!f.customer_id),total:allFiles.filter(f=>!f.customer_id).length,next_offset:null};
    else{
     const d=b.data,before=structuredClone(customer.profile);tick++;
     if(b.action==='save_profile'){Object.assign(customer.profile,d,{revision:customer.profile.revision+1});Object.assign(customer.lead,{customer_name:d.customer_name,model:d.model,follow_up_at:d.follow_up_at,updated_at:'2026-10-28T01:00:'+String(tick).padStart(2,'0')+'Z'})}
     if(b.action==='save_profile'){
      const sales_status=before.sales_status!==customer.profile.sales_status?customer.profile.sales_status:null;
      const lou_received=before.lou_received!==customer.profile.lou_received?customer.profile.lou_received:null;
      if(sales_status||lou_received!==null)salesMarks.push({marked_at:new Date().toISOString(),sales_status,lou_received});
     }
     if(b.action==='add_note')customer.notes.unshift({id:'note-'+tick,actor_name:user.display_name,actor_code:user.staff_code,created_at:'2026-10-28T01:10:00Z',details:{note:d.note}});
     if(b.action==='save_bank'){if(d.id)Object.assign(customer.banks.find(x=>x.id===d.id),d);else customer.banks.push({...d,id:'20000000-0000-4000-8000-000000000001'})}
     if(b.action==='delete_bank')customer.banks=customer.banks.filter(x=>x.id!==d.id);
     if(b.action==='checklist'){customer.checklist=customer.checklist.filter(x=>x.party!==d.party||x.category!==d.category);customer.checklist.push(d)}
     if(b.action==='link_files')allFiles.filter(f=>d.ids.includes(f.id)).forEach(f=>Object.assign(f,{customer_id:leadId,party:d.party,category:d.category}));
     if(b.action==='unlink_file')allFiles.find(f=>f.id===d.id).customer_id=null;
     events.unshift({key:'event-'+tick,event_type:({save_profile:'profile_updated',add_note:'note_added',save_bank:'bank_updated',checklist:'checklist_updated',link_files:'documents_linked',unlink_file:'document_unlinked'})[b.action],actor_name:user.display_name,actor_code:user.staff_code,created_at:'2026-10-28T01:15:00Z',details:b.action==='save_profile'?{before,after:structuredClone(customer.profile)}:d});result={ok:true};
    }
   }else if(url.pathname.endsWith('/lead-hub-inbox')){
    if(b.action==='receive'){
     const form=await new Request(req.url(),{method:'POST',headers:{'content-type':req.headers()['content-type']},body:req.postDataBuffer()}).formData();
     const source=form.get('file'),lou=/^LOU /.test(source.name);
     const file={id:lou?'50000000-0000-4000-8000-'+String(++louUploads).padStart(12,'0'):uploadId,customer_id:form.get('customer_id'),original_name:source.name,mime_type:source.type,byte_size:source.size,party:form.get('party')||'HIRER',category:form.get('category')||'AUTO',created_at:lou?'2026-12-03T04:00:00Z':'2026-10-28T01:00:00Z'};
     allFiles.push(file);result={ok:true,files:[file]};
    }
    else if(b.action==='download'){
     if(b.id===legacyId){
      louReads++;
      if(mobile&&louReads===1)return route.fulfill({status:503,headers,json:{ok:false,error:'Bacaan terganggu.'}});
     }
     result={ok:true,url:'https://files.test/test.png',file:allFiles.find(f=>f.id===b.id)};
    }
    else if(b.action==='list')result={ok:true,files:allFiles.filter(f=>b.state==='all'||(b.state==='inbox'?!f.customer_id:!!f.customer_id)),total:allFiles.length,next_offset:null,staff:[]};
    else result={ok:true,user};
   }else if(b.action==='confirm_pm'){
    pmCalls++;
    assert.equal(b.lead_id,manualId);
    assert.equal(manualCustomer.lead.consent_confirmed,true);
    manualCustomer.lead.pm_confirmed_at='2026-12-03T04:30:00Z';
    result={ok:true};
   }else result=b.action==='me'?{ok:true,user}:b.action==='list'?{ok:true,leads:[customer.lead,manualCustomer?.lead].filter(Boolean),history:[],assignment_history:[],my_pm:[],activity_log:[],staff:[user],available_count:0}:{ok:true,team:{},personal:{}};
   return route.fulfill({contentType:'application/json',headers,body:JSON.stringify(result)});
  }
  return route.fulfill({contentType:'text/javascript',body:''});
 });
 await page.goto('https://customers.test/staff.html#customers');await page.locator('#customersList .customer-name-open[data-customer-open="'+leadId+'"]').waitFor();
 if(mobile){assert.equal(await page.locator('[data-customer-fold][open]').count(),0);assert.equal(await page.locator('.customer-row-staff').first().isVisible(),false);assert.equal(await page.locator('.customer-row-identity>small').first().isVisible(),false);await page.locator('[data-customer-fold="filters"]>summary').click();await page.locator('[data-customer-fold="analysis"]>summary').click();}
 assert.equal(await page.locator('#customersStaff').isVisible(),role==='admin');await page.locator('.insights-kpi').first().waitFor();assert.equal(await page.locator('.insights-kpi').count(),4);assert.match(await page.locator('#customerInsightsResult').innerText(),/Premium/);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 assert.equal(await page.locator('#customersList .customer-row-staff').count(),0);
 const rowClock=page.locator('#customersList .customer-row-clock');
 assert.equal(await rowClock.locator('time').isVisible(),true);
 assert.ok(await rowClock.locator('strong').evaluate(e=>parseFloat(getComputedStyle(e).fontSize)>=17));
 assert.doesNotMatch(await page.locator('#customersList').innerText(),/Terakhir Dikemas Kini/);
 const initialListTime=await rowClock.locator('strong').textContent();
 await page.waitForFunction(value=>document.querySelector('#customersList .customer-row-clock strong').textContent!==value,initialListTime);
 await page.locator('[data-insight-model]').click();await page.waitForFunction(()=>document.getElementById('customersVariant').value==='\"premium\"'&&document.querySelectorAll('#customersList .customer-name-open').length===1);
 await page.locator('[data-insight-colour]').click();await page.waitForFunction(()=>document.getElementById('customersColour').value==='\"white\"'&&document.querySelectorAll('#customersList .customer-name-open').length===1);
 await page.locator('[data-insight-status]').click();await page.waitForFunction(()=>document.getElementById('customersStatus').value==='new'&&document.querySelectorAll('#customersList .customer-name-open').length===1);
 await page.locator('[data-insight-bucket=\"lou\"]').click();await page.waitForFunction(()=>document.getElementById('customersTotal').textContent==='0 daripada 0 pelanggan sepadan');assert.equal(await page.locator('#customersList .customer-name-open').count(),0);
 assert.match(await page.locator('#customerInsightActiveText').innerText(),/Tapisan pelanggan aktif/);
 const period=page.locator('#customerInsightsPeriod');
 if(mobile)await page.locator('[data-customer-fold="dates"]>summary').click();
 await period.selectOption('last_month');
 const beforeReset=await page.locator('#customerInsightsFrom').inputValue();
 await page.locator('#customerInsightReset').click();
 await page.locator('#customerInsightActive').waitFor({state:'hidden'});
 assert.equal(await period.inputValue(),'last_month');
 assert.equal(await page.locator('#customerInsightsFrom').inputValue(),beforeReset);
 assert.equal(await page.locator('#customersBucket').inputValue(),'');
 await page.locator('#customersClearFilters').click();await page.locator('#customersList .customer-name-open').waitFor();
 await page.locator('#customersList .customer-name-open').click();await page.locator('#cpName').waitFor();assert.equal(await page.locator('#cpName').inputValue(),'Customer Ujian');assert.match(await page.locator('#customerLegacyNotes').innerText(),/Catatan WhatsApp asal/);
 const phoneDialog=page.locator('#customerPhoneDialog'),editPhone=page.locator('#customerPhoneOpen');
 const primary=phoneDialog.locator('#customerPhonePrimary'),additional=phoneDialog.locator('#customerPhoneAdditional');
 const savePhones=phoneDialog.getByRole('button',{name:'Simpan Nombor',exact:true});
 await editPhone.click();
 assert.equal(await primary.inputValue(),'+60100000111');
 assert.equal(await phoneDialog.locator('#customerPhoneChangeOptions').isVisible(),false);
 await primary.fill('011-000 01234');
 await additional.fill('0120000999');
 await savePhones.click();
 await phoneDialog.getByText('Satu nombor sudah digunakan pada profil lain.',{exact:true}).waitFor();
 assert.equal(await primary.inputValue(),'011-000 01234');
 await additional.fill('016-000 0111\n+60 (17) 000 0111');
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 await savePhones.click();await phoneDialog.waitFor({state:'hidden'});
 assert.equal(await page.locator('#cpPhone').inputValue(),'601100001234');
 assert.match(await page.locator('#customerAdditionalPhones').innerText(),/60100000111.*60160000111.*60170000111/);
 assert.equal(await page.locator('#customerWhatsapp').getAttribute('href'),null);
 await editPhone.click();
 await primary.fill('0160000111');
 await phoneDialog.locator('#customerPhoneKeepPrevious').uncheck();
 await phoneDialog.locator('#customerPhoneConsent').check();
 await additional.fill('0160000111\n0170000111');
 await savePhones.click();await phoneDialog.waitFor({state:'hidden'});
 assert.equal(await page.locator('#cpPhone').inputValue(),'60160000111');
 assert.equal(await page.locator('#customerAdditionalPhones').innerText(),'Nombor tambahan · +60170000111');
 assert.equal(await page.locator('#customerWhatsapp').getAttribute('href'),'https://wa.me/60160000111');
 assert.equal(await page.locator('#customerDocCount').innerText(),'1');
 await page.locator('#cpStatus').selectOption('documents');await page.locator('#cpNext').fill('Minta penyata bank');await page.locator('#cpFollow').fill('2026-11-01');await page.locator('#cpVariant').selectOption('Premium');await page.locator('#cpGuarantor').check();await page.locator('#cpLou').check();await page.locator('#cpTradeIn').check();await page.locator('#customerProfileForm [data-profile-save]').click();await page.waitForFunction(()=>document.getElementById('customerStatusBadge').textContent==='Mengumpul dokumen');assert.match(await page.locator('#customerNextAction').innerText(),/Minta penyata bank/);
 await page.locator('#customerNote').fill('Customer mahu warna hijau <script>');await page.locator('#customerNoteSave').click();await page.getByText('Customer mahu warna hijau <script>',{exact:true}).waitFor();assert.equal(await page.locator('#customerNotes script').count(),0);
 assert.equal(await page.locator('#cpModel option').count(),9);
 assert.equal(await page.locator('#cpColour').inputValue(),'White');
 await page.locator('#cpModel').selectOption('Proton S70');
 assert.equal(await page.locator('#cpVariant option').count(),8);
 assert.equal(await page.locator('#cpVariant').inputValue(),'');
 assert.equal(await page.locator('#cpColour option').count(),6);
 await page.locator('#cpModel').selectOption('e.MAS 5');
 await page.locator('#cpVariant').selectOption('Premium');
 await page.locator('#customerProfileForm [data-profile-save]').click();
 await page.locator('[data-customer-tab="banks"]').click();
 await page.locator('#customerAddBank').click();
 assert.equal(await page.locator('#cbName option').count(),20);
 assert.equal(await page.locator('#cbName').inputValue(),'');
 await page.locator('#cbName').selectOption('CIMB Islamic Bank Berhad');
 await page.locator('#cbStatus').selectOption('review');
 await page.locator('#customerBankForm button[type="submit"]').click();
 await page.locator('#customerBankList').getByText('CIMB Islamic Bank Berhad',{exact:true}).waitFor();
 assert.equal(await page.locator('[data-customer-tab]').count(),4);assert.equal(await page.locator('[data-customer-panel="summary"] #customerNoteForm').count(),1);
 await page.locator('[data-customer-tab="documents"]').click();assert.equal(await page.locator('.customer-checklist-group').count(),0);await page.locator('#customerStatusBadge').click();await page.locator('#customerCaseStatus').selectOption('on_hold');assert.equal(await page.locator('#customerCaseReason').getAttribute('required'),'');await page.locator('#customerCaseCancel').click();assert.equal(await page.locator('#customerStatusBadge').innerText(),'Mengumpul dokumen');await page.locator('#customerStatusBadge').click();
 await page.locator('#customerCaseStatus').selectOption('documents_received');
 await page.locator('#customerCaseLou').uncheck();
 await page.locator('#customerCaseSave').click();
 await page.locator('#customerCaseDialog').waitFor({state:'hidden'});
 const profileClock=page.locator('#customerTimelineDuration');
 await page.waitForFunction(()=>document.getElementById('customerTimelinePosition').textContent==='Dokumen diterima'&&
  !!document.getElementById('customerTimelineDuration').dataset.startedAt);
 const documentsStart=await profileClock.getAttribute('data-started-at');
 const initialClock=await profileClock.textContent();
 await page.waitForFunction(value=>document.getElementById('customerTimelineDuration').textContent!==value,initialClock);
 assert.equal(await page.locator('#customerSummaryStatus').textContent(),'Dokumen diterima');
 await page.waitForFunction(()=>{
  const summary=document.getElementById('customerSummaryDuration');
  return summary.textContent===document.getElementById('customerTimelineDuration').textContent;
 });
 await page.locator('#customerStatusBadge').click();
 await page.locator('#customerCaseStatus').selectOption('bank_submitted');
 await page.locator('#customerCaseSave').click();
 await page.locator('#customerCaseDialog').waitFor({state:'hidden'});
 assert.equal(await page.locator('#customerStatusBadge').innerText(),'Permohonan bank');
 await page.waitForFunction(previous=>document.getElementById('customerTimelinePosition').textContent==='Submit bank'&&
  !!document.getElementById('customerTimelineDuration').dataset.startedAt&&
  document.getElementById('customerTimelineDuration').dataset.startedAt!==previous,documentsStart);
 const bankStart=await profileClock.getAttribute('data-started-at');
 assert.match(await page.locator('#customerTimelineDateList').textContent(),/Dokumen diterima.*00:00:/);
 await page.locator('#customerBack').click();
 const waiting=page.locator('#customerLoansWaiting');
 await waiting.getByText('4 hari 2 jam',{exact:true}).waitFor();
 const marked=waiting.locator('time');
 assert.equal(await marked.getAttribute('datetime'),loanMark);
 await page.reload();
 await waiting.getByText('4 hari 2 jam',{exact:true}).waitFor();
 assert.equal(await marked.getAttribute('datetime'),loanMark);
 await waiting.getByRole('button',{name:'Customer Ujian',exact:true}).click();
 await page.waitForFunction(start=>document.getElementById('customerTimelineDuration').dataset.startedAt===start,bankStart);
 await page.locator('#customerStatusBadge').click();
 await page.locator('#customerCaseLou').check();
 await page.locator('#customerCaseSave').click();
 await page.locator('#customerCaseDialog').waitFor({state:'hidden'});
 await page.waitForFunction(previous=>document.getElementById('customerTimelinePosition').textContent==='LOU diterima'&&
  !!document.getElementById('customerTimelineDuration').dataset.startedAt&&
  document.getElementById('customerTimelineDuration').dataset.startedAt!==previous,bankStart);
 const louStart=await profileClock.getAttribute('data-started-at');
 await page.locator('#customerBack').click();
 await waiting.getByText('Tiada loan bertanda yang masih menunggu LOU.',{exact:true}).waitFor();
 await rowClock.getByText('LOU diterima',{exact:true}).waitFor();
 assert.equal(await rowClock.locator('strong').getAttribute('data-status-clock-start'),louStart);
 await page.locator('#customersList .customer-name-open').click();
 await page.locator('[data-customer-tab="documents"]').click();
 await page.locator('#customerPickInbox').click();await page.locator('[data-customer-inbox="'+unlinkedId+'"]').check();await page.locator('#customerInboxLink').click();await page.waitForFunction(()=>!document.getElementById('customerInboxDialog').open);assert.equal(await page.locator('.customer-file').count(),2);
 await page.locator('[data-customer-preview="'+fileId+'"]').click();await page.locator('#customerPreviewDownload:not([disabled])').waitFor();const [download]=await Promise.all([page.waitForEvent('download'),page.locator('#customerPreviewDownload').click()]);assert.equal(download.suggestedFilename(),'IC-customer.png');await page.locator('#customerPreviewClose').click();
 await page.locator('#customerUpload').setInputFiles({name:'Slip-gaji.png',mimeType:'image/png',buffer:png});await page.locator('[data-customer-preview="'+uploadId+'"]').waitFor();assert.equal(await page.locator('.customer-file').count(),3);
 page.once('dialog',d=>d.accept());await page.locator('[data-customer-unlink="'+uploadId+'"]').click();await page.locator('[data-customer-preview="'+uploadId+'"]').waitFor({state:'detached'});
 await page.locator('[data-customer-tab="history"]').click();await page.locator('.customer-history-item').first().waitFor();assert.match(await page.locator('#customerHistory').innerText(),/Profil dikemas kini/);assert.match(await page.locator('#customerHistory').innerText(),/Permohonan bank/);assert.match(await page.locator('#customerHistory').innerText(),/Nota ditambah/);assert.match(await page.locator('#customerHistory').innerText(),/Faris Test/);
 await page.locator('[data-customer-tab="summary"]').click();if(mobile)await page.locator('[data-theme-choice="light"]').click();await page.screenshot({path:'/tmp/faris-customers-'+role+(mobile?'-phone':'-desktop')+'.png',fullPage:true});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 // Approval and delivery remain visible even when LOU has already been received.
 for(const [status,label] of [['approved','Loan Lulus – Tunggu Delivery'],['delivered','Dah Delivery']]){
  await page.locator('#customerStatusBadge').click();await page.locator('#customerCaseStatus').selectOption(status);await page.locator('#customerCaseSave').click();
  await page.waitForFunction(()=>!document.getElementById('customerCaseDialog').open);
  assert.equal(await page.locator('#customerStatusBadge').innerText(),label);
  assert.equal(await page.locator('#customerSummaryTimer time').isVisible(),true);
  await page.locator('#customerBack').click();await page.locator('#customersList .customer-name-open').waitFor();
  assert.match(await page.locator('#customersList .customer-status').innerText(),new RegExp(label));
  assert.equal(await page.locator('#customersList .customer-row-staff').count(),0);
  assert.equal(await rowClock.locator('time').isVisible(),true);
  if(status==='delivered'){
   assert.equal(await rowClock.locator('span').first().textContent(),'Jumlah tempoh kes');
   assert.equal(await rowClock.locator('[data-status-clock-start]').count(),0);
  }
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await page.screenshot({path:'/tmp/faris-delivery-'+status+'-'+role+(mobile?'-phone':'-desktop')+'.png',fullPage:true});
  await page.locator('#customersList .customer-name-open').click();await page.locator('#cpName').waitFor();
 }
 // Start a link from the existing Inbox rather than creating a duplicate upload.
 const nav=page.locator(mobile?'#mobileDock':'#workspaceNav');await nav.locator('[data-'+(mobile?'mobile':'workspace')+'-nav="docs"]').click();await page.locator('[data-inbox-id="'+uploadId+'"]').check();await page.locator('#inboxLinkProfile').click();await page.locator('[data-customer-link-target]').waitFor();await page.locator('[data-customer-link-target]').click();await page.locator('[data-customer-preview="'+uploadId+'"]').waitFor();assert.equal(await page.locator('.customer-file').count(),3);
 await page.locator('[data-customer-file="'+fileId+'"]').check();await page.locator('[data-customer-file="'+unlinkedId+'"]').check();await page.locator('#customerOpenCompiler').click();await page.waitForURL(url=>url.searchParams.get('origin')==='staff'&&url.searchParams.get('tool')==='COMPILER'&&url.searchParams.get('customer')===leadId&&url.searchParams.get('inbox')==='1');const handoff=await page.evaluate(()=>JSON.parse(sessionStorage.getItem('faris_inbox_compiler_v1')));assert.deepEqual(handoff.ids,[fileId,unlinkedId]);assert.equal(handoff.account_id,user.id);
 await page.goto('https://customers.test/staff.html?customer='+leadId+'&customer_tab=documents#customers');await page.locator('#customerFiles .customer-file').first().waitFor();assert.equal(await page.locator('[data-customer-panel="documents"]').isVisible(),true);await page.locator('[data-customer-tab="summary"]').click();await page.locator('#cpName').waitFor();assert.equal(new URL(page.url()).searchParams.has('customer'),false);revoked=true;await page.locator('#customersRefresh').click();await page.waitForFunction(()=>document.getElementById('customerDetail').classList.contains('hide')&&document.getElementById('cpName').value==='');revoked=false;await page.locator('#customersRefresh').click();await page.locator('#customersList .customer-name-open').click();await page.locator('#cpName').waitFor();

 await page.clock.setFixedTime(new Date('2026-12-03T04:00:00Z'));
 const louDialog=page.locator('#customerLouDialog');
 const louPreview=page.locator('#customerLouPreviewBody');
 const louPreviewStatus=page.locator('#customerLouPreviewStatus');
 const addLou=page.locator('[data-customer-panel="summary"] [data-lou-open]');
 const louPdf=await PDFDocument.create();
 louPdf.addPage().drawText('LETTER OF UNDERTAKING\nIssue date: 30 November 2026 3:42 PM\nExpiry date: 31 December 2026',{x:48,y:720,size:14,lineHeight:26});
 louPdf.addPage().drawText('Second page',{x:48,y:720});
 await addLou.click();
 await page.locator('#customerLouSwitchSource').click();
 await page.locator('#customerLouFile').setInputFiles({name:'LOU Bank A.pdf',mimeType:'application/pdf',buffer:Buffer.from(await louPdf.save())});
 await louDialog.getByText(/Tarikh terbit dikesan/).waitFor();
 assert.equal(await page.locator('#customerLouDate').inputValue(),'2026-11-30');
 assert.equal(await page.locator('#customerLouTime').inputValue(),'15:42');
 await louPreview.locator('canvas[aria-label="Pratonton halaman 1"]').waitFor();
 assert.match(await louPreviewStatus.innerText(),/belum dimuat naik.*LOU Bank A.pdf/);
 await page.getByRole('button',{name:'Halaman seterusnya'}).click();
 await louPreview.locator('canvas[aria-label="Pratonton halaman 2"]').waitFor();
 await page.getByRole('button',{name:'Halaman sebelumnya'}).click();
 await louPreview.locator('canvas[aria-label="Pratonton halaman 1"]').waitFor();
 await page.getByRole('button',{name:'Besarkan pratonton'}).click();
 assert.equal(await louPreview.locator('canvas').evaluate(canvas=>canvas.style.width),'125%');
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);

 await page.locator('#customerLouBank').fill('Bank A');
 await page.locator('#customerLouSave').click();
 await louDialog.waitFor({state:'hidden'});
 await addLou.click();
 await page.locator('#customerLouSwitchSource').click();
 await page.locator('#customerLouFile').setInputFiles({name:'LOU Bank B.png',mimeType:'image/png',buffer:png});
 await louDialog.getByText(/Tarikh terbit dikesan/).waitFor();
 assert.equal(await page.locator('#customerLouDate').inputValue(),'2026-12-02');
 assert.equal(await page.locator('#customerLouTime').inputValue(),'');
 await page.locator('#customerLouBank').fill('Bank B');
 await page.locator('#customerLouSave').click();
 await louDialog.waitFor({state:'hidden'});
 assert.equal(louUploads,2);
 assert.equal(await page.locator('#customerLouList [data-lou-edit]').count(),2);
 assert.match(await page.locator('#customerLouSummary').innerText(),/Dikira sekali.*30 Nov 2026.*15:42/);
 assert.match(await page.locator('#customerLouList').innerText(),/Masa tidak dinyatakan/);
 await page.locator('#customerLouList [data-lou-edit]').nth(1).click();
 await louPreview.locator('img').waitFor();
 assert.match(await louPreviewStatus.innerText(),/Sudah dimuat naik.*LOU Bank B.png/);
 await page.locator('#customerLouDate').fill('2026-12-01');
 await page.locator('#customerLouSave').click();
 await louDialog.waitFor({state:'hidden'});
 assert.equal(louUploads,2,'editing the LOU date reuses the existing document');
 assert.match(await page.locator('#customerLouList').innerText(),/1 Dis 2026.*Masa tidak dinyatakan/);
 assert.match(await page.locator('#customerTimelineLou').innerText(),/LOU diterbitkan.*30 Nov 2026/);
 const louTimeline=await page.locator('#customerTimelineDateList').textContent();
 assert.match(louTimeline,/LOU diterbitkan · Bank A.*30 Nov 2026.*LOU dimuat naik · Bank A.*3 Dis 2026/s);

 customer.lou_letters=[];
 allFiles=allFiles.filter(file=>!/^LOU /.test(file.original_name));
 allFiles.push({id:legacyId,customer_id:leadId,original_name:'Existing LOU.png',mime_type:'image/png',byte_size:png.length,party:'HIRER',category:'OTHER',created_at:'2026-12-03T04:00:00Z'});
 const backgroundRead=page.waitForRequest(request=>request.url().endsWith('/lead-hub-inbox')&&request.method()==='POST'&&request.postDataJSON()?.id===legacyId);
 await page.locator('#customersRefresh').click();
 await backgroundRead;
 await page.getByRole('button',{name:'Sahkan tarikh LOU',exact:true}).waitFor();
 await addLou.click();
 assert.equal(await page.locator('#customerLouFile').isVisible(),false);
 assert.equal(await page.locator('#customerLouExisting').inputValue(),legacyId);
 if(mobile){
  await louDialog.getByText(/Bacaan terganggu/).waitFor();
  assert.equal(louReads,1,'opening a dialog reuses the read started in the profile');
  await page.locator('#customerLouRetryRead').click();
 }
 await louDialog.getByText(/Tarikh terbit dikesan/).waitFor();
 await louPreview.locator('img').waitFor();
 assert.equal(louReads,mobile?2:1,'the saved document is read once apart from explicit retries');
 assert.match(await louPreviewStatus.innerText(),/Sudah dimuat naik.*Existing LOU.png/);
 assert.equal(await page.locator('#customerLouPreviewDownload').getAttribute('download'),'Existing LOU.png');
 assert.equal(await page.locator('#customerLouDate').inputValue(),'2026-12-02');
 await page.locator('#customerLouSave').click();
 await louDialog.waitFor({state:'hidden'});
 assert.equal(customer.lou_letters[0].file_id,legacyId);
 assert.equal(louUploads,2,'review uses the existing file without another upload');

 customer.lou_letters=[];
 customer.lou_estimates=[];
 await page.locator('#customerBack').click();
 await page.locator('#customersList .customer-name-open').waitFor();
 await page.clock.setFixedTime(new Date('2026-12-03T04:00:00Z'));
 await page.locator('#customerLouScanAll').click();
 const reviewLou=page.getByRole('button',{name:'LOU Belum Disahkan (1)',exact:true});
 await reviewLou.waitFor();
 assert.equal(customer.lou_letters.length,0);
 await page.locator('.insights-kpi.lou').getByText('0 disahkan · 1 anggaran',{exact:true}).waitFor();
 await reviewLou.click();
 await page.getByText('Senarai: LOU Belum Disahkan (semua tarikh)',{exact:true}).waitFor();
 await page.locator('#customersList .customer-lou-row').filter({hasText:'LOU anggaran'}).waitFor();
 await page.locator('#customersList .customer-name-open').click();
 await page.locator('#customerLouSummary').filter({hasText:'Tarikh anggaran daripada surat'}).waitFor();
 const scansBeforeDialog=louReads;
 await addLou.click();
 assert.equal(await page.locator('#customerLouDate').inputValue(),'2026-12-02');
 assert.equal(await page.locator('#customerLouExisting').inputValue(),legacyId);
 await louPreview.locator('img').waitFor();
 assert.equal(louReads,scansBeforeDialog+1,'the recorded estimate still loads its source document for preview');
 await page.locator('#customerLouSave').click();
 await louDialog.waitFor({state:'hidden'});
 await page.locator('#customerBack').click();
 await page.getByRole('button',{name:'LOU Belum Disahkan (0)',exact:true}).waitFor();
 await page.getByText('Tiada LOU belum disahkan dalam tapisan ini.',{exact:true}).waitFor();

 const registry=page.locator('#customerLouRegistry'), louList=page.locator('#customerLouRegistryList');
 const filterLou=status=>registry.locator('[data-lou-registry-filter="'+status+'"]');
 await page.locator('#customerLouRegistryOpen').click();
 await registry.getByRole('heading',{name:'Senarai LOU'}).waitFor();
 await louList.getByText('Customer Ujian',{exact:true}).waitFor();
 assert.equal(await page.locator('#customersDirectory').isVisible(),false);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 await filterLou('confirmed').click();
 if(role==='admin')await louList.getByText('Disahkan Admin',{exact:true}).waitFor();
 else await registry.getByText('Tiada rekod LOU untuk paparan ini.').waitFor();

 customer.lou_letters=[];
 customer.lou_estimates=[{file_id:legacyId,issued_on:'2026-12-02'}];
 await filterLou('detected').click();
 await louList.getByText('Dikesan Sistem',{exact:true}).waitFor();
 await page.locator('#customerLouRegistrySearch').getByRole('searchbox').fill('ZZZ');
 await registry.getByRole('button',{name:'Cari',exact:true}).click();
 await registry.getByText('Tiada rekod LOU untuk paparan ini.').waitFor();
 await page.locator('#customerLouRegistrySearch').getByRole('searchbox').fill('Customer Ujian');
 await registry.getByRole('button',{name:'Cari',exact:true}).click();
 await louList.getByText('Dikesan Sistem',{exact:true}).waitFor();
 if(role==='admin'){
  await louList.getByRole('button',{name:'Semak LOU'}).click();
  await louDialog.getByRole('heading',{name:'Sahkan tarikh LOU'}).waitFor();
  assert.equal(await page.locator('#customerLouDate').inputValue(),'2026-12-02');
  await louDialog.getByRole('button',{name:'Sahkan LOU',exact:true}).click();
  await louDialog.waitFor({state:'hidden'});
 }else{
  await louList.getByRole('button',{name:'Lihat profil'}).click();
  await page.locator('#customerDetail').waitFor();
 }
 await page.getByRole('button',{name:'← Senarai LOU',exact:true}).click();
 if(role==='admin')await registry.getByText('Tiada rekod LOU untuk paparan ini.').waitFor();
 else await louList.getByText('Dikesan Sistem',{exact:true}).waitFor();
 customer.lou_letters=[];
 customer.lou_estimates=[];
 await filterLou('undated').click();
 await louList.getByText('Tiada Status',{exact:true}).waitFor();
 const louPeriod=page.locator('#customerLouRegistryPeriod');
 await louPeriod.selectOption('last_month');
 await registry.getByText('Tiada rekod LOU untuk paparan ini.').waitFor();
 await registry.getByText(/Pilih Semua tarikh untuk semak rekod tanpa tarikh/).waitFor();

 customer.lou_estimates=[{file_id:legacyId,issued_on:'2026-12-02'}];
 await filterLou('detected').click();
 await registry.getByText('Tiada rekod LOU untuk paparan ini.').waitFor();
 for(const [period,from,to,found] of [
  ['today','2026-12-03','2026-12-03',false],
  ['week','2026-11-30','2026-12-03',true],
  ['month','2026-12-01','2026-12-03',true],
  ['last_month','2026-11-01','2026-11-30',false],
  ['all','','',true]
 ]){
  const sent=page.waitForRequest(request=>{
   const body=request.method()==='POST'&&request.postDataJSON();
   return body?.action==='lou_registry'&&body.status==='detected'&&body.from===from&&body.to===to&&body.search==='Customer Ujian'&&body.offset===0;
  });
  await louPeriod.selectOption(period);
  await sent;
  if(found)await louList.getByText('Dikesan Sistem',{exact:true}).waitFor();
  else await registry.getByText('Tiada rekod LOU untuk paparan ini.').waitFor();
 }
 await page.locator('#customerLouRegistryBack').click();
 await page.locator('#customersDirectory').waitFor();

 if(role==='admin'&&!mobile){
  await page.locator('#customersBucket').selectOption('');
  await page.locator('#customersList .customer-name-open').click();
  await addLou.click();
  await page.locator('#customerLouSwitchSource').click();
  const mixed=await PDFDocument.create();
  mixed.addPage().drawText('Header from bank and customer details, without a selectable issue date',{x:48,y:720});
  await page.locator('#customerLouFile').setInputFiles({name:'LOU mixed scan.pdf',mimeType:'application/pdf',buffer:Buffer.from(await mixed.save())});
  await louDialog.getByText(/Tarikh terbit dikesan/).waitFor();
  assert.equal(await page.locator('#customerLouDate').inputValue(),'2026-12-02');
  await page.locator('#customerLouFile').setInputFiles({name:'LOU text.txt',mimeType:'text/plain',buffer:Buffer.from('Tarikh surat: 28 Oktober 2026')});
  await louPreview.getByText('Tarikh surat: 28 Oktober 2026',{exact:true}).waitFor();
  await louDialog.getByText(/Tarikh terbit dikesan/).waitFor();
  assert.equal(await page.locator('#customerLouDate').inputValue(),'2026-10-28');
  await page.locator('#customerLouClose').click();
  await page.locator('#customerBack').click();
 }

 const form=page.locator('#customerCreateForm'),save=page.locator('#customerCreateSave');
 await page.locator('#customerCreateOpen').click();
 await save.click();
 assert.equal(createCalls,0,'empty form does not send a request');
 await form.locator('[name="customer_name"]').fill('Pelanggan Walk-in Ujian');
 await form.locator('[name="phone"]').fill('0300000123');
 await form.locator('[name="source"]').selectOption('Walk-in');
 await save.click();
 await page.getByText('Masukkan nombor telefon bimbit Malaysia yang sah.',{exact:true}).waitFor();
 await form.locator('[name="phone"]').fill('012-000 0999');
 await save.click();
 await page.getByText('Nombor ini sudah berdaftar. Hubungi admin untuk semak agihan pelanggan.',{exact:true}).waitFor();
 assert.equal(await form.locator('[name="customer_name"]').inputValue(),'Pelanggan Walk-in Ujian');
 await form.locator('[name="phone"]').fill('+60 (12) 000-0123');
 if(!mobile)await page.locator('#customerCreateModel').selectOption('Proton Saga');
 const createConsent=form.locator('[name="consent_confirmed"]');
 assert.equal(await createConsent.isChecked(),false);
 if(!mobile)await createConsent.check();
 customer.lead.pm_confirmed_at='2026-11-20T04:30:00Z';
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 await save.click();
 await page.getByText('Pelanggan baharu berjaya ditambah.',{exact:true}).waitFor();
 assert.equal(await page.locator('#cpName').inputValue(),'Pelanggan Walk-in Ujian');
 assert.equal(await page.locator('#cpPhone').inputValue(),'60120000123');
 assert.equal(await page.locator('#cpModel').inputValue(),mobile?'':'Proton Saga');
 assert.match(await page.locator('#customerSourceInfo').innerText(),/Walk-in/);
 assert.equal(await page.locator('#customerWhatsapp').getAttribute('href'),mobile?null:'https://wa.me/60120000123');
 await page.locator('#customerCreateOpen').click();
 await form.locator('[name="customer_name"]').fill('Nama daripada cubaan pendua');
 await form.locator('[name="phone"]').fill('0120000123');
 await form.locator('[name="source"]').selectOption('Rujukan');
 await createConsent.check();
 await save.click();
 await page.getByText('Nombor ini sudah berdaftar. Profil sedia ada dibuka.',{exact:true}).waitFor();
 assert.equal(await page.locator('#cpName').inputValue(),'Pelanggan Walk-in Ujian');

 if(mobile){
  assert.equal(await page.locator('#customerWhatsapp').getAttribute('href'),null,'duplicate creation cannot change existing consent');
  if(role==='admin'){
   page.once('dialog',dialog=>dialog.dismiss());
   await page.locator('#customerWhatsAppConsent').click();
   assert.equal(consentCalls,0);
   page.once('dialog',dialog=>dialog.accept());
   await page.locator('#customerWhatsAppConsent').click();
   await page.getByText('Izin WhatsApp direkodkan.',{exact:true}).waitFor();
  }
 }
 await nav.locator('[data-'+(mobile?'mobile':'workspace')+'-nav="whatsapp"]').click();
 const leadCard=page.locator('#leadList [data-id="'+manualId+'"]');
 await leadCard.waitFor();
 if(mobile&&role==='staff'){
  await leadCard.locator('[data-expand]').click();
  await leadCard.getByText('Izin WhatsApp belum disahkan.').waitFor();
  assert.equal(await leadCard.locator('[data-confirm-pm]').count(),0);
  page.once('dialog',dialog=>dialog.accept());
  await leadCard.getByRole('button',{name:'Sahkan izin WhatsApp'}).click();
 }else await leadCard.locator('[data-expand]').click();
 await leadCard.getByRole('link',{name:'WhatsApp ↗'}).waitFor();
 page.once('dialog',dialog=>dialog.accept());
 await leadCard.getByRole('button',{name:/Tandakan Dah PM/}).click();
 await leadCard.getByText(/Dah PM ·/).waitFor();
 assert.equal(pmCalls,1);
 assert.equal(consentCalls,mobile?1:0);
 assert.equal(customer.lead.pm_confirmed_at,'2026-11-20T04:30:00Z');

 await page.locator('#signoutBtn').click();await page.waitForFunction(()=>document.getElementById('customerFiles').children.length===0);assert.equal(await page.locator('#cpName').inputValue(),'');assert.equal(await page.locator('#customerPreview').isVisible(),false);assert.deepEqual(errors,[]);
 console.log('PASS '+role+'/'+(mobile?'phone':'desktop')+': manual customer creation, phone validation and duplicate handling');
 console.log('PASS '+role+'/'+(mobile?'phone light':'desktop dark')+': profile/status/follow-up, notes in summary, general references, upload/link/unlink/preview/download, Inbox handoff, Compiler IDs, timeline, access-revocation cleanup, logout cleanup and no overflow/errors');await ctx.close();
}}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
