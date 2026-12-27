'use strict';

const inventory = (() => {
  const book = $('#book'), view = $('#view'), discard = $('#discard');
  const moneyFields = [['buying','Buying price'],['mrp','Printed price (MRP)'],['selling','Selling price']];
  const fmt = new Intl.NumberFormat('en-IN', {maximumFractionDigits:3});
  const qty = n => fmt.format(n);
  const low = StockAlerts.isLow;
  const stamp = iso => new Date(iso).toLocaleString('en-GB',{dateStyle:'medium',timeStyle:'short'});
  const digits = s => s.trim().replace(/[०-९]/g, d => String(d.charCodeAt(0)-0x966)).replace('٫','.');
  let generation = 0, dirty = false, busy = false, labelURL, returnTo;
  function cleanup() {
    generation++;
    if (labelURL) URL.revokeObjectURL(labelURL);
    labelURL = null;
    returnTo = null;
    dirty = false;
  }
  function finish() {
    cleanup();
    book.close();
    view.replaceChildren();
  }
  function leave() {
    if (busy) return;
    if (dirty) { discard.showModal(); return; }
    if (returnTo) returnTo();
    else finish();
  }
  $('#dismiss').onclick = leave;
  book.oncancel = e => { e.preventDefault(); leave(); };
  $('#keep').onclick = () => discard.close();
  $('#leave').onclick = () => { discard.close(); dirty = false; leave(); };
  function page(title, html, back) {
    cleanup();
    returnTo = back;
    $('#page-title').textContent = title;
    $('#dismiss').setAttribute('aria-label', back ? 'Go back' : 'Close');
    $('#dismiss path').setAttribute('d', back ? 'M20 12H4M12 4l-8 8 8 8' : 'M5 5l14 14M19 5 5 19');
    // Only application-owned templates are inserted. All shop data uses textContent or value.
    view.innerHTML = html;
    if (!book.open) book.showModal();
    book.scrollTop = 0;
    $('#page-title').focus({preventScroll:true});
    return generation;
  }
  function scan() { finish(); startCamera(); }
  async function refreshCount() {
    try {
      const n = await Products.count();
      $('#total').textContent = String(n);
      $('#total').hidden = !n;
    } catch { $('#total').hidden = true; }
  }
  function errorPage(text, retry) {
    page('Check product','<p class="callout" role="alert"></p><button class="action primary" id="recover">Try again</button>');
    $('.callout').textContent = text;
    $('#recover').onclick = retry;
  }
  function loadError(retry) {
    errorPage('Can’t open your products. Use a regular browser window and allow storage on this device.',retry);
  }
  async function lookup(code) {
    if (!code || code.length > 128 || /[\x00-\x1F]/.test(code)) {
      errorPage('Please scan the product barcode or type the number below it.',scan);
      return;
    }
    const token = page('Finding product','<p role="status">Looking up the barcode…</p>');
    let product;
    try { product = await Products.find(code); }
    catch { if (generation === token) loadError(() => lookup(code)); return; }
    if (token !== generation) return;
    if (product) details(product);
    else edit(null,code);
  }
  async function list(query='') {
    const token = page('My products',`
      <div class="find"><input type="search" id="find" autocomplete="off" placeholder="Search by name or barcode" aria-label="Search by name or barcode"></div>
      <div class="list-head"><span id="found" role="status">Loading…</span><button id="add">+ Add product</button></div>
      <div id="phone-settings"></div>
      <div id="items"></div>`);
    $('#add').onclick = scan;
    StockAlerts.settings($('#phone-settings'));
    let records;
    try { records = await Products.all(); }
    catch { if (token === generation) loadError(() => list(query)); return; }
    if (token !== generation) return;
    records.sort((a,b) => a.name.localeCompare(b.name,undefined,{numeric:true}));
    const input = $('#find');
    input.value = query;
    function render() {
      const search = input.value.trim().toLowerCase();
      const matches = records.filter(p => !search || p.name.toLowerCase().includes(search) || p.barcode.toLowerCase().includes(search));
      const container = $('#items');
      const count = matches.length;
      $('#found').textContent = count + (count === 1 ? ' product' : ' products');
      container.replaceChildren();
      if (!count) {
        const p = document.createElement('p');
        p.className = 'empty';
        p.textContent = search ? 'No match. Check the name or barcode.' : 'Tap “Add product” to count your first item.';
        container.append(p);
        return;
      }
      const fragment = document.createDocumentFragment();
      for (const item of matches) {
        const row = document.createElement('button');
        row.className = 'item';
        row.innerHTML = '<span><b></b><small></small></span><span class="amount"></span>';
        row.querySelector('b').textContent = item.name;
        row.querySelector('small').textContent = item.barcode;
        row.lastChild.textContent = qty(item.quantity) + ' left';
        if (low(item)) {
          row.lastChild.classList.add('low');
          row.lastChild.append(document.createElement('br'), item.quantity===0?'Out of stock':'Low stock');
        }
        row.onclick = () => details(item,'',() => list(input.value));
        fragment.append(row);
      }
      container.append(fragment);
    }
    input.oninput = render;
    render();
  }
  function details(p, saved='', back=null) {
    const token = page('Product details',`
      <div class="success" id="saved" role="status" hidden></div>
      <button id="copy-state" hidden></button>
      <article>
        <h3 id="product-title"></h3><p class="serial" id="number"></p>
        <div class="stock"><span>In stock</span><strong id="balance"></strong></div>
        <p class="low warning" hidden>Low stock</p>
        <dl id="prices"></dl>
      </article>
      <div class="actions">
        <button class="action primary" id="restock">Add stock</button>
        <button class="action outline" id="edit">Edit product</button>
        <button class="action next" id="next">Scan next product</button>
      </div>
      <div id="label" hidden>
        <img alt="Shop barcode"><a download>Save barcode image</a>
      </div>
      <details><summary>Product information</summary><dl id="info"></dl></details>
      <button class="secondary" id="done">Done</button>`,back);
    if (saved) { $('#saved').hidden=false; $('#saved').textContent='✓ '+saved; }
    $('#product-title').textContent = p.name;
    $('#restock').dataset.productId=String(p.id);
    $('#number').textContent = p.barcode;
    $('#balance').textContent = qty(p.quantity);
    $('.warning').hidden = !low(p);
    $('.warning').textContent=p.quantity===0?'Out of stock':'Low stock';
    function row(parent, name, content) {
      const term=document.createElement('dt'), value=document.createElement('dd');
      term.textContent=name; value.textContent=content; $(parent).append(term,value);
    }
    for (const [key,title] of moneyFields) {
      if (p[key] != null) row('#prices', title, 'Rs. '+qty(p[key]/100));
    }
    if (p.minimum !== null) row('#prices','Low stock at', qty(p.minimum));
    row('#info','Product ID','P'+Products.serial(p.id));
    row('#info','Added',stamp(p.createdAt));
    row('#info','Last updated',stamp(p.updatedAt));
    $('#next').onclick=scan;
    $('#done').onclick=finish;
    $('#restock').onclick=()=>restock(p,back);
    $('#edit').onclick=()=>edit(p,p.barcode,back);
    if (p.generated) {
      shopLabel(p.barcode).then(file=>{
        if (token!==generation) return;
        labelURL=URL.createObjectURL(file);
        $('#label img').src=labelURL;
        $('#label a').href=labelURL;
        $('#label a').download=p.barcode+'.png';
        $('#label').hidden=false;
      }).catch(()=>{
        if (token===generation) {
          $('#label').textContent='Label unavailable. You can still type the code shown above.';
          $('#label').hidden=false;
        }
      });
    }
  }

  const max = 999999999.999;
  function number(input,price=false) {
    const raw = digits(input.value);
    if (raw==='') return null;
    const allowed = price ? /^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/ : /^(?:\d+(?:\.\d{0,3})?|\.\d{1,3})$/;
    if (!allowed.test(raw) || Number(raw)>max) return NaN;
    return price ? Math.round(Number(raw)*100) : Number(raw);
  }
  function warn(text, input) {
    const message = $('#message');
    message.hidden=false;
    message.textContent=text;
    if (input) {
      const group=input.closest('details');
      if (group) group.open=true;
      input.setAttribute('aria-invalid','true');
      input.setAttribute('aria-describedby','message');
      input.focus();
      (input.closest('.money') || input).insertAdjacentElement('afterend',message);
      if (input.id==='quantity') $('.stepper').insertAdjacentElement('afterend',message);
      input.scrollIntoView({block:'center'});
    } else message.scrollIntoView({block:'center'});
  }
  const controls = `<div class="stepper">
    <button type="button" aria-label="Subtract one" id="minus">−</button>
    <input id="quantity" placeholder="0" inputmode="decimal" maxlength="16" autocomplete="off" required>
    <button type="button" aria-label="Add one" id="plus">+</button>
  </div>`;
  const message='<p role="alert" class="problem" id="message" hidden></p>';
  function setupForm(product, barcode, back, collect, refresh=()=>{}) {
    const form = $('#product-form');
    const input = $('#quantity');
    function update(){
      dirty=true;
      $('#message').hidden=true;
      form.querySelectorAll('[aria-invalid]').forEach(el=>el.removeAttribute('aria-invalid'));
      refresh();
    }
    form.oninput=update;
    for (const [id,step] of [['#plus',1],['#minus',-1]]) {
      $(id).onclick=()=>{
        const q=number(input);
        if (Number.isNaN(q)) return warn('Enter a number like 10 or 1.5.',input);
        input.value=String(Math.max(0,Math.round(((q||0)+step)*1000)/1000));
        update();
      };
    }
    form.onsubmit=async e=>{
      e.preventDefault();
      if(busy) return;
      const values=collect();
      if(!values) return;
      const current=generation;
      busy=true;
      const submit=$('#save');
      submit.disabled=true;
      try {
        const record=await Products.save(product,barcode,values);
        backupUI.changed();
        if(current===generation) {
          details(record,!product?'Product saved':values.name?'Changes saved':'Stock added',back);
          backupUI.paint();
          StockAlerts.saved(product,record);
          refreshCount();
        }
      } catch(error) {
        if(current!==generation) return;
        if(['duplicate','changed'].includes(error.message)) {
          warn('This product was saved elsewhere. Reopen it to see the latest count.');
          submit.textContent='Open saved product';
          submit.type='button';
          submit.onclick=()=>lookup(barcode);
        } else {
          warn('Couldn’t save. Check storage on this device and try again.');
        }
      } finally { busy=false; submit.disabled=false; }
    };
    refresh();
  }
  function edit(p,barcode,back=null) {
    page(p?'Edit product':'New product',`
      <form id="product-form" novalidate autocomplete="off">
        <div class="tag"><svg viewBox="0 0 26 20" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M2 2v16M6 2v16m4-16v16m7-16v16m7-16v16"/><path stroke-width="3" d="M13 2v16m7-16v16"/></svg><span id="name-code"></span></div>
        <label for="product-name">Product name</label>
        <input id="product-name" required maxlength="120" placeholder="e.g. Wai Wai Chicken 75g">
        <label for="quantity">How many do you have?</label>
        ${controls}
        <p class="helper" id="explain"></p>
        <details id="more">
          <summary>More details <span>Optional</span></summary>
          <label for="minimum">Alert me when stock reaches</label>
          <input id="minimum" inputmode="decimal" maxlength="16" placeholder="e.g. 10">
          ${moneyFields.map(([id,label])=>`<label for="${id}">${label}</label><div class="money"><span>Rs.</span><input id="${id}" inputmode="decimal" maxlength="16" placeholder="0.00"></div>`).join('')}
        </details>
        ${message}
        <button class="action primary" id="save">${p?'Save changes':'Save product'}</button>
      </form>`,p?()=>details(p,'',back):null);
    $('#name-code').textContent=barcode || 'We’ll make a barcode for you';
    $('#explain').textContent=p?'Enter the total count to replace the old one.':'You can enter 0 if you’re out of stock.';
    if(p) {
      $('#product-name').value=p.name;
      $('#quantity').value=p.quantity;
      $('#minimum').value=p.minimum??'';
      for(const [key] of moneyFields) if (p[key]!==null) $('#'+key).value=p[key]/100;
    }
    setupForm(p,barcode,back,()=>{
      const name=$('#product-name').value.trim();
      if(!name) return warn('Enter the product name.',$('#product-name'));
      const quantity=number($('#quantity'));
      if(!Number.isFinite(quantity)) return warn('Enter your count, such as 0, 10 or 1.5.',$('#quantity'));
      const minimum=number($('#minimum'));
      if(Number.isNaN(minimum)) return warn('Enter a count such as 5, or leave this empty.',$('#minimum'));
      const values={name,quantity,minimum};
      for(const [key] of moneyFields) {
        const input=$('#'+key);
        values[key]=number(input,true);
        if(Number.isNaN(values[key])) return warn('Enter a price like 25 or 25.50, or leave this empty.',input);
      }
      return values;
    });
  }
  function restock(p,back) {
    page('Add stock',`
      <form id="product-form" novalidate>
        <h3 id="product-title"></h3>
        <p class="current"></p>
        <label for="quantity">How many arrived?</label>
        ${controls}
        <p id="new-total" aria-live="polite"></p>
        ${message}
        <button id="save" class="action primary">Save new total</button>
      </form>`,()=>details(p,'',back));
    $('#product-title').textContent=p.name;
    $('.current').textContent='In stock now: '+qty(p.quantity);
    const total=added=>Math.round((p.quantity+added)*1000)/1000;
    setupForm(p,p.barcode,back,()=>{
      const added=number($('#quantity'));
      if(!(added>0) || total(added)>max) return warn('Enter the amount received, such as 5.',$('#quantity'));
      return {quantity:total(added)};
    },()=>{
      const added=number($('#quantity'));
      $('#new-total').textContent=added>0?'New total: '+qty(total(added)):'';
    });
  }
  $('#products').onclick=()=>list();
  $('#loose').onclick=()=>{closeScanner();edit(null,null);};
  refreshCount();
  window.addEventListener('pageshow', refreshCount);
  async function openProduct(id,add=false) {
    const p=await Products.byId(id);
    if(!p || $('#product-form') || $('#scanner').open || $('#folders').open || discard.open) return false;
    if(add) restock(p,null);
    else details(p);
    return true;
  }
  return {lookup, refreshCount, openProduct};
})();
