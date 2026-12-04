/* Fresh source is supplied in memory. All CRM reads are simulated. */
const assert=require('node:assert/strict');
const vm=require('node:vm');
const {runtime}=require('./sync-checked-writers.contract.cjs');
const {translateRead}=require('./sync-ezus-read.contract.cjs');
function fixture(source,rows=[],options={}){
 const ctx=vm.createContext({});vm.runInContext(runtime,ctx);
 ctx.rows=rows;ctx.options=options;
 vm.runInContext(`var calls=[];function __indexRead(query){calls.push(query.get('select_query'));return __wrap({responseCode:options.status||200,responseText:JSON.stringify({data:rows,info:options.noInfo?null:{more_records:!!options.more}})});}`,ctx);
 vm.runInContext(translateRead(source.replace(/invokeurl\s*\[[\s\S]*?\]/g,'__indexRead(query)')),ctx);
 return {run(module='Booking_Services',booking='10'){ctx.input=[module,booking];return JSON.parse(vm.runInContext('sync_getbookingindex(...input)',ctx));},get calls(){return ctx.calls;}};
}
function runContract(source){
 let passed=0;const test=(label,fn)=>{try{fn();passed++;}catch(e){e.message=label+': '+e.message;throw e;}};
 const service=(id,ref='i'+id)=>({id:String(id),Booking:{id:'10'},Ezus_Item_Reference:ref,Status_EZUS:'Confirmed'});
 test('up to 2000 service identities are obtained in one projected CRM query',()=>{const f=fixture(source,Array.from({length:2000},(_,i)=>service(i+1)));assert.equal(f.run().records.length,2000);assert.equal(f.calls.length,1);assert.match(f.calls[0],/^select id, Booking, Ezus_Item_Reference, Status_EZUS/);assert.match(f.calls[0],/order by id asc limit 2000$/);});
 test('step index uses the fields actually consumed by synchronization',()=>{const f=fixture(source,[{id:'1',Booking:{id:'10'},Step_Reference:'s1'}]);assert.equal(f.run('Booking_Steps').error,false);assert.match(f.calls[0],/^select id, Booking, Step_Reference/);});
 test('empty CRM response is an explicitly verified empty index',()=>{const f=fixture(source,[],{status:204});assert.equal(f.run().error,false);assert.equal(f.calls.length,1);});
 test('overflow or missing completeness evidence cannot authorize missing-record cleanup',()=>{for(const options of [{more:true},{noInfo:true},{status:500}])assert.equal(fixture(source,[service(1)],options).run().error,true);});
 test('duplicate CRM IDs and source references stop the index',()=>{for(const rows of [[service(1),service(1,'other')],[service(1,'same'),service(2,'same')]])assert.equal(fixture(source,rows).run().error,true);});
 test('wrong booking membership is rejected',()=>{const row=service(1);row.Booking.id='20';assert.equal(fixture(source,[row]).run().error,true);});
 test('missing source references remain visible for existing protected cleanup rules',()=>{const f=fixture(source,[service(1,''),service(2,'')]);assert.equal(f.run().records.length,2);});
 test('module and booking validation prevents unscoped queries',()=>{for(const [module,id] of [['Deals','10'],['Booking_Services',"10' or 1=1"]]){const f=fixture(source);assert.equal(f.run(module,id).error,true);assert.equal(f.calls.length,0);}});
 return {passed,scope:'In-memory translated supplied index reader; mocked CRM, no Ezus'};
}
module.exports={runContract};
