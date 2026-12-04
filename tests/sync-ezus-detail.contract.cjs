/* Fresh deployed/prepared function text is supplied in memory, never read from
 * a local Deluge fixture. CRM and Ezus below are simulated. */
const assert=require('node:assert/strict');
const vm=require('node:vm');
const crypto=require('node:crypto');
const {runtime}=require('./sync-checked-writers.contract.cjs');
const {compile}=require('./sync-source-snapshot.contract.cjs');
function fixture(source){
 const ctx=vm.createContext({hash:s=>crypto.createHash('sha256').update(String(s)).digest('hex')});
 vm.runInContext(runtime,ctx);
 vm.runInContext(`
 var fetches=0,nextId=100,deny=false,failSave=false,wrongRef=false,failFetch=false;
 records={
  'Widget_Operation_Steps:20':{id:'20',Phase:'operation',State:'Pending',Booking_ID:'10',Kind:'sync_full',Checkpoint_JSON:JSON.stringify({source_project_ref:'project',fingerprint:'binding',skip_deletes:false})},
  'Widget_Operation_Steps:90':{id:'90',Operation_Key:'busy_20',Booking_ID:'10',Kind:'sync_full',State:'Started',Checkpoint_JSON:JSON.stringify({phase:'services_b0',review_after_ms:3000000})},
  'Deals:10':{id:'10',Ezus_Project_ID:'project'},
  'Widget_Operation_Steps:30':{id:'30',Operation_Key:'ezsrc_20',Parent_ID:'src_20',Booking_ID:'10',Phase:'source_manifest',State:'Completed',Checkpoint_JSON:JSON.stringify({version:1,operation_id:'20',kind:'sync_full',project_ref:'project',fingerprint:'binding',skip_deletes:false,capture_complete:true,expires_at_ms:999999999})}
 };
 zoho.encryption={sha256:hash};
 zoho.crm.getOrgVariable=()=>'';
 zoho.crm.searchRecords=(module,criteria)=>{const key=criteria.slice('(Operation_Key:equals:'.length,-1);return __wrap(Object.values(records).filter(r=>r.Operation_Key===key));};
 zoho.crm.getRecordById=(module,id)=>__wrap(JSON.parse(JSON.stringify(records[module+':'+id]||{})));
 zoho.crm.createRecord=(module,row)=>{const id=String(nextId++);records[module+':'+id]={...JSON.parse(JSON.stringify(row)),id};if(failSave){failSave=false;throw Error('lost acknowledgement');}return __wrap({id});};
 zoho.crm.updateRecord=(module,id,row)=>{records[module+':'+id]={...records[module+':'+id],...JSON.parse(JSON.stringify(row))};return __wrap({id:String(id)});};
 standalone.sync_writecontext=()=>__wrap({verified:!deny,guard_id:'90'}).toString();
 function detail(entity,reference){fetches++;return __wrap(failFetch?{error:true}:{error:false,result:entity==='product'?{reference:wrongRef?'other':reference,destination:{name:'Spain',subdestination_name:'Madrid',unused:'omit'},category:{name:'Activities',subcategory_name:'Tickets'},unused:'omit'}:{reference:wrongRef?'other':reference,company_name:'Supplier',name:'Name',unused:'omit'}});}
 standalone.getEzusProductByIdWithToken=reference=>detail('product',reference);
 standalone.getEzusSupplierByIdWithToken=reference=>detail('supplier',reference);
 standalone.sync_ezusread=request=>detail(request.get('entity'),request.get('reference')).toString();
 `,ctx);
 vm.runInContext(compile(source),ctx);
 return {ctx,run(entity='product',reference='ref'){ctx.input={entity,reference,token:'fake',context:{booking_id:'10',operation_id:'20',kind:'sync_full',attempt_id:'21'}};return JSON.parse(vm.runInContext('sync_ezusdetail(__wrap(input))',ctx));},edit:s=>vm.runInContext(s,ctx),get fetches(){return ctx.fetches;}};
}
function runContract(source){
 let passed=0;const test=(label,fn)=>{try{fn();passed++;}catch(e){e.message=label+': '+e.message;throw e;}};
 for(const entity of ['product','supplier'])test(entity+' is fetched once across blocks and only used fields are retained',()=>{
  const f=fixture(source);assert.equal(f.run(entity).cached,false);for(let i=0;i<10;i++)assert.equal(f.run(entity).cached,true);assert.equal(f.fetches,1);
  const out=f.run(entity).result;assert.equal(out.unused,undefined);if(entity==='product')assert.equal(out.destination.unused,undefined);
 });
 test('product and supplier references have distinct cache identities',()=>{const f=fixture(source);f.run();f.run('supplier');assert.equal(f.fetches,2);});
 test('different references remain independent',()=>{const f=fixture(source);f.run('product','a');f.run('product','b');assert.equal(f.fetches,2);});
 test('a rejected detail is not cached and never becomes blank success',()=>{const f=fixture(source);f.edit('failFetch=true;');assert.equal(f.run().error,true);assert.equal(Object.values(f.ctx.records).filter(r=>r.Phase==='source_detail').length,0);});
 test('wrong detail reference cannot be cached',()=>{const f=fixture(source);f.edit('wrongRef=true;');assert.equal(f.run().error,true);});
 test('lost cache acknowledgement is reconciled without a second Ezus read',()=>{const f=fixture(source);f.edit('failSave=true;');assert.equal(f.run().error,true);assert.equal(f.run().cached,true);assert.equal(f.fetches,1);});
 test('corrupt cache stops without refetching',()=>{const f=fixture(source);f.run();f.edit("const r=Object.values(records).find(r=>r.Phase==='source_detail');const p=JSON.parse(r.Checkpoint_JSON);p.payload.category.name='changed';r.Checkpoint_JSON=JSON.stringify(p);");assert.equal(f.run().error,true);assert.equal(f.fetches,1);});
 test('unclaimed phase cannot read or populate the cache',()=>{const f=fixture(source);f.edit('deny=true;');assert.equal(f.run().error,true);assert.equal(f.fetches,0);});
 test('expired capture cannot be refreshed implicitly',()=>{const f=fixture(source);f.edit("const r=records['Widget_Operation_Steps:30'];const p=JSON.parse(r.Checkpoint_JSON);p.expires_at_ms=0;r.Checkpoint_JSON=JSON.stringify(p);");assert.equal(f.run().error,true);assert.equal(f.fetches,0);});
 test('changed project, source identity or fingerprint prevents use',()=>{
  for(const edit of ["records['Deals:10'].Ezus_Project_ID='other';","records['Widget_Operation_Steps:30'].Booking_ID='other';","records['Widget_Operation_Steps:20'].Checkpoint_JSON=JSON.stringify({fingerprint:'other'});"]){const f=fixture(source);f.edit(edit);assert.equal(f.run().error,true);assert.equal(f.fetches,0);}
 });
 test('technical detail rows stay outside business phase pagination',()=>{const f=fixture(source);f.run();assert.ok(Object.values(f.ctx.records).filter(r=>r.Phase==='source_detail').every(r=>r.Parent_ID==='dtl_20'&&r.Kind==='sync_source'));});
 return {passed,scope:'In-memory translated supplied detail helper; mocked CRM and Ezus'};
}
module.exports={runContract,fixture};
