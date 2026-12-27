'use strict';

// The live database always commits before any removable or user-visible storage
// is touched. Reconcile on startup too, in case Android stopped the previous run.
const Backup = (() => {
  const fileName = 'inventory.json';
  const options = {mode:'readwrite'};
  const fail = reason => { throw new Error(reason); };
  const integer = n => Number.isSafeInteger(n) && n>=0;
  const amount = n => Number.isFinite(n) && n>=0 && n<=999999999.999 && Math.round(n*1000)/1000===n;
  const price = n => n===null || (integer(n) && n<=99999999999);
  const date = s => typeof s==='string' && Number.isFinite(Date.parse(s)) && new Date(s).toISOString()===s;
  const fields=['id','name','barcode','generated','quantity','minimum','buying','mrp','selling','createdAt','updatedAt','revision'];
  function canonical(rows) {
    if(!Array.isArray(rows)) fail('invalid');
    const ids=new Set(), codes=new Set();
    const clean=rows.map(p=>{
      if(!p || !integer(p.id) || !p.id || p.id>=Number.MAX_SAFE_INTEGER || ids.has(p.id) ||
         !integer(p.revision) || !p.revision || typeof p.generated!=='boolean' ||
         typeof p.name!=='string' || !p.name.trim() || p.name.length>120 ||
         typeof p.barcode!=='string' || !p.barcode.trim() || p.barcode.length>128 ||
         /[\x00-\x1F]/.test(p.barcode) || codes.has(p.barcode) ||
         (p.generated && !/^SHOP\d+$/.test(p.barcode)) ||
         !amount(p.quantity) || !(p.minimum===null || amount(p.minimum)) ||
         ![p.buying,p.mrp,p.selling].every(price) || !date(p.createdAt) || !date(p.updatedAt)) fail('invalid');
      ids.add(p.id); codes.add(p.barcode);
      return Object.fromEntries(fields.map(key=>[key,p[key]]));
    });
    return clean.sort((a,b)=>a.id-b.id);
  }
  function encode(rows) {
    return JSON.stringify({app:'PokoBeep',version:1,savedAt:new Date().toISOString(),currency:'NPR',
      priceUnit:'paisa',products:canonical(rows)},null,2);
  }
  function parse(text) {
    let data;
    try { data=JSON.parse(text); } catch { fail('invalid'); }
    if(data?.app!=='PokoBeep' || data.version!==1 || data.currency!=='NPR' || data.priceUnit!=='paisa' ||
       !date(data.savedAt)) fail('invalid');
    return {savedAt:data.savedAt, products:canonical(data.products)};
  }
  async function digest(text) {
    const buffer=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
    return Array.from(new Uint8Array(buffer),n=>n.toString(16).padStart(2,'0')).join('');
  }
  async function read(dir,name=fileName) {
    let handle;
    try { handle=await dir.getFileHandle(name); }
    catch(e) { if(e.name==='NotFoundError') return null; throw e; }
    return (await handle.getFile()).text();
  }
  async function verifiedWrite(dir,name,text,expected) {
    if(await read(dir,name)!==expected) fail('changed-copy');
    const file=await dir.getFileHandle(name,{create:expected===null});
    const stream=await file.createWritable();
    try {
      await stream.write(text);
      await stream.close();
    } catch(error) {
      try { await stream.abort(); } catch {}
      throw error;
    }
    if(await read(dir,name)!==text) fail('verify');
  }
  function localDay(iso) {
    const date=new Date(iso);
    return [date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');
  }
  async function archive(dir,previous) {
    const data=parse(previous);
    if(!data.products.length) return;
    const folder=await dir.getDirectoryHandle('backups',{create:true});
    const name=localDay(data.savedAt)+'.json';
    const found=await read(folder,name);
    if(found===null) await verifiedWrite(folder,name,previous,null);
    else parse(found); // Do not replace an existing daily snapshot.
  }
  let queue=Promise.resolve();
  function exclusive(task) {
    const job=()=>navigator.locks ? navigator.locks.request('pokobeep-folder-v1',task) : task();
    const pending=queue.then(job,job);
    queue=pending.catch(()=>{});
    return pending;
  }
  async function remember(dir,text) {
    const settings={dir,hash:await digest(text),savedAt:parse(text).savedAt};
    await Products.folder(settings);
    return settings;
  }
  async function update(dir,previous,rows) {
    if(previous!==null) {
      if(!rows.length && parse(previous).products.length) fail('empty');
      await archive(dir,previous);
    }
    const next=encode(rows);
    await verifiedWrite(dir,fileName,next,previous);
    return remember(dir,next);
  }
  // During setup, an existing nonmatching file is never a write target.
  function connect(dir) {
    return exclusive(async()=>{
      const text=await read(dir);
      const rows=canonical(await Products.all());
      if(text===null) return {settings:await update(dir,null,rows)};
      const saved=parse(text);
      if(JSON.stringify(saved.products)===JSON.stringify(rows)) return {settings:await remember(dir,text)};
      if(rows.length) {
        // Allow an explicit re-selection of our last confirmed copy after
        // Android revoked permission while the shop continued counting.
        const prefs=await Products.folder();
        if(prefs?.hash===await digest(text)) return {settings:await update(dir,text,rows)};
        fail('conflict');
      }
      return {candidate:{...saved,dir,text}};
    });
  }
  function sync() {
    return exclusive(async()=>{
      const prefs=await Products.folder();
      if(!prefs?.dir) return prefs;
      const dir=prefs.dir;
      if(await dir.queryPermission(options)!=='granted') fail('permission');
      const text=await read(dir);
      if(text===null) fail('missing');
      const disk=parse(text);
      const rows=canonical(await Products.all());
      if(JSON.stringify(disk.products)===JSON.stringify(rows)) {
        return await digest(text)===prefs.hash ? prefs : remember(dir,text);
      }
      if(await digest(text)!==prefs.hash) fail('changed-copy');
      return update(dir,text,rows);
    });
  }
  function restore(candidate) {
    return exclusive(async()=>{
      const {dir,text}=candidate;
      if(dir && await read(dir)!==text) fail('changed-copy');
      const rows=parse(text).products;
      if(!rows.length) fail('no-products');
      await Products.restore(rows);
      if(dir) return remember(dir,text);
      return Products.folder({manual:true});
    });
  }
  return {sync,connect,restore,encode,parse,localDay};
})();
