const assert = require('node:assert/strict');
const vm = require('node:vm');
const { fixture, translate } = require('./sync-checked-writers.contract.cjs');
module.exports.runContract = function(sources) {
  let passed = 0;
  const context = { mode: 'simple_sync_v1', booking_id: '10', operation_id: '90', attempt_id: '90', lease_id: '90', lease_token: 'nonce', kind: 'sync_full', phase: 'services' };
  for (const allowed of [true, false]) {
    const f = fixture(sources);
    vm.runInContext(`standalone.sync_simplelock=()=>JSON.stringify({success:${allowed}})`, f.ctx);
    const result = f.run('sync_checkedwrite', 'Booking_Services', {id:'31',Purchase_Price:11}, context, 'update');
    assert.equal(f.writes().length, allowed ? 1 : 0);
    assert.equal(result.id === '31', allowed); passed++;
  }
  for (const change of [{operation_id:'91'}, {attempt_id:'91'}, {lease_id:'91'}, {phase:'project'}, {kind:'reservation_assignment'}]) {
    const f = fixture(sources);
    vm.runInContext('standalone.sync_simplelock=()=>JSON.stringify({success:true})', f.ctx);
    const result = f.run('sync_writecontext','Deals','update',{...context,...change});
    assert.equal(result.verified,false); assert.equal(f.writes().length,0); passed++;
  }
  for (const outcome of ['success','failure','prewrite','throw','lock_denied']) {
    const f = fixture(sources);
    vm.runInContext(translate(sources.sync_simpleimport), f.ctx);
    f.ctx.outcome = outcome;
    vm.runInContext(`var lockCalls=[],workCalls=0; standalone.sync_simplelock=(action)=>{lockCalls.push(action);return JSON.stringify({success:outcome!=='lock_denied',lease_id:'90',lease_token:'nonce'});}; standalone.sync_simplework=()=>{workCalls++;if(outcome==='throw')throw Error('lost');return JSON.stringify({success:outcome==='success',completed:outcome==='success',error:outcome!=='success',writes_started:outcome==='prewrite'?false:undefined});}`,f.ctx);
    const result = f.run('sync_simpleimport','10',{_sync_actor:{email:'test@example.com'}});
    assert.equal(f.ctx.workCalls,outcome==='lock_denied'?0:1);
    assert.deepEqual(JSON.parse(JSON.stringify(f.ctx.lockCalls)),['success','prewrite'].includes(outcome)?['acquire','release']:['acquire']);
    assert.equal(result.success === true,outcome==='success'); passed++;
  }
  for (const change of [null, {Resource_Key:'EzusSync:11'}, {Lease_Token:'other'}, {Lease_Until:0}]) {
    const f = fixture(sources, {changeRecords: records => {
      records['Widget_Record_Leases:90'] = {id:'90',Resource_Key:'EzusSync:10',Lease_Token:'nonce',Lease_Until:3000000,...change};
    }});
    vm.runInContext(translate(sources.sync_simplelock), f.ctx);
    const result = f.run('sync_simplelock','check','10',{lease_id:'90',lease_token:'nonce'});
    assert.equal(result.success === true, change === null); passed++;
  }
  for (const name of ['sync_simpleimport','sync_simplework','sync_simplelock','sync_simpleread']) {
    assert.doesNotMatch(sources[name], /Widget_Operation_Steps|widget_workflowrecovery|widget_operationcheckpoint|Activity_Logs/);
    passed++;
  }
  return {passed,scope:'Restricted in-memory simulation; no live business execution'};
};
