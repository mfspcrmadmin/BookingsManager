/* Exercises the retirement branch extracted from freshly supplied service
 * source in memory. All writers and queue operations are simulated. */
const assert=require('node:assert/strict');
const vm=require('node:vm');
const {runtime,translate}=require('./sync-checked-writers.contract.cjs');
function fixture(source,options={}){
 const start=source.lastIndexOf('if(skipDeletes == false && stepIdsToInactivate.size() > 0)');
 const end=source.indexOf('\nres.put("inactiveStepDeleteJobsEnqueued"',start);
 assert.ok(start>=0&&end>start,'Fresh retirement branch required');
 const fragment='string standalone.retire(Map stepIdsToInactivate, Bool skipDeletes)\n{\nres=Map();stepModule="Booking_Steps";bookingId="10";writeContext=Map();stepDeleteJobErrors=List();stepDeleteJobsDeduped=0;stepDeleteJobsEnqueued=0;\n'+source.slice(start,end)+'\nres.put("error",stepDeleteJobErrors.size()>0);res.put("enqueued",stepDeleteJobsEnqueued);res.put("deduped",stepDeleteJobsDeduped);return res.toString();\n}';
 const ctx=vm.createContext({});vm.runInContext(runtime,ctx);ctx.settings=options;
 vm.runInContext(`
  var batchCalls=[],queueCalls=[];
  standalone.sync_checkedbatch=(module,rows,context,kind)=>{
   batchCalls.push({module,rows:JSON.parse(JSON.stringify(rows)),kind});
   let results=rows.map(row=>{const id=row.get('id');return settings.failId===id?{status:'error',code:'SYNC_WRITE_UNCERTAIN',retry_safe:false}:{status:'success',code:'SUCCESS',id:settings.wrongId?'999':id};});
   if(settings.shortReply)results.pop();return JSON.stringify(results);
  };
  standalone.jobs_enqueueDeleteInactiveBookingStep=(booking,id,reference)=>{
   queueCalls.push({id,reference});return __wrap(settings.queueError?{error:true,message:'queue unavailable'}:settings.dedup?{error:false,dedup_skipped:true}:{error:false,created:true});
  };
 `,ctx);
 vm.runInContext(translate(fragment),ctx);
 return {ctx,run(count=2,skip=false){ctx.input=Object.fromEntries(Array.from({length:count},(_,i)=>[String(41+i),{Step_Reference:'step'+i}]));ctx.skip=skip;return JSON.parse(vm.runInContext('retire(__wrap(input),skip)',ctx));}};
}
function runContract(source){
 let passed=0;const test=(name,fn)=>{try{fn();passed++;}catch(e){e.message=name+': '+e.message;throw e;}};
 test('two retired steps share one writer and preserve queue references',()=>{const f=fixture(source);assert.equal(f.run().enqueued,2);assert.equal(f.ctx.batchCalls.length,1);assert.deepEqual(JSON.parse(JSON.stringify(f.ctx.queueCalls)),[{id:'41',reference:'step0'},{id:'42',reference:'step1'}]);});
 test('partial failure still queues the confirmed success and does not replay',()=>{const f=fixture(source,{failId:'41'});assert.equal(f.run().error,true);assert.equal(f.ctx.queueCalls.length,1);assert.equal(f.ctx.queueCalls[0].id,'42');assert.equal(f.ctx.batchCalls.length,1);});
 test('unverifiable batch size or identities never enqueue a deletion',()=>{for(const options of [{shortReply:true},{wrongId:true}]){const f=fixture(source,options);assert.equal(f.run().error,true);assert.equal(f.ctx.queueCalls.length,0);assert.equal(f.ctx.batchCalls.length,1);}});
 test('legacy larger sets remain bounded to 100 records per writer',()=>{const f=fixture(source);assert.equal(f.run(201).enqueued,201);assert.deepEqual(Array.from(f.ctx.batchCalls,c=>c.rows.length),[100,100,1]);});
 test('skipDeletes and empty retirement sets never write or enqueue',()=>{for(const [count,skip] of [[2,true],[0,false]]){const f=fixture(source);assert.equal(f.run(count,skip).error,false);assert.equal(f.ctx.batchCalls.length,0);assert.equal(f.ctx.queueCalls.length,0);}});
 test('deduplicated jobs remain deduplicated and queue errors remain errors',()=>{const f=fixture(source,{dedup:true});assert.equal(f.run().deduped,2);const g=fixture(source,{queueError:true});assert.equal(g.run().error,true);});
 return {passed,scope:'Exact supplied retirement branch, mocked writers/queues; no business writes'};
}
module.exports={runContract};
