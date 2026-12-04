const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const timeout={error:true,code:'EZUS_READ_RETRY',retry_policy_version:1,retry_scope:'ezus_read',retryable:true,retry_after_seconds:5,retry_budget_remaining:2,operation_id:'99',booking_id:'123',message:'Ezus read timed out'};
const safe={operation_id:'99',kind:'sync_full',can_resume:true,may_be_running:false,needs_review:false,phases:[{phase:'project',state:'Completed'}]};
function fixture(operations=[safe], results=[timeout,{error:false,completed:true,operation_id:'99'}], header){
 const ctx=vm.createContext({}); vm.runInContext(fs.readFileSync('app/js/workflow-operation-api.js','utf8').replace(/^export /gm,''),ctx);
 const calls=[],progress=[];
 const crm={FUNCTIONS:{execute:async(name,config)=>{assert.equal(name,'widget_recordlease');const request=JSON.parse(JSON.parse(JSON.parse(config.arguments).requestBody).requestBody);calls.push(request);if(request.action==='status')return {success:true,operations};const result=results.shift()||timeout;if(result instanceof Error)throw result;return result;}},API:{getRecord:async config=>{calls.push({action:'read',...config});return {data:header?[header]:[]};}}};
 return {calls,progress,run:()=>ctx.executeWorkflowOperation(crm,{action:'resume',bookingId:'123',operationId:'99'},{onProgress:r=>progress.push(r)})};
}
test('persisted server read policy checks saved status and resumes the same safe journal',async()=>{const t=fixture();assert.equal((await t.run()).completed,true);assert.deepEqual(t.calls.map(c=>c.action),['resume','status','resume']);assert.ok(t.progress.some(p=>p.checking_saved_progress));assert.ok(t.calls.every(c=>c.operationId==null||c.operationId==='99'));});
test('safe failed prewrite phase can continue after a budgeted read failure',async()=>{const t=fixture([{...safe,phases:[{state:'Failed',retry_safe:true}]}],[{...timeout,code:'EZUS_READ_COOLDOWN'},{error:false}]);await t.run();assert.equal(t.calls.filter(c=>c.action==='resume').length,2);});
test('running, uncertain, unsafe, obsolete and duplicate histories never repeat writers',async()=>{for(const operations of [[{...safe,may_be_running:true}],[{...safe,needs_review:true}],[{...safe,phases:[{state:'Started'}]}],[{...safe,phases:[{state:'Failed',retry_safe:false}]}],[{...safe,obsolete:true}],[safe,safe],[{...safe,kind:'project_creation'}]]){const t=fixture(operations);await assert.rejects(t.run());assert.equal(t.calls.filter(c=>c.action==='resume').length,1);}});
test('absent pending record needs exact persisted completion evidence',async()=>{for(const header of [undefined,{id:'99',Booking_ID:'other',Phase:'operation',State:'Completed',Kind:'sync_full'},{id:'99',Booking_ID:'123',Phase:'operation',State:'Pending',Kind:'sync_full'}]){const t=fixture([],undefined,header);await assert.rejects(t.run());assert.equal(t.calls.filter(c=>c.action==='resume').length,1);}const t=fixture([],undefined,{id:'99',Booking_ID:'123',Phase:'operation',State:'Completed',Kind:'sync_full'});assert.equal((await t.run()).completed,true);assert.equal(t.calls.filter(c=>c.action==='resume').length,1);});
test('persistent timeout has bounded attempts',async()=>{const t=fixture([safe],[timeout,timeout,timeout]);await assert.rejects(t.run());assert.equal(t.calls.filter(c=>c.action==='resume').length,3);assert.equal(t.calls.filter(c=>c.action==='status').length,2);});
test('network loss, browser uncertainty and unrelated errors never authorize retry',async()=>{for(const result of [Error('network lost'),{error:true,message:'timeout'},{...timeout,operation_id:'100'},{...timeout,booking_id:'456'}]){const t=fixture([safe],[result]);await assert.rejects(t.run());assert.equal(t.calls.length,1);}});

test('quota, exhausted budget, malformed policy and legacy timeouts cannot authorize automatic replay',async()=>{
 for(const result of [
  {...timeout,code:'EZUS_API_QUOTA'}, {...timeout,code:'EZUS_READ_BUDGET_EXHAUSTED'},
  {...timeout,retryable:false}, {...timeout,retry_policy_version:2}, {...timeout,retry_scope:'write'},
  {...timeout,retry_after_seconds:61}, {...timeout,retry_after_seconds:-1}, {...timeout,retry_after_seconds:'5'},
  {...timeout,retry_budget_remaining:0}, {...timeout,retry_budget_remaining:3}, {...timeout,operation_id:undefined},
  {error:true,code:'EZUS_ITINERARY_READ_TIMEOUT'},
  {error:true,diagnostic_code:'RECOVERY_RUNTIME_ERROR',message:'API call taking too long to respond'}
 ]){const t=fixture([safe],[result]);await assert.rejects(t.run());assert.equal(t.calls.length,1);}
});

test('server backoff is observed only after confirming safe journal state',async()=>{
 const delays=[],calls=[];
 const ctx=vm.createContext({setTimeout:(fn,delay)=>{if(delay===5000||delay===15000){delays.push(delay);queueMicrotask(fn);}return 1;},clearTimeout:()=>{}});
 vm.runInContext(fs.readFileSync('app/js/workflow-operation-api.js','utf8').replace(/^export /gm,''),ctx);
 const responses=[timeout,{...timeout,retry_after_seconds:15,retry_budget_remaining:1},{error:false,completed:true,operation_id:'99'}];
 const crm={FUNCTIONS:{execute:async(name,config)=>{const request=JSON.parse(JSON.parse(JSON.parse(config.arguments).requestBody).requestBody);calls.push(request.action);return request.action==='status'?{success:true,operations:[safe]}:responses.shift();}}};
 await ctx.executeWorkflowOperation(crm,{action:'resume',bookingId:'123',operationId:'99'});
 assert.deepEqual(delays,[5000,15000]);assert.deepEqual(calls,['resume','status','resume','status','resume']);
});
