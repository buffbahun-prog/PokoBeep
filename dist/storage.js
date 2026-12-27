'use strict';

// IndexedDB is the source of truth. Each write rechecks the latest version
// and the unique barcode before committing. Prices are integer paisa.
const Products = (() => {
  let opening;
  function database() {
    if (!opening) {
      opening = new Promise((resolve,reject) => {
        const request = indexedDB.open('pokobeep-products', 2);
        request.onupgradeneeded = () => {
          request.result.createObjectStore('preferences');
          if (request.result.objectStoreNames.contains('products')) return;
          const items = request.result.createObjectStore('products', {keyPath:'id', autoIncrement:true});
          items.createIndex('barcode', 'barcode', {unique:true});
        };
        request.onsuccess = () => {
          const db = request.result;
          db.onversionchange = () => { db.close(); opening = null; };
          resolve(db);
        };
        request.onerror = () => reject(request.error);
        request.onblocked = () => reject(new Error('blocked'));
      }).catch(error => { opening = null; throw error; });
    }
    return opening;
  }
  async function run(mode, start) {
    const db = await database();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('products', mode);
      let result, failure;
      const finish = value => { result = value; };
      const cancel = reason => { failure = new Error(reason); tx.abort(); };
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(failure || tx.error || new Error('aborted'));
      start(tx.objectStore('products'), finish, cancel);
    });
  }
  function read(query) {
    return run('readonly', (items, done) => {
      const request = query(items);
      request.onsuccess = () => done(request.result);
    });
  }
  // Long product QR links are identifiers. Keep the same limit for scans and backups.
  const validCode = code => typeof code === 'string' && !!code.trim() &&
    code.length <= 2048 && !/[\x00-\x1F]/.test(code);
  const byId = id => read(items=>items.get(id));
  const find = code => read(items => items.index('barcode').get(code));
  const count = () => read(items => items.count());
  const all = () => read(items => items.getAll());
  const serial = id => String(id).padStart(4, '0');
  function save(previous, barcode, values) {
    return run('readwrite', (items, done, cancel) => {
      const index = items.index('barcode');
      const now = new Date().toISOString();
      function write(record) {
        const request = items.put(record);
        request.onsuccess = () => done(record);
      }
      if (previous) {
        const read = items.get(previous.id);
        read.onsuccess = () => {
          const latest = read.result;
          if (!latest || latest.revision !== previous.revision) return cancel('changed');
          write({...latest, ...values, updatedAt:now, revision:latest.revision+1});
        };
        return;
      }
      // Reserve an auto-incremented key in this same transaction. The
      // placeholder has no barcode so it creates no entry in the index.
      const create = items.add({});
      create.onsuccess = () => {
        const id = create.result;
        function assign(n) {
          const code = barcode || 'SHOP' + serial(n);
          const check = index.getKey(code);
          check.onsuccess = () => {
            if (check.result !== undefined) {
              if (barcode) return cancel('duplicate');
              return assign(n+1);
            }
            write({...values, id, barcode:code, generated:!barcode, createdAt:now, updatedAt:now, revision:1});
          };
        }
        assign(id);
      };
    });
  }
  // Only restore into an empty shop. The count and inserts share one write transaction.
  function restore(records) {
    return run('readwrite',(items,done,cancel)=>{
      const count=items.count();
      count.onsuccess=()=>{
        if(count.result) return cancel('not-empty');
        for(const record of records) items.add(record);
        done(records.length);
      };
    });
  }
  async function folder(value) {
    const db = await database();
    return new Promise((resolve,reject)=>{
      const tx=db.transaction('preferences',value ? 'readwrite' : 'readonly');
      const store=tx.objectStore('preferences');
      const req=value ? store.put(value,'backup') : store.get('backup');
      tx.oncomplete=()=>resolve(value || req.result);
      tx.onabort=()=>reject(tx.error || new Error('Settings unavailable'));
    });
  }
  return {validCode, find, byId, all, count, save, serial, restore, folder};
})();

// Shop label files can be regenerated from the record if OPFS is unavailable.
async function shopLabel(code) {
  if (!/^SHOP[0-9]+$/.test(code)) throw new Error('Invalid shop label');
  let file;
  try {
    const root = await navigator.storage.getDirectory();
    const labels = await root.getDirectoryHandle('pokobeep-labels', {create:true});
    file = await labels.getFileHandle(code+'.png', {create:true});
    const cached = await file.getFile();
    if (cached.size) return cached;
  } catch { /* Private file storage is optional. */ }
  const canvas = document.createElement('canvas');
  JsBarcode(canvas, code, {format:'CODE128', width:5, height:176, margin:60, marginTop:25, marginBottom:25, fontSize:40, textMargin:14});
  const png = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  if (!png) throw new Error('Cannot draw label');
  if (file) {
    try {
      const writer = await file.createWritable();
      await writer.write(png);
      await writer.close();
    } catch { /* The in-memory label is still usable. */ }
  }
  return png;
}
