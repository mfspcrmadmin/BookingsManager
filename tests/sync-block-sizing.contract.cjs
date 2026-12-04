/* Fresh deployed Deluge is supplied in memory. Planning/checkpoints are
 * simulated; this never calls CRM/Ezus or executes a business synchronization. */
const assert=require('node:assert/strict');
const vm=require('node:vm');
const crypto=require('node:crypto');
const {runtime}=require('./sync-checked-writers.contract.cjs');
const {translateRead}=require('./sync-ezus-read.contract.cjs');
function fixture(source){
 const ctx=vm.createContext({hash:s=>crypto.createHash('sha256').update(String(s)).digest('hex')});
 vm.runInContext(runtime,ctx);
 vm.runInContext(`
  String.prototype.toList=function(separator){return String(this).split(separator);};
  String.prototype.subString=String.prototype.substring;
  String.prototype.equals=function(s){return String(this)===s;};
  String.prototype.equalsIgnoreCase=function(s){return String(this).toLowerCase()===String(s).toLowerCase();};
  DM.prototype.remove=function(key){delete this.o[key];};
  zoho.encryption={sha256:hash};var savedPlan=null,phaseStates={},calls=[];
  standalone.widget_operationcheckpoint=(action,booking,kind,operation,phase,data)=>{
   calls.push({action,phase,data:JSON.parse(data)});
   if(action==='claim'&&phase==='services_plan')return __wrap(savedPlan?{success:true,skip:true,checkpoint:{plan:savedPlan}}:{success:true,skip:false,step_id:'21'}).toString();
   if(action==='complete'&&phase==='services_plan'){savedPlan=JSON.parse(data).plan;return __wrap({success:true}).toString();}
   if(action==='status')return __wrap({success:true,phases:Object.entries(phaseStates).map(([phase,state])=>({phase,state}))}).toString();
   if(action==='claim')return __wrap({success:true,skip:false,step_id:'22'}).toString();
   if(action==='replan_services'){savedPlan=JSON.parse(data).plan;return __wrap({success:true}).toString();}
   return __wrap({success:true}).toString();
  };
 `,ctx);
 vm.runInContext(translateRead(source),ctx);
 return {ctx,run(steps,overrides={}){
  ctx.input={booking_id:'10',context:{operation_id:'20',kind:'sync_full'},source_steps:steps,services_by_ref:{},service_ids:{},steps_by_ref:{},stale_steps:{},skip_deletes:false,source_snapshot_version:1,...overrides};
  return JSON.parse(vm.runInContext('sync_serviceblockclaim(__wrap(input))',ctx));
 }};
}
const items=(n,shared=false)=>Array.from({length:n},(_,i)=>({reference:'i'+i,product_reference:shared?'p':'p'+i,supplier_reference:shared?'s':'s'+i}));
const steps=(rows,n=1)=>Array.from({length:n},(_,i)=>({reference:'step'+i,date_start:'2026-12-01',items:i===0?rows:[]}));
function validate(plan,source){
 const flat=source.flatMap(s=>s.items),seen=[];
 for(const task of plan.tasks.filter(t=>t.mode==='items')){
  const selected=flat.slice(task.start,task.end);
  assert.ok(selected.length>0&&selected.length<=16);
  const products=new Set(selected.map(i=>i.product_reference||'').filter(Boolean));
  const suppliers=new Set(selected.map(i=>i.supplier_reference||'').filter(Boolean));
  assert.ok(selected.length+products.size+suppliers.size<=24);
  for(let i=task.start;i<task.end;i++)seen.push(i);
 }
 assert.deepEqual(seen,flat.map((_,i)=>i));
}
function runContract(source){
 let passed=0;const test=(name,fn)=>{try{fn();passed++;}catch(e){e.message=name+': '+e.message;throw e;}};
 test('cold distinct details retain eight-item work bounds',()=>{const f=fixture(source),s=steps(items(80));f.run(s);validate(f.ctx.savedPlan,s);assert.equal(f.ctx.savedPlan.tasks.filter(t=>t.mode==='items').length,10);});
 test('shared references halve item blocks without skipping or duplicating items',()=>{const f=fixture(source),s=steps(items(80,true),20);f.run(s);validate(f.ctx.savedPlan,s);assert.equal(f.ctx.savedPlan.tasks.filter(t=>t.mode==='items').length,5);assert.equal(f.ctx.savedPlan.tasks.filter(t=>t.mode==='steps').length,3);assert.equal(f.ctx.savedPlan.tasks.length,9);});
 test('mixed references, empty references and boundary sizes remain fully covered',()=>{
  for(const n of [0,1,7,8,9,15,16,17,31,32,33,127]){const rows=items(n).map((r,i)=>({...r,product_reference:i%3===0?'':('p'+i%4),supplier_reference:i%5===0?'':('s'+i%7)}));const s=steps(rows),f=fixture(source);f.run(s);validate(f.ctx.savedPlan,s);}
 });
 test('details with the same text remain separate product/supplier costs',()=>{const rows=items(32).map(r=>({...r,supplier_reference:r.product_reference}));const s=steps(rows),f=fixture(source);f.run(s);validate(f.ctx.savedPlan,s);assert.equal(f.ctx.savedPlan.tasks.filter(t=>t.mode==='items')[0].end,8);});
 test('legacy live-source plans retain four-step and eight-item ranges',()=>{const f=fixture(source);f.run(steps(items(80,true),20),{source_snapshot_version:0});assert.equal(f.ctx.savedPlan.tasks.filter(t=>t.mode==='items').length,10);assert.equal(f.ctx.savedPlan.tasks.filter(t=>t.mode==='steps').length,5);});
 test('retirement and commission block sizes remain unchanged',()=>{const f=fixture(source);f.run(steps(items(1)),{service_ids:{'31':true,'32':true,'33':true},stale_steps:{'41':{},'42':{},'43':{}}});for(const t of f.ctx.savedPlan.tasks){if(t.mode.startsWith('delete_'))assert.ok(t.end-t.start<=2);if(t.mode==='commission')assert.equal(t.end-t.start,1);}});
 test('an existing plan is selected without rewriting its saved ranges',()=>{const f=fixture(source),s=steps(items(40,true));f.run(s,{source_snapshot_version:0});const before=JSON.stringify(f.ctx.savedPlan),r=f.run(s);assert.equal(r.error,false);assert.equal(JSON.stringify(f.ctx.savedPlan),before);assert.equal(f.ctx.calls.filter(c=>c.action==='complete'&&c.phase==='services_plan').length,1);});
 test('a structural replan applies bounded ranges and preserves phase identity fencing',()=>{const f=fixture(source);f.run(steps(items(8)));const oldMax=f.ctx.savedPlan.tasks.length-1;f.ctx.phaseStates.services_b0='Completed';const changed=steps(items(40,true));const r=f.run(changed);assert.equal(r.replanned,true);validate(f.ctx.savedPlan,changed);assert.ok(f.ctx.savedPlan.tasks.every(t=>Number(t.phase.replace('services_b',''))>oldMax));});
 test('large repeated itineraries fit the existing 160-task ceiling',()=>{const f=fixture(source),s=steps(items(1600,true));assert.equal(f.run(s).error,false);validate(f.ctx.savedPlan,s);assert.ok(f.ctx.savedPlan.tasks.length<=160);});
 test('task capacity failure never stores a partial manifest',()=>{const f=fixture(source);const r=f.run(steps(items(1600)));assert.equal(r.error,true);assert.equal(f.ctx.savedPlan,null);});
 test('uncertain saved work still takes precedence over replanning',()=>{const f=fixture(source);f.run(steps(items(16)));const before=JSON.stringify(f.ctx.savedPlan);f.ctx.phaseStates.services_b0='Uncertain';f.run(steps(items(40,true)));assert.equal(JSON.stringify(f.ctx.savedPlan),before);assert.equal(f.ctx.calls.filter(c=>c.action==='replan_services').length,0);assert.equal(f.ctx.calls.at(-1).phase,'services_b0');});
 return {passed,scope:'Translated current planner, mocked checkpoints; no CRM/Ezus calls or runtime timing claim'};
}
module.exports={runContract,fixture};
