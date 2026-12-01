const test=require('node:test'),assert=require('node:assert/strict');
const {readIssued}=require('../customer-lou');

test('Reads labelled issue dates and Malaysia times while rejecting upload and expiry fields',()=>{
 const checks=[
  ['Tarikh terbit: 30/11/2026 3:42 petang\nTarikh muat naik: 01/12/2026 9:10 pagi','2026-11-30','15:42'],
  ['Issued on 30 Nov 2026\nTime issued: 15:42 MYT','2026-11-30','15:42'],
  ['Date: 2026-11-30\nExpiry Date: 31/12/2026','2026-11-30',''],
  ['Tarikh surat\n 29 Februari 2028','2028-02-29',''],
  ['Date: 30 November 2026\nIssued on 1st December 2026 12.05 a.m.','2026-12-01','00:05'],
  ['Issue date: December 1st, 2026 12:05 PM','2026-12-01','12:05'],
  ['Date issued: 30/11/2026\nDate received: 01/12/2026','2026-11-30',''],
  ['Upload date: 01/12/2026 9:10 AM\nPrinted date: 01/12/2026','',''],
  ['Tarikh terbit: 29/02/2026','',''],
  ['Date: 2026-12-01\nTime printed: 09:30','2026-12-01',''],
  ['Date; 28OCT-2026   Expiry date: 28-OCT-2028','2026-10-28',''],
  ['Tarikh surat: 28-10-26 3:42:09 PM','2026-10-28','15:42'],
  ['Our Ref: QA/120/2026   Date: 28-10-2026','2026-10-28',''],
  ['Reference: QA/120/2026 | Date: 28-10-2026','2026-10-28',''],
  ['Date: 28 October 2026 09:30 MYT Valid until: 28 October 2028 11:00','2026-10-28','09:30'],
  ['Tarikh terbit\n28 Oktober 2026\nMasa: 12:05 tengah hari','2026-10-28','12:05'],
  ['Date: Birth 28/10/2006','', ''],
  ['Date received: 30/10/2026   Expiry date: 28/10/2028','','']
 ];
 for(const [text,date,time] of checks)assert.deepEqual(readIssued(text),{date,time,ambiguous:false},text);
 assert.deepEqual(readIssued('Date: 28/10/2028',{latest:'2026-12-01'}),{date:'',time:'',ambiguous:true});
 assert.deepEqual(readIssued('Issued on 30/11/2026\nIssued on 01/12/2026'),{date:'',time:'',ambiguous:true});
 assert.deepEqual(readIssued('Issue date: 30/11/2026 10:30 or 11:30'),{date:'2026-11-30',time:'',ambiguous:true});
});
test('Allows an unknown issue date and accepts precise dates without inventing a time',async()=>{
 const {validate}=await import('../supabase/functions/lead-hub-customers/validation.mjs');
 assert.equal(validate('save_lou',{issued_on:'2026-11-30'}).issued_time,null);
 assert.equal(validate('save_lou',{}).issued_on,null);
 assert.throws(()=>validate('save_lou',{issued_time:'15:42'}));
 for(const data of [{issued_on:'2026-02-29'},{issued_on:'2026-12-01',issued_time:'24:00'},{file_id:'invalid'},{issued_on:'1999-01-01'}])
  assert.throws(()=>validate('save_lou',data));
});
