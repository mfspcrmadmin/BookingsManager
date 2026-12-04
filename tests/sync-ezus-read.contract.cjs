/* Translates freshly supplied Deluge held in memory. All persistence and HTTP
 * are mocked; this does not execute a remote function or contact Ezus. */
const assert=require('node:assert/strict');
const vm=require('node:vm');
const crypto=require('node:crypto');
const {runtime}=require('./sync-checked-writers.contract.cjs');
const {compile}=require('./sync-source-snapshot.contract.cjs');
function conditionals(source){
 const matches=[...source.matchAll(/\bif\s*\(/g)];
 for(const match of matches.reverse()){
  const start=source.indexOf('(',match.index);let depth=0,quote=false,escape=false,end=-1;const commas=[];
  for(let i=start+1;i<source.length;i++){
   const c=source[i];if(quote){if(escape)escape=false;else if(c==='\\')escape=true;else if(c==='"')quote=false;continue;}
   if(c==='"'){quote=true;continue;}if('([{'.includes(c))depth++;else if(')]}'.includes(c)){if(!depth){end=i;break;}depth--;}else if(c===','&&!depth)commas.push(i);
  }
  if(end>=0&&commas.length===2){const [a,b]=commas;source=source.slice(0,match.index)+'('+source.slice(start+1,a)+' ? '+source.slice(a+1,b)+' : '+source.slice(b+1,end)+')'+source.slice(end+1);}
 }
 return source;
}
function translateRead(source){
 source=source.replace(/for each\s+(\w+)\s+in\s+(\{[^{}]*\})/g,(_,name,list)=>'iteration_'+name+' = '+list+';\nfor each '+name+' in iteration_'+name);
 return compile(conditionals(source));
}
function fixture(source,replies=[]){
 const ctx=vm.createContext({hash:s=>crypto.createHash('sha256').update(String(s)).digest('hex')});
 vm.runInContext(runtime,ctx);
 vm.runInContext(`
 var clockMs=2000000,fetches=0,nextId=100,held=false,fault={},replyQueue=[];
 zoho.currenttime.toLong=()=>clockMs;Number.prototype.ceil=function(){return Math.ceil(Number(this));};
 records={
 'Widget_Operation_Steps:20':{id:'20',Phase:'operation',State:'Pending',Kind:'sync_full',Booking_ID:'10',Operation_Key:'active',Checkpoint_JSON:JSON.stringify({source_project_ref:'project',fingerprint:'binding'})},
 'Deals:10':{id:'10',Ezus_Project_ID:'project'}
 };
 zoho.encryption={sha256:hash};zoho.crm.getOrgVariable=()=>'';
 var crmReads=[];
 zoho.crm.getRecordById=(module,id)=>{crmReads.push(module+':'+id);return __wrap(JSON.parse(JSON.stringify(records[module+':'+id]||{})));};
 zoho.crm.searchRecords=(module,criteria)=>{const key=criteria.slice('(Operation_Key:equals:'.length,-1);return __wrap(Object.values(records).filter(r=>r.Operation_Key===key));};
 zoho.crm.createRecord=(module,row)=>{const id=String(nextId++);records[module+':'+id]={...JSON.parse(JSON.stringify(row)),id};if(fault.reserve){fault.reserve=false;throw Error('lost reservation');}return __wrap({id});};
 zoho.crm.updateRecord=(module,id,row)=>{records[module+':'+id]={...records[module+':'+id],...JSON.parse(JSON.stringify(row))};if(fault.result){fault.result=false;throw Error('lost result budget');}return __wrap({id:String(id)});};
 standalone.widget_operationguard=(action,booking,kind,operation,phase,reviewing,id)=>{
  if(action==='release'){held=false;records['Widget_Operation_Steps:90'].State='Completed';return __wrap({success:true}).toString();}
  if(held)return __wrap({success:false,error:true,message:'busy'}).toString();held=true;
  records['Widget_Operation_Steps:90']={id:'90',Operation_Key:'busy_20',Booking_ID:'10',Kind:'sync_full',State:'Started',Checkpoint_JSON:JSON.stringify({phase:'api_read',reviewing:true,review_after_ms:clockMs+960000})};
  return __wrap({success:true,guard_id:'90'}).toString();
 };
 function __pageFetch(){fetches++;const response=replyQueue.shift()||{status:200,body:{reference:'ref'}};if(response.throw)throw Error('timeout');return __wrap({responseCode:response.status,responseText:JSON.stringify(response.body||{}),responseHeader:response.headers||{}});}
 `,ctx);
 ctx.replyQueue=replies;
 vm.runInContext(translateRead(source),ctx);
 return {ctx,run(overrides={}){ctx.input={booking_id:'10',operation_id:'20',kind:'sync_full',project_ref:'project',entity:'product',reference:'ref',token:'fake',...overrides};return JSON.parse(vm.runInContext('sync_ezusread(__wrap(input))',ctx));},advance:ms=>{ctx.clockMs+=ms;},edit:s=>vm.runInContext(s,ctx),get fetches(){return ctx.fetches;}};
}
function runContract(source){
 let passed=0;const test=(label,fn)=>{try{fn();passed++;}catch(e){e.message=label+': '+e.message;throw e;}};
 test('a valid response uses one HTTP request and releases its guard',()=>{const f=fixture(source);assert.equal(f.run().error,false);assert.equal(f.fetches,1);assert.equal(f.ctx.held,false);});
 test('transient failures use a persisted three-attempt budget with increasing delay',()=>{const f=fixture(source,[{status:503},{status:503},{status:503}]);let r=f.run();assert.equal(r.retryable,true);assert.equal(r.retry_after_seconds,5);assert.equal(f.run().code,'EZUS_READ_COOLDOWN');assert.equal(f.fetches,1);f.advance(5000);r=f.run();assert.equal(r.retry_after_seconds,15);f.advance(15000);assert.equal(f.run().code,'EZUS_READ_BUDGET_EXHAUSTED');f.advance(9999999);assert.equal(f.run().code,'EZUS_READ_BUDGET_EXHAUSTED');assert.equal(f.fetches,3);});
 test('successful response clears the consecutive failure budget',()=>{const f=fixture(source,[{status:503},{status:200,body:{reference:'ref'}},{status:503}]);f.run();f.advance(5000);assert.equal(f.run().error,false);assert.equal(f.run().retry_budget_remaining,2);});
 test('quota stops automatic retries and respects Retry-After',()=>{const f=fixture(source,[{status:429,headers:{'Retry-After':'3600'}}]);const r=f.run();assert.equal(r.code,'EZUS_API_QUOTA');assert.equal(r.retryable,false);assert.equal(r.retry_after_seconds,3600);f.advance(60000);assert.equal(f.run().code,'EZUS_API_QUOTA');assert.equal(f.fetches,1);});
 test('quota without Retry-After has a durable fifteen-minute pause',()=>{const f=fixture(source,[{status:429}]);assert.equal(f.run().retry_after_seconds,900);f.advance(899000);assert.equal(f.run().code,'EZUS_API_QUOTA');assert.equal(f.fetches,1);});
 test('long server cooldown is never shortened to fit browser retries',()=>{const f=fixture(source,[{status:503,headers:{'retry-after':'120'}}]);const r=f.run();assert.equal(r.retry_after_seconds,120);assert.equal(r.retryable,false);});
 test('malformed retry header uses the bounded default',()=>{const f=fixture(source,[{status:503,headers:{'Retry-After':'invalid'}}]);assert.equal(f.run().retry_after_seconds,5);});
 test('Retry-After HTTP dates preserve a longer server pause',()=>{const f=fixture(source,[{status:503,headers:{'Retry-After':new Date(2120000).toUTCString()}}]);const r=f.run();assert.equal(r.retry_after_seconds,120);assert.equal(r.retryable,false);});
 test('request timeout produces one counted attempt, not an internal loop',()=>{const f=fixture(source,[{throw:true}]);assert.equal(f.run().code,'EZUS_READ_RETRY');assert.equal(f.fetches,1);});
 test('nontransient HTTP errors do not authorize an automatic retry',()=>{for(const status of [400,401,403,404]){const f=fixture(source,[{status}]);const r=f.run();assert.equal(r.retryable,false);assert.equal(r.code,'EZUS_READ_REJECTED');assert.equal(f.fetches,1);}});
 test('invalid HTTP 200 shapes and mismatched references are rejected',()=>{for(const body of [{},{reference:'other'},{error:true,reference:'ref'}]){const f=fixture(source,[{status:200,body}]);assert.equal(f.run().retryable,false);assert.equal(f.fetches,1);}});
 test('page and traveler shapes are explicitly validated',()=>{for(const [entity,body] of [['itinerary',{steps:[],next_token:''}],['travelers',{travellers:[]}]] ){const f=fixture(source,[{status:200,body}]);assert.equal(f.run({entity,reference:'project'}).error,false);}});
 test('booking relink, superseded operation or wrong kind prevent HTTP',()=>{for(const edit of ["records['Deals:10'].Ezus_Project_ID='other';","records['Widget_Operation_Steps:20'].State='Superseded';","records['Widget_Operation_Steps:20'].Kind='other';"]){const f=fixture(source);f.edit(edit);assert.equal(f.run().error,true);assert.equal(f.fetches,0);}});
 test('lost reservation acknowledgement never issues HTTP',()=>{const f=fixture(source);f.edit('fault.reserve=true;');assert.equal(f.run().code,'EZUS_READ_STATE_UNCONFIRMED');assert.equal(f.fetches,0);assert.equal(f.run().retryable,false);assert.equal(f.fetches,0);});
 test('lost outcome acknowledgement cannot authorize replay',()=>{const f=fixture(source);f.edit('fault.result=true;');const r=f.run();assert.equal(r.code,'EZUS_READ_STATE_UNCONFIRMED');assert.equal(r.retryable,false);assert.equal(f.fetches,1);});
 test('different references and cursors have independent durable slots',()=>{const f=fixture(source,[{status:503},{status:200,body:{reference:'other'}}]);f.run();assert.equal(f.run({reference:'other'}).error,false);assert.equal(f.fetches,2);});
 test('a busy guard prevents both HTTP and a new budget reservation',()=>{const f=fixture(source);f.edit('held=true;');assert.equal(f.run().error,true);assert.equal(f.fetches,0);assert.equal(Object.values(f.ctx.records).filter(r=>r.Phase==='read_budget').length,0);});
 test('budget records cannot consume the business phase listing capacity',()=>{const f=fixture(source);f.run();assert.ok(Object.values(f.ctx.records).filter(r=>r.Phase==='read_budget').every(r=>r.Parent_ID==='api_20'&&r.Kind==='sync_api'));});
 test('a validated existing capture guard is borrowed without releasing its caller',()=>{const f=fixture(source);f.edit("held=true;records['Widget_Operation_Steps:91']={id:'91',Operation_Key:'busy_20',Booking_ID:'10',Kind:'sync_full',State:'Started',Checkpoint_JSON:JSON.stringify({phase:'source_snapshot',review_after_ms:clockMs+960000})};");assert.equal(f.run({guard_id:'91'}).error,false);assert.equal(f.ctx.held,true);assert.equal(f.fetches,1);});
 test('claimed legacy phase can lend its own guard to a current-source read',()=>{const f=fixture(source);f.edit("held=true;records['Widget_Operation_Steps:91']={id:'91',Operation_Key:'busy_20',Booking_ID:'10',Kind:'sync_full',State:'Started',Checkpoint_JSON:JSON.stringify({phase:'services',review_after_ms:clockMs+960000})};records['Widget_Operation_Steps:21']={id:'21',Parent_ID:'20',Booking_ID:'10',Kind:'sync_full',Phase:'services',State:'Started',Operation_Key:'step_20_services',Checkpoint_JSON:JSON.stringify({guard_id:'91'})};");assert.equal(f.run({attempt_id:'21'}).error,false);assert.equal(f.ctx.held,true);assert.equal(f.fetches,1);});
 test('wrong borrowed guard or phase cannot issue HTTP',()=>{for(const overrides of [{guard_id:'missing'},{attempt_id:'missing'}]){const f=fixture(source);assert.equal(f.run(overrides).error,true);assert.equal(f.fetches,0);}});
 test('borrowed guard reads the operation and booking once per invocation',()=>{
  const f=fixture(source);f.edit("held=true;records['Widget_Operation_Steps:91']={id:'91',Operation_Key:'busy_20',Booking_ID:'10',Kind:'sync_full',State:'Started',Checkpoint_JSON:JSON.stringify({phase:'source_snapshot',review_after_ms:clockMs+960000})};");
  assert.equal(f.run({guard_id:'91'}).error,false);
  for(const key of ['Widget_Operation_Steps:20','Deals:10'])assert.equal(f.ctx.crmReads.filter(x=>x===key).length,1);
 });
 test('borrowed guard never bypasses fresh binding or expiry validation',()=>{
  for(const edit of ["records['Deals:10'].Ezus_Project_ID='other';","records['Widget_Operation_Steps:20'].State='Superseded';","records['Widget_Operation_Steps:20'].Kind='other';","records['Widget_Operation_Steps:20'].Booking_ID='other';","records['Widget_Operation_Steps:20'].Phase='other';","records['Widget_Operation_Steps:20'].Checkpoint_JSON=JSON.stringify({source_project_ref:'other'});","records['Widget_Operation_Steps:91'].Checkpoint_JSON=JSON.stringify({review_after_ms:0});"]){
   const f=fixture(source);f.edit("records['Widget_Operation_Steps:91']={id:'91',Operation_Key:'busy_20',Booking_ID:'10',Kind:'sync_full',State:'Started',Checkpoint_JSON:JSON.stringify({phase:'source_snapshot',review_after_ms:clockMs+960000})};"+edit);
   assert.equal(f.run({guard_id:'91'}).error,true);assert.equal(f.fetches,0);assert.equal(Object.values(f.ctx.records).filter(r=>r.Phase==='read_budget').length,0);
  }
 });
 test('guard acquisition revalidates booking and operation after the acquisition boundary',()=>{
  for(const edit of ["records['Deals:10'].Ezus_Project_ID='other';","records['Widget_Operation_Steps:20'].Kind='other';"]){
   const f=fixture(source);f.edit("const acquireBefore=standalone.widget_operationguard;standalone.widget_operationguard=(...args)=>{const result=acquireBefore(...args);if(args[0]==='acquire'){"+edit+"}return result;};");
   assert.equal(f.run().error,true);assert.equal(f.fetches,0);
  }
 });
 return {passed,scope:'In-memory translated supplied read helper; mocked CRM and HTTP'};
}
function runTokenContract(source){
 const start=source.indexOf('token = "";');const end=source.indexOf('if(needProjectRead)',start);
 assert.ok(start>=0&&end>start,'Current coordinator token selection must be supplied');
 const fragment='string standalone.tokenGate(Bool needProjectRead,Bool travelersPhasePending,Bool servicesPhasePending)\n{\nres=Map();\n'+source.slice(start,end)+'return {"token":token};\n}';
 const ctx=vm.createContext({});vm.runInContext(runtime,ctx);vm.runInContext("var tokenCalls=0;standalone.getEzusToken=()=>{tokenCalls++;return 'cached';};",ctx);vm.runInContext(translateRead(fragment),ctx);
 let passed=0;
 for(const project of [false,true])for(const travelers of [false,true])for(const services of [false,true]){ctx.input=[project,travelers,services];ctx.tokenCalls=0;JSON.parse(vm.runInContext('tokenGate(...input)',ctx));assert.equal(ctx.tokenCalls,project||travelers||services?1:0);passed++;}
 return {passed,scope:'Exact published token selector, including cached-service and next-page continuations'};
}
module.exports={runContract,runTokenContract,fixture,conditionals,translateRead};
