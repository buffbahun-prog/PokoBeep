'use strict';

// Only committed changes can generate an alert. The previous record tells us
// whether the threshold was crossed, including after a restart or restore.
const StockAlerts = (() => {
  const popup = $('#stock-alert');
  const preference = 'pokobeep.phone-stock-alerts';
  const available = !document.documentElement.hasAttribute('data-preview') &&
    window.isSecureContext && 'serviceWorker' in navigator &&
    typeof window.Notification?.requestPermission === 'function' &&
    typeof window.ServiceWorkerRegistration?.prototype?.showNotification === 'function';
  let enabled = false;
  try { enabled = localStorage.getItem(preference)==='on'; } catch {}
  const canNotify = () => available && enabled && Notification.permission==='granted';
  const format = n => n.toLocaleString('en-IN',{maximumFractionDigits:3});
  const tag = id => 'pokobeep-stock-'+id;
  const isLow = p => !!p && Number.isFinite(p.minimum) && p.quantity<=p.minimum;
  const shouldAlert = (before,after) => isLow(after) &&
    (!isLow(before) || (after.quantity===0 && before.quantity>0));
  const title = p => p.quantity===0 ? 'Out of stock' : 'Low stock';
  const remaining = p => format(p.quantity)+' left';
  let current, pending, jump, navigating=false;
  let phoneQueue=Promise.resolve();

  // Serialize notification changes so a slow Android request cannot re-post
  // an old count after a delivery. No prices or codes appear on the lock screen.
  function updatePhone(p,send) {
    if(!available || Notification.permission!=='granted') return;
    phoneQueue=phoneQueue.then(async()=>{
      const registration=await navigator.serviceWorker.ready;
      const key=tag(p.id);
      if(send && canNotify()) {
        await registration.showNotification(title(p), {
          body:p.name+' · '+remaining(p),
          icon:new URL('img/icon-192.png',registration.scope).href,
          tag:key, data:{kind:'stock',id:p.id}, renotify:true
        });
      } else if(registration.getNotifications) {
        const alerts=await registration.getNotifications({tag:key});
        for(const item of alerts) if(item.tag===key) item.close();
      }
    }).catch(()=>{
      const target=$('#phone-settings') || (popup.open && $('#alert-opt-in'));
      if(target) settings(target,'Phone alert unavailable. Check notification settings.');
    });
  }
  function settings(container, message='') {
    const compact=container.id==='alert-opt-in';
    container.replaceChildren();
    if(!available) {
      container.hidden=true;
      return;
    }
    container.hidden=compact && canNotify() && !message;
    const control=document.createElement('button');
    control.type='button';
    control.className='phone-toggle';
    control.textContent=canNotify()?'Phone alerts on · Turn off':'Turn on phone alerts';
    control.setAttribute('aria-pressed',String(canNotify()));
    const status=document.createElement('p');
    status.setAttribute('role','status');
    status.textContent=message;
    status.hidden=!message;
    container.append(control,status);
    control.onclick=async()=>{
      control.disabled=true;
      let response='';
      try {
        if(canNotify()) {
          enabled=false;
          response='Only in-app alerts are on.';
        } else {
          // Android requires the permission request to start on a user tap.
          const access=Notification.permission==='granted'?'granted':await Notification.requestPermission();
          enabled=access==='granted';
          if(enabled) {
            response='Phone alerts are on.';
            if(compact && popup.open && current) updatePhone(current,true);
          } else {
            response=access==='denied'?
              'Allow notifications for PokoBeep in Chrome and Android settings. In-app alerts still work.':
              'Phone alerts are off. You can turn them on later.';
          }
        }
        try { localStorage.setItem(preference,enabled?'on':'off'); }
        catch { response+=' This change lasts until the app closes.'; }
      } catch { response='Couldn’t change phone alerts. In-app alerts still work.'; }
      if(container.isConnected) settings(container,response);
    };
  }

  function blocked() {
    return document.hidden || $('#scanner').open || $('#discard').open ||
      $('#folders').open || !!$('#product-form') || $('#find')===document.activeElement;
  }
  function show() {
    if(blocked() || navigating) return;
    if(jump && (!pending || pending.id===jump)) {
      if(popup.open && current?.id!==jump) return;
      const id=jump;
      jump=null;
      if(popup.open) popup.close();
      if(pending?.id===id) pending=null;
      navigating=true;
      inventory.openProduct(id).then(opened=>{
        if(!opened && blocked() && !jump) jump=id;
      }).catch(()=>{}).finally(()=>{
        navigating=false;
        if((jump || pending) && !blocked()) show();
      });
      return;
    }
    if(!pending || popup.open) return;
    current=pending;
    pending=null;
    popup.classList.toggle('none-left',current.quantity===0);
    $('#alert-title').textContent=title(current);
    $('#alert-product').textContent=current.name;
    $('#alert-amount').textContent=remaining(current);
    $('#alert-level').textContent='Low stock at '+format(current.minimum);
    settings($('#alert-opt-in'));
    popup.showModal();
    popup.scrollTop=0;
  }
  function saved(before,p) {
    const alert=shouldAlert(before,p);
    if(alert || (isLow(before) && (!isLow(p) || before.name!==p.name || before.quantity!==p.quantity))) {
      updatePhone(p,alert);
    }
    if(pending?.id===p.id) pending=isLow(p)?p:null;
    if(alert) pending=p;
    show();
  }
  $('#alert-close').onclick=$('#alert-ok').onclick=()=>popup.close();
  $('#alert-add').onclick=()=>{
    const id=current.id;
    popup.close();
    // Reuse the existing delivery form. The button never adjusts stock directly.
    const button=$('#restock');
    if(button?.dataset.productId===String(id)) button.click();
    else inventory.openProduct(id,true).catch(()=>{});
  };
  popup.addEventListener('close',()=>{if(!popup.open) { current=null; show(); }});
  for(const id of ['#scanner','#discard','#folders','#book']) $(id).addEventListener('close',show);
  document.addEventListener('visibilitychange',show);
  new MutationObserver(show).observe($('#view'),{childList:true});
  $('#view').addEventListener('focusout',()=>queueMicrotask(show));

  function openFromNotification(id) {
    if(!Number.isSafeInteger(id) || id<=0) return;
    jump=id;
    show();
  }
  navigator.serviceWorker?.addEventListener('message',e=>{
    if(e.data?.kind==='stock') openFromNotification(e.data.id);
  });
  window.addEventListener('load',()=>{
    const link=new URL(location.href);
    if(!link.searchParams.has('stockProduct')) return;
    const id=Number(link.searchParams.get('stockProduct'));
    link.searchParams.delete('stockProduct');
    history.replaceState(null,'',link);
    openFromNotification(id);
  });
  return {isLow,shouldAlert,saved,settings};
})();
