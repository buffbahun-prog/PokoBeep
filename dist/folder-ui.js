'use strict';

const backupUI = (() => {
  const dialog=$('#folders'), main=$('#backup-status'), info=$('#folder-note');
  const choices=$('#folder-buttons'), fileInput=$('#choose-json');
  const picker=window.isSecureContext && typeof window.showDirectoryPicker==='function';
  const errors={
    'permission':'Android needs your OK to use the saved folder again.',
    'missing':'The backup file is missing. Choose the folder again to check its location.',
    'changed-copy':'The folder copy has changed. It was left alone. Choose another folder to save this phone’s records.',
    'invalid':'This file is damaged or has an unfamiliar format. Try another PokoBeep backup.',
    'conflict':'This folder has a different inventory. Both copies are unchanged. Choose an empty folder.',
    'not-empty':'This phone already has products. Nothing was replaced.',
    'empty':'Your folder contains products. Choose it again to review and restore them.',
    'no-products':'This backup has no products. Choose a different file.',
    'linked':'This app already uses a folder. Use a separate, empty installation to open this backup.',
    'verify':'The file could not be verified. Check the folder and free space, then retry.',
    'AbortError':'No folder selected. You can try again or do this later.',
    'QuotaExceededError':'The device is low on space. Free up space and try again.',
    'NotAllowedError':'Folder access is off. Allow access or choose the folder again.',
    'NotFoundError':'The folder may have moved. Choose it again.',
    'SecurityError':'Open PokoBeep directly in Chrome and choose a folder in Documents.',
    'DataCloneError':'This browser cannot remember the folder. Use a downloaded backup instead.'
  };
  let settings, problem='', working=false, syncing=false, round=0;
  // One reminder per continuous access problem in this app session.
  let needsAccess=false, reminded=false, quickPrompt=false;
  function recovered() {
    problem='';
    needsAccess=false;
    reminded=false;
  }
  function paused(error) {
    problem=reason(error);
    needsAccess=!!settings?.dir && (error.message==='permission' || error.name==='NotAllowedError');
  }
  function maybeRemind(){
    if(!needsAccess || reminded || syncing || working || document.hidden || dialog.open || $('#stock-alert').open) return;
    // Wait for a natural pause. A product detail screen is safe after a save.
    if($('#scanner').open || $('#discard').open || $('#product-form') || $('#find')===document.activeElement) return;
    reminded=true;
    quickPrompt=true;
    $('#folder-title').textContent='Backup paused';
    $('#folder-text').textContent='Your products are saved in the app. Allow access to update the copy in your backup folder.';
    choices.replaceChildren();
    note('');
    button('Allow access',grant,'action primary');
    button('Later',close);
    dialog.setAttribute('aria-describedby','folder-text');
    dialog.classList.add('permission-prompt');
    dialog.showModal();
    choices.querySelector('button').focus({preventScroll:true});
  }
  const statusText = () => problem ? 'Backup paused' : !settings?.dir ? 'Backup folder' :
    syncing ? 'Updating backup…' : 'Backed up';
  const stamp=iso=>new Date(iso).toLocaleString('en-GB',{dateStyle:'medium',timeStyle:'short'});
  const reason=e=>errors[e.message] || errors[e.name] || 'Couldn’t save the folder copy. Check free space and folder access.';
  function paint() {
    main.querySelector('span').textContent=statusText();
    main.classList.toggle('attention',Boolean(problem));
    const notice=$('#copy-state');
    if(notice) {
      notice.hidden=!problem;
      notice.textContent='Saved in the app. Fix backup';
      notice.onclick=open;
    }
  }
  function note(text,warn=false) {
    info.hidden=!text;
    info.classList.toggle('attention',warn);
    info.textContent=text;
  }
  function button(title,fn,style='secondary') {
    const el=document.createElement('button');
    el.className=style;
    el.textContent=title;
    el.onclick=fn;
    choices.append(el);
  }
  function activate() {
    navigator.storage?.persist?.().catch(()=>{});
  }
  function setup(message='',warn=false) {
    quickPrompt=false;
    dialog.classList.remove('permission-prompt');
    dialog.removeAttribute('aria-describedby');
    const linked=settings?.dir;
    $('#folder-title').textContent=linked ? (problem?'Backup paused':'Backup folder') : 'Keep a safe copy';
    $('#folder-text').textContent=linked ?
      'Folder: '+linked.name+'\nLast saved: '+stamp(settings.savedAt) :
      picker ? 'Choose Documents on your phone. We’ll create a PokoBeep folder and save your inventory there automatically.' :
      'This browser can’t link a folder. Open the app in Android Chrome, or download a copy of your products here.';
    choices.replaceChildren();
    note(message || problem || (!linked && picker ? 'Already have a PokoBeep folder? Choose it to check your backup.' : ''),warn || (!message && !!problem));
    if(linked && needsAccess) button('Allow access',grant,'action primary');
    if(linked && problem && !needsAccess) button('Try again',()=>doWork(()=>Backup.sync(),true),'action primary');
    if(picker) button(linked?'Change folder':'Choose folder',choose,linked && problem?'action outline':'action primary');
    if(linked && !problem) button('Back up now',()=>doWork(()=>Backup.sync(),true),'action outline');
    if(linked) button('Done',close,'secondary');
    else button(settings?'Done':'Set up later',close,'secondary');
    const tools=document.createElement('details');
    const summary=document.createElement('summary');
    summary.textContent='Backup files';
    tools.append(summary);
    const exportButton=document.createElement('button');
    exportButton.className='action outline';
    exportButton.textContent='Download a copy';
    exportButton.onclick=download;
    tools.append(exportButton);
    const restoreButton=document.createElement('button');
    restoreButton.className='secondary';
    restoreButton.textContent='Restore from file';
    restoreButton.onclick=()=>fileInput.click();
    tools.append(restoreButton);
    if(!picker) tools.open=true;
    choices.append(tools);
    dialog.scrollTop=0;
  }
  function open(){
    setup();
    if(!dialog.open) dialog.showModal();
  }
  async function close(){
    if(working) return;
    quickPrompt=false;
    dialog.close();
    if(!settings) {
      try { settings=await Products.folder() || await Products.folder({manual:true}); }
      catch { /* Warn through the inventory screen if local saves also fail. */ }
    }
    paint();
  }
  function busy(value) {
    working=value;
    dialog.setAttribute('aria-busy',String(value));
    for(const el of dialog.querySelectorAll('button')) el.disabled=value;
  }
  async function doWork(job,checkingSavedFolder=false) {
    if(working) return;
    busy(true);
    ++round;
    syncing=false;
    try {
      const result=await job();
      if(result?.candidate) { review(result.candidate); return; }
      settings=result?.settings || result;
      recovered();
      activate();
      if(quickPrompt) {
        quickPrompt=false;
        dialog.close();
        return;
      }
      setup(settings?.dir?'✓ Inventory saved to inventory.json.':'✓ Your products are back.');
    } catch(e) {
      settings=await Products.folder().catch(()=>settings);
      if(checkingSavedFolder) {
        paused(e);
        if(needsAccess) reminded=true;
      }
      setup(reason(e),true);
      inventory.refreshCount();
    } finally { busy(false); paint(); }
  }
  function choose() {
    if(working) return;
    // The picker must open directly from the button tap, before awaiting any I/O.
    doWork(async()=>{
      const selected=await window.showDirectoryPicker({mode:'readwrite',id:'pokobeep-inventory',startIn:'documents'});
      const dir=selected.name.toLowerCase()==='pokobeep' ? selected :
        await selected.getDirectoryHandle('PokoBeep',{create:true});
      return Backup.connect(dir);
    });
  }
  function grant(){
    if(!settings?.dir) return;
    doWork(async()=>{
      if(await settings.dir.requestPermission({mode:'readwrite'})!=='granted') throw new Error('permission');
      return Backup.sync();
    },true);
  }
  function review(candidate) {
    const count=candidate.products.length;
    $('#folder-title').textContent='Restore products?';
    $('#folder-text').textContent=count+' product'+(count===1?'':'s')+' saved on '+stamp(candidate.savedAt)+'.';
    note('This will put the saved products back into your empty inventory.');
    choices.replaceChildren();
    button('Restore products',()=>doWork(async()=>{
      const preferences=await Backup.restore(candidate);
      await inventory.refreshCount();
      return preferences;
    }),'action primary');
    button('Cancel',()=>setup());
    dialog.scrollTop=0;
  }
  async function download(){
    try {
      const rows=await Products.all();
      if(!rows.length) return setup(errors['no-products'],true);
      const a=document.createElement('a');
      const url=URL.createObjectURL(new Blob([Backup.encode(rows)],{type:'application/json'}));
      a.href=url;
      a.download='PokoBeep-'+Backup.localDay(new Date())+'.json';
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(()=>URL.revokeObjectURL(url),60000);
      setup('Check Downloads for your copy.');
    } catch(e) { setup(reason(e),true); }
  }
  fileInput.onchange=async()=>{
    const file=fileInput.files[0];
    if(!file) return;
    fileInput.value='';
    try {
      if(await Products.count()) throw new Error('not-empty');
      const text=await file.text(), data=Backup.parse(text);
      if(!data.products.length) throw new Error('no-products');
      review({...data,text});
    } catch(e) { setup(reason(e),true); }
  };
  async function changed() {
    const token=++round;
    syncing=true;
    paint();
    try {
      const result=await Backup.sync();
      if(token!==round) return;
      settings=result;
      recovered();
    } catch(e) {
      if(token===round) paused(e);
    } finally {
      if(token===round) { syncing=false; paint(); maybeRemind(); }
    }
  }
  // Recheck on return from Android. Never request permission without a tap.
  document.addEventListener('visibilitychange',async()=>{
    if(document.hidden || working || syncing || dialog.open || !settings?.dir) return;
    const token=round;
    try {
      const permission=await settings.dir.queryPermission({mode:'readwrite'});
      if(token!==round || working || dialog.open) return;
      if(permission!=='granted' || needsAccess) await changed();
    } catch {
      if(token===round && !working && !dialog.open) await changed();
    }
    maybeRemind();
  });
  for(const id of ['#scanner','#book','#discard','#stock-alert']) $(id).addEventListener('close',maybeRemind);
  // An in-place form change may end editing without closing the book.
  new MutationObserver(maybeRemind).observe($('#view'),{childList:true});
  $('#view').addEventListener('focusout',()=>queueMicrotask(maybeRemind));
  main.onclick=open;
  $('#folder-close').onclick=close;
  dialog.oncancel=e=>{e.preventDefault();close();};
  (async()=>{
    try {
      settings=await Products.folder();
      if(!settings && !document.querySelector('dialog[open]')) open();
      else if(settings?.dir) await changed();
    } catch { problem='Device storage is unavailable. Use a regular Chrome window.'; }
    paint();
  })();
  window.addEventListener('pageshow',e=>{ if(e.persisted && !working) changed(); });
  return {changed,paint};
})();
