/* Composition checks against source strings fetched/prepared in memory.
 * No deployed source fixtures, remote function executions or Ezus calls. */
const assert=require('node:assert/strict');
const vm=require('node:vm');
const {runtime}=require('./sync-checked-writers.contract.cjs');
const read=require('./sync-ezus-read.contract.cjs');
const capture=require('./sync-source-snapshot.contract.cjs');
const detail=require('./sync-ezus-detail.contract.cjs');
const step=(id)=>({reference:'s'+id,items_count:1,items:[{reference:'i'+id}]});
function runContract(sources){
 let passed=0;const test=(label,fn)=>{try{fn();passed++;}catch(e){e.message=label+': '+e.message;throw e;}};
 test('capture and transport preserve prior pages and one shared retry budget',()=>{
  const f=capture.fixture(sources,[{steps:[step(1)],next_token:'next'},{http:503},{steps:[step(2)],next_token:''}]);
  vm.runInContext('Number.prototype.ceil=function(){return Math.ceil(Number(this));};',f.ctx);vm.runInContext(read.translateRead(sources.sync_ezusread),f.ctx);vm.runInContext('standalone.sync_ezusread=sync_ezusread;',f.ctx);
  assert.equal(f.run().source_pending,true);let r=f.run();assert.equal(r.code,'EZUS_READ_RETRY');assert.equal(r.operation_id,'20');assert.equal(r.booking_id,'10');assert.equal(r.retryable,true);assert.equal(f.fetches,2);
  r=f.run();assert.equal(r.code,'EZUS_READ_COOLDOWN');assert.equal(f.fetches,2);
  f.edit('zoho.currenttime.toLong=()=>2005000;');assert.equal(f.run().source_pending,true);assert.equal(f.run().result.length,2);assert.equal(f.fetches,3);
 });
 test('capture propagates quota failure without a second HTTP call',()=>{
  const f=capture.fixture(sources,[{http:429}]);vm.runInContext('Number.prototype.ceil=function(){return Math.ceil(Number(this));};',f.ctx);vm.runInContext(read.translateRead(sources.sync_ezusread),f.ctx);vm.runInContext('standalone.sync_ezusread=sync_ezusread;',f.ctx);
  const r=f.run();assert.equal(r.code,'EZUS_API_QUOTA');assert.equal(r.retryable,false);assert.equal(f.run().code,'EZUS_API_QUOTA');assert.equal(f.fetches,1);
 });
 test('detail cache and transport fetch one reference once across repeated blocks',()=>{
  const f=detail.fixture(sources.sync_ezusdetail);vm.runInContext(read.translateRead(sources.sync_ezusread),f.ctx);
  vm.runInContext("function __pageFetch(){const r=detail(input.entity,input.reference);return __wrap({responseCode:200,responseText:JSON.stringify(r.get('result'))});} standalone.sync_ezusread=sync_ezusread;",f.ctx);
  assert.equal(f.run().error,false);for(let i=0;i<20;i++)assert.equal(f.run().cached,true);assert.equal(f.fetches,1);
 });
 test('legacy live reader does not automatically restart an already-read prefix',()=>{
  const f=read.fixture(sources.sync_ezusread,[{status:200,body:{steps:[step(1)],next_token:'next'}},{status:503}]);
  vm.runInContext('standalone.sync_ezusread=sync_ezusread;',f.ctx);vm.runInContext(read.translateRead(sources.sync_ezusitinerary),f.ctx);f.ctx.itInput={project_ref:'project',booking_id:'10',operation_id:'20',kind:'sync_full',token:'fake'};
  const r=JSON.parse(vm.runInContext('sync_ezusitinerary(__wrap(itInput))',f.ctx));assert.equal(r.code,'EZUS_READ_RETRY');assert.equal(r.retryable,false);assert.equal(f.fetches,2);
 });
 test('service caller preserves the explicit read policy through both source routes',()=>{
  const start=sources.syncservicesfromezuswithtoken.indexOf('if(blockMode && booking.get("_sync_source_enabled")');
  const end=sources.syncservicesfromezuswithtoken.indexOf('sourceSteps = stepsGetRes.get("result");',start);assert.ok(start>=0&&end>start);
  const fragment='string standalone.policyBranch(Bool blockMode,Map booking,Map writeContext,String bookingId,String ezusProjectRef,String token)\n{\nres={"writes_started":false};\n'+sources.syncservicesfromezuswithtoken.slice(start,end)+'return res.toString();\n}';
  const ctx=vm.createContext({});vm.runInContext(runtime,ctx);vm.runInContext('Boolean.prototype.equals=function(v){return this.valueOf()===v;};',ctx);
  const policy={error:true,code:'EZUS_READ_RETRY',retry_policy_version:1,retry_scope:'ezus_read',retryable:true,retry_after_seconds:5,retry_budget_remaining:2,http_status:503,message:'read unavailable'};ctx.policy=policy;
  vm.runInContext('standalone.sync_itinerarysnapshot=()=>__wrap(policy).toString();standalone.sync_ezusitinerary=()=>__wrap(policy).toString();',ctx);vm.runInContext(read.translateRead(fragment),ctx);
  for(const enabled of [true,false]){ctx.input=[true,{_sync_source_enabled:enabled},{operation_id:'20',kind:'sync_full'},'10','project','fake'];const r=JSON.parse(vm.runInContext('policyBranch(...__wrap(input))',ctx));for(const key of ['code','retry_policy_version','retry_scope','retryable','retry_after_seconds','retry_budget_remaining'])assert.equal(r[key],policy[key]);assert.equal(r.writes_started,false);}
 });
 return {passed,scope:'Composed supplied helpers and service branch, mocked CRM and HTTP'};
}
module.exports={runContract};
