/* Supplied current Deluge sources stay in memory. This simulates control flow,
 * storage faults and HTTP responses; it does not execute Deluge or call Ezus. */
const assert = require('node:assert/strict');
const vm = require('node:vm');
const crypto = require('node:crypto');
const {translate, runtime} = require('./sync-checked-writers.contract.cjs');

function compile(source) {
  return translate(source.replace(/invokeurl\s*\[[\s\S]*?\]/g, block=>block.includes('crm_oauth_connection')?'__snapshotFetch()':'__pageFetch()')
    .replace('if(root.get("capture_complete") == true,"Completed","Pending")',
      '(root.get("capture_complete") == true ? "Completed" : "Pending")'))
    .replace(/\. length \( \)/g, '.length');
}
function fixture(sources, pages) {
  const ctx = vm.createContext({hash:s=>crypto.createHash('sha256').update(String(s)).digest('hex'),encode64:s=>Buffer.from(String(s),'utf8').toString('base64'),decode64:s=>Buffer.from(String(s),'base64').toString('utf8')});
  vm.runInContext(runtime,ctx);
  vm.runInContext(`
    String.prototype.subString=String.prototype.substring;
    String.prototype.toList=function(separator){return String(this).split(separator);};
    var fault={}, fetched=0, nextId=100, held=false, snapshotReads=0, individualSourceReads=0;
    records={
      'Widget_Operation_Steps:20':{id:'20',Phase:'operation',State:'Pending',Kind:'sync_full',Booking_ID:'10',Operation_Key:'active',Checkpoint_JSON:JSON.stringify({source_binding_version:2,source_project_ref:'project',fingerprint:'binding',skip_deletes:false})},
      'Deals:10':{id:'10',Ezus_Project_ID:'project'}
    };
    zoho.encryption={sha256:hash,base64Encode:encode64,base64Decode:decode64}; zoho.crm.getOrgVariable=()=>'';
    zoho.crm.searchRecords=(module,criteria)=>{
      const key=criteria.slice('(Operation_Key:equals:'.length,-1);
      return __wrap(Object.values(records).filter(r=>r.Operation_Key===key));
    };
    zoho.crm.getRecordById=(module,id)=>{const row=records[module+':'+id]||{};if(['source_page','source_chunk'].includes(row.Phase))individualSourceReads++;return __wrap(JSON.parse(JSON.stringify(row)));};
    zoho.crm.createRecord=(module,row)=>{
      const raw=JSON.parse(JSON.stringify(row));
      if(fault.normalize&&raw.Phase==='source_chunk')raw.Checkpoint_JSON=raw.Checkpoint_JSON.replace(/<[^>]*>/g,'').trim();
      if(Object.values(records).some(r=>raw.Operation_Key&&r.Operation_Key===raw.Operation_Key))return __wrap({code:'DUPLICATE_DATA'});
      const id=String(nextId++); records[module+':'+id]={...raw,id};
      if(fault.create===raw.Phase){fault.create=null;throw Error('lost create acknowledgement');}
      return __wrap({id});
    };
    zoho.crm.updateRecord=(module,id,row)=>{
      records[module+':'+id]={...records[module+':'+id],...JSON.parse(JSON.stringify(row))};
      if(fault.update){fault.update=false;throw Error('lost update acknowledgement');}
      return __wrap({id:String(id)});
    };
    standalone.widget_operationguard=(action,booking,kind,op,phase,reviewing,id)=>{
      if(action==='release'){held=false;records['Widget_Operation_Steps:90'].State='Completed';return __wrap({success:true}).toString();}
      if(held)return __wrap({success:false,error:true,message:'busy'}).toString();
      held=true;records['Widget_Operation_Steps:90']={id:'90',Operation_Key:'busy_20',State:'Started',Kind:kind,Phase:'lease',Booking_ID:'10',Checkpoint_JSON:JSON.stringify({phase:'source_snapshot',reviewing:true,review_after_ms:3000000})};
      return __wrap({success:true,guard_id:'90'}).toString();
    };
    function __pageFetch(){fetched++;const page=inputPages.shift();if(page instanceof Error)throw page;return __wrap(page?.http?{responseCode:page.http,responseText:'{}'}:{responseCode:200,responseText:JSON.stringify(page)});}
    function __snapshotFetch(){
      const offset=snapshotReads++*200;
      let rows=Object.values(records).filter(r=>r.Parent_ID==='src_20').sort((a,b)=>Number(a.id)-Number(b.id));
      if(fault.batchDuplicate)rows.push({...rows[0]});
      if(fault.batchForeign)rows[0]={...rows[0],Booking_ID:'other'};
      const data=rows.slice(offset,offset+200),info={more_records:rows.length>offset+200};
      if(fault.batchMissingInfo)return __wrap({responseCode:200,responseText:JSON.stringify({data})});
      if(fault.batchShort){info.more_records=true;data.splice(1);}
      return __wrap({responseCode:fault.batchHttp||200,responseText:JSON.stringify({data,info})});
    }
    standalone.sync_ezusread=()=>{const r=__pageFetch();return __wrap(r.get('responseCode')===200?{error:false,result:JSON.parse(r.get('responseText'))}:{error:true,code:'EZUS_API_QUOTA',retryable:false,message:'quota'}).toString();};
  `,ctx);
  ctx.inputPages=pages;
  vm.runInContext(compile(sources.sync_sourcepage),ctx);
  vm.runInContext('standalone.sync_sourcepage=sync_sourcepage;',ctx);
  vm.runInContext(compile(sources.sync_itinerarysnapshot),ctx);
  return {ctx,run(overrides={}) {
    ctx.input={booking_id:'10',operation_id:'20',kind:'sync_full',project_ref:'project',alternative_ref:'alt',token:'fake',...overrides};
    ctx.snapshotReads=0;
    return JSON.parse(vm.runInContext('sync_itinerarysnapshot(__wrap(input))',ctx));
  },get fetches(){return ctx.fetched;},edit(code){vm.runInContext(code,ctx);}};
}
const step=(id='s1',item='i1',notes='')=>({reference:id,items_count:1,items:[{reference:item,notes}]});
const page=(steps=[step()],next_token='')=>({steps,next_token});
function runContract(sources) {
  assert.equal(typeof sources.sync_sourcepage,'string');
  assert.equal(typeof sources.sync_itinerarysnapshot,'string');
  let count=0;
  const test=(label,fn)=>{try{fn();count++;}catch(e){e.message=label+': '+e.message;throw e;}};
  test('capture resumes by page and completed blocks reuse source without HTTP',()=>{
    const f=fixture(sources,[page([step()],'next'),page([step('s2','i2')])]);
    assert.equal(f.run().source_pending,true);assert.equal(f.fetches,1);
    assert.equal(f.run().source_pending,true);assert.equal(f.fetches,2);
    for(let i=0;i<20;i++){const r=f.run();assert.equal(r.error,false);assert.equal(r.result.length,2);}
    assert.equal(f.fetches,2);
  });
  for(const phase of ['source_manifest','source_page','source_chunk'])test('lost '+phase+' acknowledgement is recoverable without business writes',()=>{
    const f=fixture(sources,[page(),page()]);f.ctx.phase=phase;f.edit('fault.create=phase;');
    assert.equal(f.run().error,true);
    let result=f.run();if(result.source_pending)result=f.run();
    assert.equal(result.error,false);assert.equal(result.result.length,1);
    if(phase==='source_page')assert.equal(f.fetches,1);
    assert.ok(Object.values(f.ctx.records).every(r=>['operation','lease','source_manifest','source_page','source_chunk',undefined].includes(r.Phase)));
  });
  test('lost root update acknowledgement never repeats a saved page',()=>{
    const f=fixture(sources,[page()]);f.edit('fault.update=true;');assert.equal(f.run().error,true);
    assert.equal(f.run().error,false);assert.equal(f.fetches,1);
  });
  test('saved pages survive HTTP failure and retry only the missing page',()=>{
    const f=fixture(sources,[page([step()],'next'),{http:429},page([step('s2','i2')])]);
    f.run();assert.equal(f.run().error,true);assert.equal(f.run().source_pending,true);assert.equal(f.run().result.length,2);assert.equal(f.fetches,3);
  });
  test('a corrupt chunk is rejected and never fetched again',()=>{
    const f=fixture(sources,[page()]);f.run();f.edit("Object.values(records).find(r=>r.Phase==='source_chunk').Checkpoint_JSON='corrupt';");
    assert.equal(f.run().error,true);assert.equal(f.fetches,1);
  });
  test('a missing captured page cannot silently be fetched anew',()=>{
    const f=fixture(sources,[page()]);f.run();f.edit("delete records[Object.keys(records).find(k=>records[k].Phase==='source_page')];");
    assert.equal(f.run().error,true);assert.equal(f.fetches,1);
  });
  test('expiry prevents reuse or silent replacement',()=>{
    const f=fixture(sources,[page()]);f.run();f.edit("const r=Object.values(records).find(r=>r.Phase==='source_manifest');const p=JSON.parse(r.Checkpoint_JSON);p.expires_at_ms=0;r.Checkpoint_JSON=JSON.stringify(p);");
    assert.equal(f.run().error,true);assert.equal(f.fetches,1);
  });
  test('booking relink and superseded operation block snapshot access',()=>{
    for(const edit of ["records['Deals:10'].Ezus_Project_ID='other';","records['Widget_Operation_Steps:20'].State='Superseded';"]){const f=fixture(sources,[page()]);f.edit(edit);assert.equal(f.run().error,true);assert.equal(f.fetches,0);}
  });
  test('changed alternative cannot reuse the snapshot',()=>{const f=fixture(sources,[page()]);f.run();assert.equal(f.run({alternative_ref:'other'}).error,true);assert.equal(f.fetches,1);});
  test('duplicate references across pages prevent all writers',()=>{
    for(const duplicate of [step('s1','i2'),step('s2','i1')]){const f=fixture(sources,[page([step()],'next'),page([duplicate])]);f.run();f.run();assert.equal(f.run().error,true);}
  });
  test('page completeness is preserved and mismatched counts rejected',()=>{
    const incomplete=step();delete incomplete.items_count;const f=fixture(sources,[page([incomplete])]);f.run();assert.equal(f.run().source_complete,false);
    const invalid=step();invalid.items_count=2;const g=fixture(sources,[page([invalid])]);assert.equal(g.run().error,true);
  });
  test('empty source never imports or authorizes retirement',()=>{const f=fixture(sources,[page([])]);f.run();assert.equal(f.run().error,true);});
  test('cursor cycles are rejected',()=>{const f=fixture(sources,[page([step()],'next'),page([step('s2','i2')],'next')]);f.run();assert.equal(f.run().error,true);assert.equal(f.fetches,2);});
  test('large steps cross chunk boundaries without data loss',()=>{const notes='ñ😀\\\"\n'.repeat(12000);const f=fixture(sources,[page([step('s1','i1',notes)])]);f.run();assert.equal(f.run().result[0].items[0].notes,notes);assert.ok(Object.values(f.ctx.records).filter(r=>r.Phase==='source_chunk').length>1);});
  test('storage rows cannot pollute the business phase history',()=>{const f=fixture(sources,[page()]);f.run();assert.ok(Object.values(f.ctx.records).filter(r=>r.Kind==='sync_source').every(r=>r.Parent_ID==='src_20'&&r.Parent_ID!=='20'));});
  test('encoded chunks preserve Unicode, markup and whitespace under text normalization',()=>{
    const notes='  <p>España 日本 😀</p>\n\t'.repeat(2500);
    const f=fixture(sources,[page([step('s1','i1',notes)])]);f.edit('fault.normalize=true;');
    assert.equal(f.run().source_pending,true);assert.equal(f.run().result[0].items[0].notes,notes);
    const chunks=Object.values(f.ctx.records).filter(r=>r.Phase==='source_chunk');
    assert.ok(chunks.length>1);assert.ok(chunks.every(r=>/^[A-Za-z0-9+/=]+$/.test(r.Checkpoint_JSON)&&r.Checkpoint_JSON.length<=24000));
  });
  test('new encoding does not reuse incomplete raw chunks from an earlier capture',()=>{
    const f=fixture(sources,[page()]);
    f.edit("records['Widget_Operation_Steps:99']={id:'99',Operation_Key:'ezsrc_20_p1_c0',Parent_ID:'src_20',Booking_ID:'10',Phase:'source_chunk',State:'Completed',Checkpoint_JSON:'changed raw text'};");
    assert.equal(f.run().source_pending,true);assert.equal(f.run().error,false);
  });
  test('legacy complete raw pages remain readable',()=>{
    const f=fixture(sources,[page()]);assert.equal(f.run().source_pending,true);
    f.edit(`const p=Object.values(records).find(r=>r.Phase==='source_page');const e=JSON.parse(p.Checkpoint_JSON);const c=records['Widget_Operation_Steps:'+e.chunks[0].id];c.Checkpoint_JSON=zoho.encryption.base64Decode(c.Checkpoint_JSON);c.Operation_Key='ezsrc_20_p1_c0';e.version=1;e.chunks[0].hash=hash(c.Checkpoint_JSON);delete e.encoding;delete e.storage_hash;delete e.storage_length;p.Checkpoint_JSON=JSON.stringify(e);`);
    assert.equal(f.run().result[0].reference,'s1');assert.equal(f.fetches,1);
  });
  test('busy snapshot guard prevents HTTP and storage',()=>{const f=fixture(sources,[page()]);f.edit('held=true;');assert.equal(f.run().error,true);assert.equal(f.fetches,0);});
  test('100-page capture remains resumable and reads each source page once',()=>{
    const f=fixture(sources,Array.from({length:100},(_,i)=>page([step('s'+i,'i'+i)],i===99?'':'cursor'+i)));
    for(let i=0;i<100;i++)assert.equal(f.run().source_pending,true);
    assert.equal(f.run().result.length,100);assert.equal(f.fetches,100);
    assert.equal(f.ctx.snapshotReads,2);
  });
  test('reconstruction uses one CRM batch without individual page or chunk reads',()=>{
    const f=fixture(sources,[page([step()],'next'),page([step('s2','i2')])]);f.run();f.run();
    const before=f.ctx.individualSourceReads;
    assert.equal(f.run().result.length,2);assert.equal(f.ctx.snapshotReads,1);
    assert.equal(f.ctx.individualSourceReads,before);assert.equal(f.fetches,2);
  });
  test('invalid batch responses cannot authorize reconstruction or trigger Ezus reads',()=>{
    for(const fault of ['batchDuplicate','batchForeign','batchMissingInfo','batchShort','batchHttp']){
      const f=fixture(sources,[page()]);f.run();f.ctx.fault[fault]=fault==='batchHttp'?500:true;
      assert.equal(f.run().error,true);assert.equal(f.fetches,1);
    }
  });
  test('missing chunks and altered cursor chains stop before any writer',()=>{
    for(const edit of ["delete records[Object.keys(records).find(k=>records[k].Phase==='source_chunk')];","const p=Object.values(records).find(r=>r.Phase==='source_page');const e=JSON.parse(p.Checkpoint_JSON);e.next_cursor='unexpected';p.Checkpoint_JSON=JSON.stringify(e);"]){
      const f=fixture(sources,[page()]);f.run();f.edit(edit);assert.equal(f.run().error,true);assert.equal(f.fetches,1);
    }
  });
  return {passed:count,scope:'In-memory translated supplied sources, mocked CRM and Ezus; no real synchronization'};
}
module.exports={runContract,fixture,compile};
