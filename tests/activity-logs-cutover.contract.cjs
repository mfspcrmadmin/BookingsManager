// Supply current remote sources in memory. This file contains no CRM source.
const assert = require('node:assert/strict');
const vm = require('node:vm');
const {translate, runtime} = require('./sync-checked-writers.contract.cjs');

function runCutoverContract(sources) {
  let passed = 0;
  const test = (label, fn) => {try {fn();passed++;} catch(error){error.message=label+': '+error.message;throw error;}};
  for (const name of ['wmc_syncprojectfromezus','wmc_assignmentrun','syncservicesfromezuswithtoken','syncservicesfromezusopt','copyquote_cleanupbatch']) {
    test(name+' has no Activity Logs calls',()=>{
      assert.equal(typeof sources[name], 'string');
      assert.doesNotMatch(sources[name], /Activity_Logs|standalone\.audit_sync|activity_log_warning/);
    });
  }
  const services = sources.syncservicesfromezuswithtoken;
  test('service writers have no fallback calls or synthetic operation IDs',()=>{
    assert.doesNotMatch(services, /fallbackStep\w+|legacy_sync_/);
    assert.match(services, /SYNC_CONTEXT_REQUIRED/);
    assert.equal((services.match(/res.put\("message","Step synchronization stopped after an unconfirmed result/g)||[]).length,8);
    assert.equal((services.match(/res.put\("message","Service synchronization stopped after an unconfirmed result/g)||[]).length,9);
  });
  test('finalization preserves the last-sync fields and durable phase',()=>{
    const main=sources.wmc_syncprojectfromezus;
    for (const field of ['Last_Ezus_Sync_At','Last_Ezus_Sync_By','Last_Ezus_Sync_Operation_ID']) assert.ok(main.includes(field));
    assert.match(main,/widget_operationcheckpoint\("complete",bookingId,wmKind,wmOperationId,"audit"/);
    assert.doesNotMatch(main,/audit_status|audit_version|syncActivityRes/);
  });

  const assignment=sources.wmc_assignmentrun;
  const start=assignment.indexOf('stageRetrySafe = true;');
  const end=assignment.indexOf('phaseResult.put("operation_id",preflightSyncId);',start);
  assert.ok(start>0&&end>start,'Current assignment batch logic must be present');
  const fragment='string standalone.cutovercheck(List stageBatches)\n{\nstageWriteContext = Map();\nphaseResult = {"error":false};\n'+assignment.slice(start,end)+'\nreturn phaseResult.toString();\n}';
  function run(replies) {
    const ctx=vm.createContext({inputReplies:replies,inputBatches:replies.map(()=>[{id:'31'}])});
    vm.runInContext(runtime,ctx);
    vm.runInContext('var stageAnswers=__wrap(inputReplies); standalone.sync_checkedbatch=()=>stageAnswers.shift().toString();',ctx);
    vm.runInContext(translate(fragment),ctx);
    return JSON.parse(vm.runInContext('cutovercheck(__wrap(inputBatches))',ctx));
  }
  const success={code:'SUCCESS',status:'success',writes_started:true};
  const noOp={code:'SUCCESS',status:'success',writes_started:false};
  const noWrite={code:'SYNC_READ_UNCONFIRMED',status:'error',retry_safe:true,writes_started:false};
  test('a later prewrite rejection cannot make earlier successes retry safe',()=>{const r=run([[success],[noWrite]]);assert.equal(r.error,true);assert.equal(r.retry_safe,false);});
  test('no-op plus a prewrite rejection remains safe without replayed writes',()=>{const r=run([[noOp],[noWrite]]);assert.equal(r.error,true);assert.equal(r.retry_safe,true);});
  test('incomplete batch receipts require review',()=>{const r=run([[]]);assert.equal(r.error,true);assert.equal(r.retry_safe,false);});
  test('uncertain receipt does not allow retry',()=>{const r=run([[{code:'SYNC_WRITE_UNCERTAIN',status:'error',retry_safe:false,writes_started:true}]]);assert.equal(r.error,true);assert.equal(r.retry_safe,false);});
  test('legacy entry delegates to the durable coordinator with service-only options',()=>{
    const source=sources.syncservicesfromezusopt;
    const name=source.match(/^string standalone\.(\w+)/)[1];
    const ctx=vm.createContext({});vm.runInContext(runtime,ctx);
    vm.runInContext('standalone.wmc_syncprojectfromezus=(id,args)=>{events.push([id,JSON.parse(args)]);return JSON.stringify({error:false});};',ctx);
    vm.runInContext(translate(source),ctx);
    vm.runInContext(`${name}('10',Map(),true)`,ctx);
    const calls=JSON.parse(JSON.stringify(ctx.events));assert.equal(calls.length,1);
    assert.deepEqual(calls[0],['10',{options:{syncProject:false,syncTravelers:false,syncServices:true,dryRun:false,skipDeletes:true}}]);
  });
  return {passed,scope:'Restricted simulation and contracts from supplied sources; no business function executed'};
}
module.exports={runCutoverContract};
