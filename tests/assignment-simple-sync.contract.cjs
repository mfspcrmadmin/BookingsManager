// Restricted simulation of fresh remote source held in memory; no Deluge source fixtures.
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { translate, runtime } = require('./sync-checked-writers.contract.cjs');
function fixture(source, {transition='assign_reservation',reply={error:false,success:true,completed:true,booking_id:'10',operation_id:'90'},legacy=false,completed=false,notice={success:true,communication_id:'700'}}={}) {
 const ctx=vm.createContext({inputReply:reply,inputLegacy:legacy,inputCompleted:completed,inputTransition:transition,inputNotice:notice});
 vm.runInContext(runtime,ctx);
 vm.runInContext(`
 var calls=[],completedPhases={},failures=[],directCalls=0,legacyCalls=0;
 var booking=__wrap({id:'10',Stage:'Reservation In Progress',Reservation_Rep:{id:'101'},Sales_Rep:{id:'101'},Ezus_Project_ID:'project',Desk_Ticket_ID:'ticket'});
 var parent=__wrap({id:'20',Booking_ID:'10',Kind:inputTransition==='assign_reservation'?'reservation_assignment':inputTransition==='booking_won'?'booking_won_followup':'auto_assignment',Phase:'operation',State:inputCompleted?'Completed':'Pending',Checkpoint_JSON:JSON.stringify({stage_event_id:'100',assignment_sync_required:inputTransition==='assign_reservation',...(inputLegacy?{sync_operation_id:'80'}:{assignment_sync_mode:'direct_v1'})})});
 zoho.loginuserid='system@example.com';zoho.encryption={sha256:x=>x};
 zoho.crm.getRecordById=(m,id)=>{calls.push(['read',m,String(id)]);return m==='Deals'?booking:String(id)==='20'?parent:__wrap({id:'80',Kind:'sync_full',Phase:'operation',State:'Completed',Booking_ID:'10'});};
 zoho.crm.updateRecord=(m,id,row)=>{calls.push(['update',m,String(id)]);return __wrap({id:String(id)});};
 standalone.jobs_query=q=>{calls.push(['query',q]);return JSON.stringify({data:q.includes('DealHistory')?[{id:'100',Stage:'Reservation In Progress',Modified_By:{id:'201'},Modified_Time:'2026-12-04T15:00:00+01:00'},{id:'99',Stage:'Previous',Modified_Time:'2026-12-04T14:00:00+01:00'}]:[]});};
 standalone.users_getCRMUserById=()=>JSON.stringify({error:false,user:{email:'actor@example.com'}});
 standalone.widget_operationcheckpoint=(action,b,k,id,phase,data)=>{calls.push(['checkpoint',action,phase]);if(action==='begin')return JSON.stringify({success:true,operation_id:'20',completed:inputCompleted});if(action==='claim')return JSON.stringify({success:true,skip:completedPhases[phase]===true,step_id:'21'});if(action==='complete'){completedPhases[phase]=true;return JSON.stringify({success:true});}if(action==='fail'){failures.push(JSON.parse(data));return JSON.stringify({success:true});}return JSON.stringify({success:true});};
 standalone.bp_applyBookingReservationAssignment=()=>JSON.stringify({error:false});
 standalone.changeEzusProjectStage=()=>JSON.stringify({error:false});
 standalone.sync_simpleimport=(id,args)=>{directCalls++;calls.push(['simple',JSON.parse(args.toString())]);if(inputReply==='throw')throw Error('lost');return JSON.stringify(inputReply);};
 standalone.wmc_syncprojectfromezus=()=>{legacyCalls++;calls.push(['legacy']);return JSON.stringify({error:false,completed:true,operation_id:'80'});};
 standalone.notif_sendReservationAssignment=()=>{calls.push(['notify']);return JSON.stringify({error:false});};
 standalone.notif_sendLoggedTemplate=(...args)=>{calls.push(['notify',...args.map(String)]);if(inputNotice==='throw')throw Error('lost email response');return JSON.stringify(inputNotice);};
 standalone.email_getTeamEmails=()=>[];
 `,ctx);
 vm.runInContext(translate(source),ctx);
 return {ctx,run:(id='',onePhase=false)=>{ctx.inputOp=id;ctx.inputOne=onePhase;return JSON.parse(vm.runInContext('wmc_assignmentrun("10",inputTransition,inputOp,"reviewer@example.com",inputOne)',ctx));},calls:()=>JSON.parse(JSON.stringify(ctx.calls))};
}
function runContract(source) {
 let passed=0;
 for(const transition of ['assign_reservation','booking_won','auto_assign_booking_won']){
  const f=fixture(source,{transition});const result=f.run();assert.equal(result.error,false);assert.equal(f.ctx.directCalls,1);assert.equal(f.ctx.legacyCalls,0);assert.equal(f.calls().filter(c=>c[0]==='notify').length,1);assert.equal(f.calls().filter(c=>c[0]==='query'&&c[1].includes('Widget_Operation_Steps')).length,0);passed++;
 }
 for(const reply of [{error:true,success:false,completed:false,writes_started:true},{error:false,success:true,completed:false},{error:false,success:true,completed:true,partial:true},{error:false,success:true,completed:true,operation_pending:true},{error:false,success:true,completed:true,booking_id:'other'},'throw']){
  const f=fixture(source,{reply});const result=f.run();assert.equal(result.error,true);assert.equal(f.ctx.directCalls,1);assert.equal(f.calls().filter(c=>c[0]==='notify').length,0);if(reply!=='throw')assert.equal(f.ctx.failures[0].retry_safe,false);passed++;
 }
 const noWrite=fixture(source,{reply:{error:true,success:false,completed:false,writes_started:false}});noWrite.run();assert.equal(noWrite.ctx.failures[0].retry_safe,true);passed++;
 const phases=fixture(source);for(let n=0;n<5;n++)phases.run('20',true);assert.equal(phases.ctx.directCalls,1);assert.equal(phases.calls().filter(c=>c[0]==='notify').length,1);passed++;
 const done=fixture(source,{completed:true});done.run('20');assert.equal(done.ctx.directCalls,0);assert.equal(done.calls().filter(c=>c[0]==='notify').length,0);passed++;
 for(const id of ['', '20']){const old=fixture(source,{legacy:true});old.run(id);assert.equal(old.ctx.directCalls,0);assert.equal(old.ctx.legacyCalls,1);passed++;}
 for(const transition of ['booking_won','auto_assign_booking_won']){
  const f=fixture(source,{transition});assert.equal(f.run().error,false);
  const calls=f.calls(),noticeIndex=calls.findIndex(c=>c[0]==='notify');
  assert.ok(noticeIndex<calls.findIndex(c=>c[0]==='simple'));
  assert.ok(noticeIndex<calls.findIndex(c=>c[0]==='checkpoint'&&c[1]==='claim'&&c[2]==='ezus_stage'));
  assert.equal(calls[noticeIndex][7].includes('stage:100'),true);passed++;
  const broken=fixture(source,{transition,reply:{error:true,writes_started:false}});broken.run();broken.run('20');
  assert.equal(broken.calls().filter(c=>c[0]==='notify').length,1);passed++;
  const stepped=fixture(source,{transition});const first=stepped.run('20',true);
  assert.equal(first.operation_pending,true);assert.equal(stepped.ctx.directCalls,0);
  for(let n=0;n<6;n++)stepped.run('20',true);
  assert.equal(stepped.calls().filter(c=>c[0]==='notify').length,1);assert.equal(stepped.ctx.directCalls,1);passed++;
  for(const notice of [{success:false,message:'Rejected'},'throw']){
   const failed=fixture(source,{transition,notice});assert.equal(failed.run().error,true);
   assert.equal(failed.ctx.directCalls,0);passed++;
  }
 }
 return {passed,scope:'Restricted simulation; no real assignment, sync or email executed'};
}
module.exports={runContract};
