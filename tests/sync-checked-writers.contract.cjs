/* Contract runner for freshly fetched Deluge held in memory.
 * No deployed source is stored here. The caller must supply all six sources.
 * This is a restricted JavaScript simulation, not a Deluge runtime test.
 */
const assert = require('node:assert/strict');
const vm = require('node:vm');

const names = ['sync_readrecord', 'sync_readbatch', 'sync_writeplan', 'sync_writecontext', 'sync_checkedbatch', 'sync_checkedwrite'];

function tokenize(source) {
  return source.match(/"(?:\\.|[^"\\])*"|\/\/[^\n]*|\d+(?:\.\d+)?|[A-Za-z_]\w*|==|!=|>=|<=|&&|\|\||[^\s]/g).filter(t => !t.startsWith('//'));
}

function translate(source) {
  const head = source.match(/^string standalone\.(\w+)\(([^\n]*)\)\s*\{/);
  assert.ok(head, 'Only the reviewed standalone string signatures are supported');
  const args = head[2].split(',').map(p => p.trim().split(/\s+/).at(-1)).filter(Boolean);
  let body = source.slice(head[0].length, source.lastIndexOf('}'));
  body = body.replace(/invokeurl\s*\[[\s\S]*?\]/g, text => text.includes('+ "/" + recordId')
    ? '__readRecord(moduleName,recordId)' : '__readBatch(moduleName,ids,fieldGroup)');
  const tokens = tokenize(body);
  const locals = new Set();
  for (let i = 0; i < tokens.length; i++) {
    if (/^[A-Za-z_]\w*$/.test(tokens[i]) && tokens[i + 1] === '=' && tokens[i - 1] !== '.') locals.add(tokens[i]);
  }
  args.forEach(a => locals.delete(a));
  function expressionBraces(start) {
    let depth = 0;
    for (let i = start + 1; i < tokens.length; i++) {
      const t = tokens[i];
      if (['{', '(', '['].includes(t)) depth++;
      if (['}', ')', ']'].includes(t)) { if (!depth) break; depth--; }
      if (!depth && t === ':') return true;
      if (!depth && t === ',') return false;
    }
    return false;
  }
  const out = [];
  const braces = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t === 'for' && tokens[i + 1] === 'each') {
      const name = tokens[i + 2];
      assert.equal(tokens[i + 3], 'in');
      out.push('for (var', name, 'of');
      i += 3;
      let depth = 0;
      while (i + 1 < tokens.length) {
        const next = tokens[i + 1];
        if (next === '{' && depth === 0) break;
        i++;
        if (['(', '['].includes(tokens[i])) depth++;
        if ([')', ']'].includes(tokens[i])) depth--;
        out.push(tokens[i]);
      }
      out.push(')');
      continue;
    }
    if (t === '{') {
      const prev = tokens[i - 1];
      const expression = ['=', 'return', '(', ',', ':', '!', '&&', '||'].includes(prev);
      if (expression) {
        const map = expressionBraces(i);
        braces.push(map ? 'map' : 'list');
        out.push(map ? '__wrap({' : '__wrap([');
      } else {
        braces.push('block'); out.push('{');
      }
    } else if (t === '}') {
      const kind = braces.pop();
      out.push(kind === 'map' ? '})' : kind === 'list' ? '])' : '}');
    } else out.push(t);
  }
  assert.equal(braces.length, 0);
  return `function ${head[1]}(${args.join(',')}) { var ${[...locals].join(',')}; ${out.join(' ')} }`;
}

const runtime = `
class DM {
 constructor(o={}) { this.o=o; }
 get(k) { return this.o[k] ?? null; }
 put(k,v) { this.o[k]=v; }
 keys() { return Object.keys(this.o); }
 containKey(k) { return Object.prototype.hasOwnProperty.call(this.o,k); }
 size() { return this.keys().length; }
 isEmpty() { return !this.size(); }
 toString() { return JSON.stringify(this.o); }
 toJSON() { return this.o; }
}
function __wrap(v) { return v instanceof DM ? v : Array.isArray(v) ? Array.from(v,__wrap) : v && typeof v==='object' ? new DM(Object.fromEntries(Object.entries(v).map(([k,x])=>[k,__wrap(x)]))) : v; }
function Map() { return new DM(); }
function List() { return []; }
function ifnull(a,b) { return a==null?b:a; }
String.prototype.matches=function(p){return new RegExp(p).test(this);};
String.prototype.contains=function(s){return this.includes(s);};
String.prototype.toMap=function(){return __wrap(JSON.parse(this));};
String.prototype.toJSONList=function(){return __wrap(JSON.parse(this));};
String.prototype.toLong=function(){return Number(this);};
Number.prototype.toLong=function(){return Number(this);};
String.prototype.toDecimal=Number.prototype.toDecimal=function(){
 const match=String(this).match(/^([+-]?)(\\d+)(?:\\.(\\d*))?$/); if(!match) throw Error('Invalid decimal');
 const whole=match[2].replace(/^0+(?=\\d)/,''); const fraction=(match[3]||'').replace(/0+$/,'');
 return (match[1]==='-' && (whole!=='0'||fraction)?'-':'')+whole+(fraction?'.'+fraction:'');
};
String.prototype.toTime=function(){const n=Date.parse(String(this));if(!Number.isFinite(n))throw Error('Invalid date');return {toLong:()=>n};};
String.prototype.toDate=function(){const text=String(this);if(!/^\\d{4}-\\d{2}-\\d{2}$/.test(text)||new Date(text).toISOString().slice(0,10)!==text)throw Error('Invalid date');return {toString:()=>text};};
Array.prototype.get=function(i){return this[i]??null;};
Array.prototype.add=function(v){this.push(v);};
Array.prototype.contains=function(v){return this.includes(v);};
Array.prototype.isEmpty=function(){return !this.length;};
Array.prototype.size=function(){return this.length;};
Array.prototype.toString=function(){return JSON.stringify(this);};
const now=2000000;
var events=[], records={}, config={};
function __readRecord(module,id){events.push(['read',module,id]);const row=records[module+':'+id];return __wrap({responseCode:row?200:404,responseText:JSON.stringify({data:row?[row]:[]})});}
function __readBatch(module,ids,fields){events.push(['readBatch',module,[...ids]]);const rows=ids.map(id=>records[module+':'+id]).filter(Boolean);if(config.readMissing)rows.pop();if(config.readDuplicate&&rows.length)rows.push(rows[0]);return __wrap({responseCode:config.readDenied?403:200,responseText:JSON.stringify({data:rows})});}
function __write(module,rows,kind){
 events.push(['write',module,kind,JSON.parse(JSON.stringify(rows))]);
 if(config.throwWrite)throw Error('Response lost after request');
 if(config.badType)return 'malformed';
 return __wrap(rows.map((row,i)=>config.rejectAt===i?{code:'INVALID_DATA',status:'error',message:'Rejected'}:{code:'SUCCESS',status:'success',details:{id:config.wrongId?'999':config.duplicateIds?'701':kind==='create'?String(701+i):row.get('id')}}).slice(0,config.shortReply?0:rows.length));
}
var zoho={currenttime:{toLong:()=>now},crm:{
 getRecordById:(module,id)=>{events.push(['claimRead',String(id)]);return __wrap(records[module+':'+id]||{});},
 bulkCreate:(module,rows)=>__write(module,rows,'create'),
 bulkUpdate:(module,rows)=>__write(module,rows,'update'),
 updateRecord:(module,id,row)=>{const reply=__write(module,[row],'native');return reply.get(0)?.get('status')==='success'?__wrap({id:config.wrongId?'999':id}):reply.get(0);}
}};
var standalone={settlements_deleteservice:id=>{events.push(['delete',id]);if(config.throwDelete)throw Error('Unknown deletion');return __wrap(config.deleteReply||{error:false,service_deleted:true,response:{data:[{code:'SUCCESS',status:'success',details:{id}}]},prepayment_relationship_ids:[],cleaned_prepayment_relationship_ids:[]});}};
`;

function fixture(sources, options = {}) {
  const ctx = vm.createContext({});
  vm.runInContext(runtime, ctx);
  for (const name of names) {
    assert.equal(typeof sources[name], 'string', `Fresh source required: ${name}`);
    assert.doesNotMatch(sources[name], /Activity_Logs|audit_sync|actlog_create|legacy_sync_/i);
    vm.runInContext(translate(sources[name]), ctx, { filename: `${name}.published-memory` });
    vm.runInContext(`standalone.${name}=${name}`, ctx);
  }
  const records = {
    'Widget_Operation_Steps:20': {id:'20',Booking_ID:'10',Kind:'sync_full',Phase:'operation',State:'Pending',Operation_Key:'active_sync_full_10'},
    'Widget_Operation_Steps:21': {id:'21',Booking_ID:'10',Kind:'sync_full',Parent_ID:'20',Phase:'services_b0',State:'Started',Operation_Key:'step_20_services_b0',Checkpoint_JSON:JSON.stringify({guard_id:'22'})},
    'Widget_Operation_Steps:22': {id:'22',Booking_ID:'10',Kind:'sync_full',Phase:'lease',State:'Started',Operation_Key:'busy_20',Checkpoint_JSON:JSON.stringify({phase:'services_b0',reviewing:false,review_after_ms:3000000})},
    'Booking_Services:31': {id:'31',Booking:{id:'10'},Purchase_Price:'10.00',Quantity:1,Name:'Service',Modified_Time:'2026-12-02T10:00:00+01:00'},
    'Booking_Services:32': {id:'32',Booking:{id:'10'},Purchase_Price:'12.00',Quantity:1,Modified_Time:'2026-12-02T10:00:00+01:00'},
    'Booking_Steps:41': {id:'41',Booking:{id:'10'},Name:'Step',Status:'Active',Modified_Time:'2026-12-02T10:00:00+01:00'},
    'Deals:10': {id:'10',Amount:'10.00',Modified_Time:'2026-12-02T10:00:00+01:00'}
  };
  options.changeRecords?.(records);
  ctx.inputRecords = records;
  ctx.inputConfig = options.config || {};
  vm.runInContext('records=inputRecords;config=inputConfig;', ctx);
  return {
    ctx,
    run(name, ...args) {
      ctx.inputArgs = args;
      return JSON.parse(vm.runInContext(`${name}(...__wrap(inputArgs))`, ctx));
    },
    writes() {return JSON.parse(JSON.stringify(ctx.events)).filter(e=>e[0]==='write'||e[0]==='delete');},
    events() {return JSON.parse(JSON.stringify(ctx.events));}
  };
}

function runContract(sources) {
  let count = 0;
  const test = (label, fn) => {try {fn();count++;} catch(error){error.message=`${label}: ${error.message}`;throw error;}};
  const context = {booking_id:'10',operation_id:'20',attempt_id:'21'};
  const updates = [{id:'31',Purchase_Price:11},{id:'32',Purchase_Price:13}];
  const denied = value => assert.equal(value.status,'error');
  const uncertain = value => {denied(value);assert.equal(value.retry_safe,false);assert.equal(value.fallback_allowed,false);};
  test('confirmed bulk results retain input order and make one writer call',()=>{const f=fixture(sources);const r=f.run('sync_checkedbatch','Booking_Services',updates,context,'update');assert.deepEqual(r.map(x=>x.id),['31','32']);assert.equal(f.writes().length,1);assert.equal(f.events().filter(x=>x[0]==='readBatch').length,1);});
  test('numeric no-op preserves exact decimals and omits the writer',()=>{const f=fixture(sources);const r=f.run('sync_checkedwrite','Booking_Services',{id:'31',Purchase_Price:'10.000'},context,'update');assert.equal(r.write_outcome,'no_changes');assert.equal(f.writes().length,0);});
  test('no-op and changed rows retain original result positions',()=>{const f=fixture(sources);const r=f.run('sync_checkedbatch','Booking_Services',[{id:'31',Purchase_Price:10},updates[1]],context,'update');assert.equal(r[0].id,'31');assert.equal(r[0].unchanged,true);assert.equal(r[1].id,'32');assert.equal(f.writes()[0][3].length,1);});
  test('all no-op results retain order',()=>{const f=fixture(sources);const r=f.run('sync_checkedbatch','Booking_Services',[{id:'32',Purchase_Price:12},{id:'31',Purchase_Price:10}],context,'update');assert.deepEqual(r.map(x=>x.id),['32','31']);assert.equal(f.writes().length,0);});
  test('a no-op uses the business snapshot without redundant claim reads',()=>{const f=fixture(sources);const r=f.run('sync_checkedwrite','Booking_Services',{id:'31',Purchase_Price:'10.000'},context,'update');assert.equal(r.unchanged,true);assert.equal(f.events().filter(x=>x[0]==='claimRead').length,0);assert.equal(f.events().filter(x=>x[0]==='readBatch').length,1);assert.equal(f.writes().length,0);});
  for(const [label,change] of [
    ['completed step',r=>r['Widget_Operation_Steps:21'].State='Completed'],
    ['uncertain step',r=>r['Widget_Operation_Steps:21'].State='Uncertain'],
    ['wrong booking',r=>r['Widget_Operation_Steps:21'].Booking_ID='99'],
    ['wrong parent',r=>r['Widget_Operation_Steps:21'].Parent_ID='99'],
    ['wrong step key',r=>r['Widget_Operation_Steps:21'].Operation_Key='step_other'],
    ['closed operation',r=>r['Widget_Operation_Steps:20'].State='Superseded'],
    ['inactive header',r=>r['Widget_Operation_Steps:20'].Operation_Key=null],
    ['wrong guard key',r=>r['Widget_Operation_Steps:22'].Operation_Key='busy_99'],
    ['completed guard',r=>r['Widget_Operation_Steps:22'].State='Completed'],
    ['reviewing guard',r=>r['Widget_Operation_Steps:22'].Checkpoint_JSON=JSON.stringify({phase:'services_b0',reviewing:true,review_after_ms:3000000})],
    ['expired guard',r=>r['Widget_Operation_Steps:22'].Checkpoint_JSON=JSON.stringify({phase:'services_b0',reviewing:false,review_after_ms:1})],
    ['wrong guard phase',r=>r['Widget_Operation_Steps:22'].Checkpoint_JSON=JSON.stringify({phase:'project',reviewing:false,review_after_ms:3000000})],
    ['unreadable checkpoint',r=>r['Widget_Operation_Steps:21'].Checkpoint_JSON='ZCRMTAREA'],
    ['foreign stored record',r=>r['Booking_Services:32'].Booking={id:'99'}]
  ]) test(label+' cannot write',()=>{const f=fixture(sources,{changeRecords:change});const r=f.run('sync_checkedbatch','Booking_Services',updates,context,'update');r.forEach(denied);assert.equal(f.writes().length,0);});
  for(const bad of [{},{...context,attempt_id:'legacy_sync_10_1'},{...context,guard_id:'99'},{...context,phase:'project'},{...context,kind:'project_creation'}]) test('unverified supplied context cannot write '+JSON.stringify(bad),()=>{const f=fixture(sources);f.run('sync_checkedbatch','Booking_Services',updates,bad,'update').forEach(denied);assert.equal(f.writes().length,0);});
  for(const bad of [updates.concat(updates[0]),[{id:'31',Booking:{id:'99'},Purchase_Price:11}],Array.from({length:101},(_,i)=>({id:String(i+100)}))]) test('invalid batch cannot write '+bad.length,()=>{const f=fixture(sources);f.run('sync_checkedbatch','Booking_Services',bad,context,'update').forEach(denied);assert.equal(f.writes().length,0);});
  for(const config of [{throwWrite:true},{shortReply:true},{wrongId:true},{badType:true}]) test('lost or malformed response never becomes retry safe '+JSON.stringify(config),()=>{const f=fixture(sources,{config});const r=f.run('sync_checkedbatch','Booking_Services',updates,context,'update');r.forEach(uncertain);assert.equal(f.writes().length,1);});
  test('mixed results preserve successes and disallow fallback',()=>{const f=fixture(sources,{config:{rejectAt:1}});const r=f.run('sync_checkedbatch','Booking_Services',updates,context,'update');assert.equal(r[0].id,'31');assert.equal(r[0].business_write_confirmed,true);uncertain(r[1]);assert.equal(r[1].write_outcome,'rejected');assert.equal(f.writes().length,1);});
  test('missing read rows cannot become empty existing state',()=>{const f=fixture(sources,{config:{readMissing:true}});f.run('sync_checkedbatch','Booking_Services',updates,context,'update').forEach(denied);assert.equal(f.writes().length,0);});
  test('create accepts current scalar booking payloads',()=>{const f=fixture(sources);const r=f.run('sync_checkedbatch','Booking_Services',[{Booking:'10',Name:'New',Ezus_Item_Reference:'item1'}],context,'create');assert.equal(r[0].id,'701');assert.equal(f.writes().length,1);});
  test('create accepts lookup booking payloads',()=>{const f=fixture(sources);const r=f.run('sync_checkedwrite','Booking_Steps',{Booking:{id:'10'},Name:'New',Step_Reference:'step1'},context,'create');assert.equal(r.id,'701');assert.equal(f.writes().length,1);});
  test('create requires booking membership',()=>{const f=fixture(sources);denied(f.run('sync_checkedwrite','Booking_Services',{Name:'New'},context,'create'));assert.equal(f.writes().length,0);});
  test('duplicate created IDs remain uncertain',()=>{const f=fixture(sources,{config:{duplicateIds:true}});f.run('sync_checkedbatch','Booking_Services',[{Booking:'10',Name:'A'},{Booking:'10',Name:'B'}],context,'create').forEach(uncertain);assert.equal(f.writes().length,1);});
  test('protected delete delegates once and preserves cleanup receipt',()=>{const f=fixture(sources);const r=f.run('sync_checkedwrite','Booking_Services',{id:'31'},context,'delete');assert.equal(r.id,'31');assert.equal(r.business_write_confirmed,true);assert.equal(f.writes().length,1);assert.equal(f.writes()[0][0],'delete');});
  test('partial delete cannot repeat service removal',()=>{const f=fixture(sources,{config:{deleteReply:{error:true,service_deleted:true,partial:true,response:{data:[{code:'SUCCESS',status:'success',details:{id:'31'}}]},prepayment_relationship_ids:['51'],cleaned_prepayment_relationship_ids:[]}}});const r=f.run('sync_checkedwrite','Booking_Services',{id:'31'},context,'delete');uncertain(r);assert.equal(r.write_outcome,'partial');assert.equal(r.business_write_confirmed,true);assert.deepEqual(r.prepayment_relationship_ids,['51']);assert.equal(f.writes().length,1);});
  test('delete timeout cannot be reported not attempted',()=>{const f=fixture(sources,{config:{throwDelete:true}});uncertain(f.run('sync_checkedwrite','Booking_Services',{id:'31'},context,'delete'));assert.equal(f.writes().length,1);});
  test('wrong delete parent cannot invoke business cleanup',()=>{const f=fixture(sources,{changeRecords:r=>r['Booking_Services:31'].Booking={id:'99'}});denied(f.run('sync_checkedwrite','Booking_Services',{id:'31'},context,'delete'));assert.equal(f.writes().length,0);});
  test('single booking writer preserves native update semantics',()=>{const f=fixture(sources,{changeRecords:r=>{r['Widget_Operation_Steps:21'].Phase='project';r['Widget_Operation_Steps:21'].Operation_Key='step_20_project';r['Widget_Operation_Steps:22'].Checkpoint_JSON=JSON.stringify({phase:'project',reviewing:false,review_after_ms:3000000});}});const r=f.run('sync_checkedwrite','Deals',{id:'10',Amount:11},context,'update');assert.equal(r.id,'10');assert.equal(f.writes()[0][2],'native');});
  test('lookups compare string IDs, ignoring display name changes',()=>{const f=fixture(sources);const r=f.run('sync_writeplan','Booking_Services',{Supplier:{id:'9007199254740993',name:'Old'}},{Supplier:{id:'9007199254740993',name:'New'}},{Supplier:{id:'9007199254740993'}});assert.equal(r.changed,0);});
  test('large precise decimal differences are not rounded away',()=>{const f=fixture(sources);const r=f.run('sync_writeplan','Booking_Services',{Purchase_Price:'9007199254740993.001'},{Purchase_Price:'9007199254740993.002'},{Purchase_Price:'9007199254740993.002'});assert.equal(r.changed,1);});
  test('placeholder text never qualifies as a verified no-op',()=>{const f=fixture(sources);const r=f.run('sync_writeplan','Booking_Services',{Service_Notes:'ZCRMTAREA'},{Service_Notes:'Text'},{Service_Notes:'Text'});assert.equal(r.unknown,true);assert.equal(r.changed,1);});
  test('arbitrary modules cannot be read or written',()=>{const f=fixture(sources);assert.equal(f.run('sync_readrecord','Activity_Logs','31').verified,false);f.run('sync_checkedbatch','Vendors',updates,context,'update').forEach(denied);assert.equal(f.events().length,0);});
  test('100 records remain one batch call',()=>{const f=fixture(sources);const r=f.run('sync_checkedbatch','Booking_Services',Array.from({length:100},(_,i)=>({Booking:'10',Name:String(i)})),context,'create');assert.equal(r.length,100);assert.ok(r.every(x=>x.code==='SUCCESS'));assert.equal(f.writes().length,1);});
  test('duplicate read IDs reject the complete batch',()=>{const f=fixture(sources,{config:{readDuplicate:true}});f.run('sync_checkedbatch','Booking_Services',updates,context,'update').forEach(denied);assert.equal(f.writes().length,0);});
  test('denied pre-read cannot invoke the writer',()=>{const f=fixture(sources,{config:{readDenied:true}});f.run('sync_checkedbatch','Booking_Services',updates,context,'update').forEach(denied);assert.equal(f.writes().length,0);});
  test('assignment state alignment requires its own live claim',()=>{const f=fixture(sources,{changeRecords:r=>{for(const id of ['20','21','22'])r['Widget_Operation_Steps:'+id].Kind='booking_won_followup';r['Widget_Operation_Steps:20'].Operation_Key='event_booking_won_followup_10_hash';r['Widget_Operation_Steps:21'].Phase='sync';r['Widget_Operation_Steps:21'].Operation_Key='step_20_sync';r['Widget_Operation_Steps:22'].Checkpoint_JSON=JSON.stringify({phase:'sync',reviewing:false,review_after_ms:3000000});}});const r=f.run('sync_checkedwrite','Booking_Services',{id:'31',Booking_Status:'Booked'},context,'update');assert.equal(r.id,'31');assert.equal(f.writes().length,1);});
  test('assignment cannot create services',()=>{const f=fixture(sources,{changeRecords:r=>{for(const id of ['20','21','22'])r['Widget_Operation_Steps:'+id].Kind='booking_won_followup';}});f.run('sync_checkedbatch','Booking_Services',[{Booking:'10',Name:'New'}],context,'create').forEach(denied);assert.equal(f.writes().length,0);});
  test('deactivation preserves native update semantics',()=>{const f=fixture(sources);const r=f.run('sync_checkedwrite','Booking_Steps',{id:'41',Status:'Inactive'},context,'deactivate');assert.equal(r.id,'41');assert.equal(f.writes()[0][2],'native');});
  test('multiple step deactivations share one V8 writer with independent receipts',()=>{const f=fixture(sources,{changeRecords:r=>{r['Booking_Steps:42']={id:'42',Booking:{id:'10'},Status:'Active'};}});vm.runInContext("zoho.crm.v8={bulkUpdate:(m,rows)=>__write(m,rows,'v8')};",f.ctx);const r=f.run('sync_checkedbatch','Booking_Steps',[{id:'41',Status:'Inactive'},{id:'42',Status:'Inactive'}],context,'deactivate');assert.deepEqual(r.map(x=>x.id),['41','42']);assert.equal(f.writes().length,1);assert.equal(f.writes()[0][2],'v8');});
  test('mixed deactivation outcomes preserve the success and prohibit fallback',()=>{const f=fixture(sources,{config:{rejectAt:0},changeRecords:r=>{r['Booking_Steps:42']={id:'42',Booking:{id:'10'},Status:'Active'};}});vm.runInContext("zoho.crm.v8={bulkUpdate:(m,rows)=>__write(m,rows,'v8')};",f.ctx);const r=f.run('sync_checkedbatch','Booking_Steps',[{id:'41',Status:'Inactive'},{id:'42',Status:'Inactive'}],context,'deactivate');assert.equal(r[0].write_outcome,'rejected');assert.equal(r[0].fallback_allowed,false);assert.equal(r[1].id,'42');assert.equal(f.writes().length,1);});
  test('lost V8 deactivation response marks all attempted rows uncertain',()=>{const f=fixture(sources,{changeRecords:r=>{r['Booking_Steps:42']={id:'42',Booking:{id:'10'},Status:'Active'};}});vm.runInContext("zoho.crm.v8={bulkUpdate:()=>{events.push(['write','Booking_Steps','v8']);throw Error('lost');}};",f.ctx);f.run('sync_checkedbatch','Booking_Steps',[{id:'41',Status:'Inactive'},{id:'42',Status:'Inactive'}],context,'deactivate').forEach(uncertain);assert.equal(f.writes().length,1);});
  test('protected delete rejects a mismatched CRM deletion receipt',()=>{const f=fixture(sources,{config:{deleteReply:{error:false,service_deleted:true,response:{data:[{code:'SUCCESS',status:'success',details:{id:'999'}}]}}}});uncertain(f.run('sync_checkedwrite','Booking_Services',{id:'31'},context,'delete'));assert.equal(f.writes().length,1);});
  test('a second request cannot use an uncertain phase',()=>{const f=fixture(sources,{changeRecords:r=>r['Widget_Operation_Steps:21'].State='Uncertain'});const r=f.run('sync_checkedwrite','Booking_Services',updates[0],context,'update');uncertain(r);assert.equal(f.writes().length,0);});
  return {passed:count,scope:'In-memory simulation of supplied Deluge sources; no CRM business function executed'};
}

module.exports = {runContract, translate, fixture, runtime};
