const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
function fixture(reply) {
 const ctx=vm.createContext({});
 vm.runInContext(fs.readFileSync('app/js/workflow-operation-api.js','utf8').replace(/^export /gm,''),ctx);
 const calls=[];
 const crm={FUNCTIONS:{execute:async(name,config)=>{calls.push({name,args:JSON.parse(config.arguments)});if(reply instanceof Error)throw reply;return reply;}}};
 return {calls,run:(name='syncprojectfromezus',args={bookingId:'10',args:'{}'})=>ctx.executeSimpleSync(crm,name,args)};
}
test('Sync makes one direct call without status, resume or stale operation identity',async()=>{
 const f=fixture({error:false,success:true,completed:true});
 await f.run('syncprojectfromezus',{bookingId:'10',args:JSON.stringify({execution_mode:'step',operation_id:'old',options:{syncServices:true}})});
 assert.equal(f.calls.length,1);assert.equal(f.calls[0].name,'syncprojectfromezus');
 const options=JSON.parse(f.calls[0].args.args);assert.equal(options.execution_mode,undefined);assert.equal(options.operation_id,undefined);assert.equal(options.options.syncServices,true);
});
test('selective sync preserves the Map argument and sync type',async()=>{const f=fixture({error:false,completed:true});await f.run('sync_runprojectfromezus',{bookingId:'10',syncType:'services',args:{operationId:'old'}});assert.equal(f.calls.length,1);assert.equal(typeof f.calls[0].args.args,'object');assert.equal(f.calls[0].args.syncType,'services');assert.equal(f.calls[0].args.args.operationId,undefined);});
test('failure, uncertainty, partial results and old continuation replies never repeat an import',async()=>{
 for(const reply of [Error('lost'),{error:true,message:'rejected'},{error:false,partial:true},{error:false,operation_pending:true,checkpoint_confirmed:true,operation_id:'99'},{error:false,completed:false}]){const f=fixture(reply);await assert.rejects(f.run());assert.equal(f.calls.length,1);}
});
test('dry run is rejected before sending a request',async()=>{const f=fixture({});await assert.rejects(f.run('syncprojectfromezus',{bookingId:'10',args:'{"dryRun":true}'}));assert.equal(f.calls.length,0);});
