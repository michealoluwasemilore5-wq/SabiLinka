
/* SabiLinka professional notification helper. */
(function () {
  if (window.slToast) return;

  function getRegion() {
    let region = document.querySelector('.sl-toast-region');
    if (!region) {
      region = document.createElement('div');
      region.className = 'sl-toast-region';
      region.setAttribute('aria-live', 'polite');
      region.setAttribute('aria-atomic', 'false');
      document.body.appendChild(region);
    }
    return region;
  }

  window.slToast = function (message, type) {
    const region = getRegion();
    const item = document.createElement('div');
    item.className = 'sl-toast';
    item.setAttribute('role', type === 'error' ? 'alert' : 'status');

    const text = document.createElement('div');
    text.textContent = String(message ?? '');
    item.appendChild(text);

    const close = document.createElement('button');
    close.type = 'button';
    close.setAttribute('aria-label', 'Dismiss notification');
    close.textContent = '×';
    close.addEventListener('click', () => item.remove());
    item.appendChild(close);

    region.appendChild(item);
    window.setTimeout(() => item.remove(), type === 'error' ? 5000 : 3200);
  };
})();

let token=localStorage.getItem("sabilinka_admin")||"";const $=id=>document.getElementById(id);const H=()=>({"Authorization":"Bearer "+token,"Content-Type":"application/json"});const esc=s=>String(s??"").replace(/[&<>"']/g,m=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':'&quot;',"'":"&#039;"}[m]));const fmt=d=>d?new Date(d).toLocaleString([], {dateStyle:'medium',timeStyle:'short'}):'—';const naira=k=>`₦${(Number(k||0)/100).toLocaleString()}`;
function message(t,type='error'){const e=$("loginMsg");e.textContent=t;e.className='admin-message '+type}
async function get(url){const r=await fetch(url,{headers:H()});const d=await r.json().catch(()=>({}));if(!r.ok)throw Error(d.error||'Request failed');return d}
async function show(){try{const s=await get('/api/admin/overview');$("loginBox").classList.add('hidden');$("dashboard").classList.remove('hidden');renderStats(s);await loadOverview(s);await loadChats();await loadUsers();await loadListings();await loadActivity()}catch(e){console.error(e);logout(false)}}
function renderStats(s){const items=[['users.total','Users',s.users.total],['users.customers','Customers',s.users.customers],['users.workers','Workers',s.users.workers],['chats.total','Chats',s.chats.total],['messages.total','Messages',s.messages.total],['messages.today','Messages today',s.messages.today]];$("stats").innerHTML=items.map(x=>`<div class="admin-stat"><strong>${x[2]}</strong><span>${x[1]}</span></div>`).join('')}
async function loadOverview(s){const cards=[['Customers',s.users.customers],['Workers',s.users.workers],['Listings',s.listings.total],['Approved listings',s.listings.approved],['Total chats',s.chats.total],['Total messages',s.messages.total],['Successful referrals',s.referrals.successful],['Free credits',s.referrals.credits]];$("overviewCards").innerHTML=cards.map(c=>`<div class="mini-card"><b>${esc(c[1])}</b><small>${esc(c[0])}</small></div>`).join('');const a=await get('/api/admin/activity');renderActivity(a.slice(0,12),$("overviewActivity"))}
function renderActivity(a,el){el.innerHTML=a.length?a.map(x=>`<div class="activity-item"><strong>${esc(x.description)}</strong><div>${esc(x.actor_name||'System')} · ${esc(x.actor_email||'')}</div><small>${esc(x.type)} · ${fmt(x.happened_at)}</small></div>`).join(''):'<div class="empty">No activity yet.</div>'}
async function loadChats(){try{const d=await get('/api/admin/chats');window.allAdminChats=d;const box=$("chatThreads");box.innerHTML=d.length?d.map(c=>`<button type="button" class="chat-thread-admin ${window.activeAdminChat===c.id?'active':''}" data-admin-action="open-chat" data-chat-id="${esc(c.id)}"><strong>${esc(c.customer_name)} ↔ ${esc(c.worker_name)}</strong><span>${esc(c.listing_name)} · ${esc(c.category)}</span><small>${c.message_count} messages · ${fmt(c.last_message_at||c.created_at)}</small></button>`).join(''):'<div class="empty">No customer-worker chats yet.</div>';if(window.activeAdminChat)await openAdminChat(window.activeAdminChat)}catch(e){$("chatThreads").innerHTML=`<div class="empty">${esc(e.message)}</div>`}}
async function openAdminChat(id){window.activeAdminChat=id;const d=await get('/api/admin/chats/'+encodeURIComponent(id));const c=d.conversation;$("chatViewer").innerHTML=`<div class="chat-meta"><strong>${esc(c.customer_name)}</strong> <span>↔</span> <strong>${esc(c.worker_name)}</strong><div>${esc(c.listing_name)} · ${esc(c.category)} · ${esc(c.city)}</div><div>Customer: ${esc(c.customer_email)} · Worker: ${esc(c.worker_email)}</div><div>Service address: ${esc(c.service_address||'Not provided')}</div>${Number.isFinite(Number(c.latitude))&&Number.isFinite(Number(c.longitude))?`<a target="_blank" href="https://www.openstreetmap.org/?mlat=${encodeURIComponent(c.latitude)}&mlon=${encodeURIComponent(c.longitude)}">View service location on map</a>`:''}</div><div class="messages">${d.messages.length?d.messages.map(m=>`<div class="msg ${m.sender_user_id===c.customer_user_id?'customer':'worker'}"><b>${esc(m.sender_name)} · ${esc(m.sender_email)}</b><p>${esc(m.body)}</p><small>${fmt(m.created_at)}</small></div>`).join(''):'<div class="empty">No messages.</div>'}</div>`;document.querySelectorAll('.chat-thread-admin').forEach(x=>x.classList.remove('active'));document.querySelectorAll('.chat-thread-admin').forEach(x=>{if(x.dataset.chatId===id)x.classList.add('active')})}
async function loadUsers(){const d=await get('/api/admin/users');$("usersBody").innerHTML=d.length?d.map(u=>`<tr><td data-label="Name"><strong>${esc(u.name)}</strong></td><td data-label="Email">${esc(u.email)}</td><td data-label="Role"><span class="admin-status ${u.role==='worker'?'approved':'pending'}">${esc(u.role||'customer')}</span></td><td data-label="Verified">${u.email_verified?'✓ Yes':'No'}</td><td data-label="Listings">${u.listings_count}</td><td data-label="Chats">${u.chats_count}</td><td data-label="Messages">${u.messages_sent}</td><td data-label="Joined">${fmt(u.created_at)}</td></tr>`).join(''):'<tr><td colspan="8">No users.</td></tr>'}
async function loadListings(){const d=await get('/api/admin/listings');$("table").innerHTML=d.length?d.map(p=>`<article class="admin-listing ${p.featured?'featured':''}"><div><div class="admin-listing-name">${esc(p.name)}</div><div class="admin-meta">${esc(p.category)} · ${esc(p.city)}, ${esc(p.state||'')}</div><div class="admin-meta">${esc(p.email||'No email')}</div><span class="admin-status ${esc(p.status)}">${esc(p.status)}</span> ${p.verified?'<span class="admin-status approved">✓ Verified</span>':p.verification_status==='pending'?'<span class="admin-status pending">Verification requested</span>':''} ${p.featured?'<span class="admin-status pending">★ Featured</span>':''}${p.pro_until&&new Date(p.pro_until)>new Date()?'<span class="admin-status approved">Pro active</span>':''}<div class="admin-meta">Created ${fmt(p.created_at)}</div></div><div class="admin-actions"><button type="button" class="admin-btn" data-admin-action="status" data-id="${esc(p.id)}" data-status="approved">Approve</button><button type="button" class="admin-btn danger" data-admin-action="status" data-id="${esc(p.id)}" data-status="rejected">Reject</button><button type="button" class="admin-btn light" data-admin-action="toggle" data-id="${esc(p.id)}" data-key="verified" data-value="${!p.verified}">${p.verified?'Unverify':'Verify'}</button><button type="button" class="admin-btn light" data-admin-action="toggle" data-id="${esc(p.id)}" data-key="featured" data-value="${!p.featured}">${p.featured?'Unfeature':'Feature'}</button><button type="button" class="admin-btn secondary" data-admin-action="delete" data-id="${esc(p.id)}">Delete</button></div></article>`).join(''):'<div class="admin-panel empty">No listings.</div>'}
async function loadDisputes(){try{const d=await get('/api/admin/disputes');const box=$('disputesList');box.innerHTML=d.length?d.map(x=>`<article class="admin-listing"><div><div class="admin-listing-name">${esc(x.listing_name)}</div><div class="admin-meta">${esc(x.customer_name||'Customer')} ↔ ${esc(x.worker_name||'Professional')}</div><div class="admin-meta">${esc(x.reason)}</div><p class="admin-meta">${esc(x.details||'No details provided.')}</p><span class="admin-status ${esc(x.status)}">${esc(x.status)}</span><div class="admin-meta">Opened ${fmt(x.created_at)}</div></div></article>`).join(''):'<div class="admin-panel empty">No disputes.</div>'}catch(e){$('disputesList').innerHTML=`<div class="admin-panel"><p class="field-error">${esc(e.message)}</p></div>`}}
async function loadActivity(){const d=await get('/api/admin/activity');renderActivity(d,$("activityFeed"))}
async function mutate(url,options){const r=await fetch(url,options);const d=await r.json().catch(()=>({}));if(!r.ok)throw Error(d.error||`Request failed (${r.status})`);return d}async function setStatus(id,status){await mutate('/api/admin/listings/'+encodeURIComponent(id),{method:'PATCH',headers:H(),body:JSON.stringify({status})});await loadListings();await refreshStats()}async function toggle(id,key,value){const parsed=value===true||value==='true';await mutate('/api/admin/listings/'+encodeURIComponent(id),{method:'PATCH',headers:H(),body:JSON.stringify({[key]:parsed})});await loadListings()}async function delListing(id){await mutate('/api/admin/listings/'+encodeURIComponent(id),{method:'DELETE',headers:H()});await loadListings();await refreshStats()}
async function loadSystemHealth(){
  const box=$("systemHealth");
  if(!box)return;
  box.innerHTML='<div class="admin-panel"><h3>Checking…</h3><p class="admin-subtitle">Running private diagnostics.</p></div>';
  try{
    const d=await get('/api/admin/system-health');
    const checks=d.checks||{};
    const status=(ok,label)=>`<div class="admin-meta"><span class="admin-status ${ok?'approved':'rejected'}">${ok?'OK':'ACTION NEEDED'}</span> ${esc(label)}</div>`;
    const cfg=checks.configuration||{};
    box.innerHTML=`<div class="admin-panel"><p class="admin-eyebrow">DATABASE</p><h3>${checks.database?.ok?'Connected':'Connection problem'}</h3>${status(!!checks.database?.ok,`Latency: ${checks.database?.latency_ms??'—'} ms`)}${checks.database?.error?`<p class="field-error">${esc(checks.database.error)}</p>`:''}</div>
      <div class="admin-panel"><p class="admin-eyebrow">CONFIGURATION</p><h3>Production settings</h3>${Object.entries(cfg).map(([k,v])=>status(v,k)).join('')}</div>
      <div class="admin-panel"><p class="admin-eyebrow">SERVICES</p><h3>External services</h3>${status(!!checks.email?.brevo_configured,'Brevo transactional email')}${status(!!checks.email?.contact_configured,'Contact email service')}</div>
      <div class="admin-panel"><p class="admin-eyebrow">RUNTIME</p><h3>${esc(checks.runtime?.environment||'unknown')}</h3>${status(true,`Node ${checks.runtime?.node||'—'}`)}${status(true,`Uptime ${checks.runtime?.uptime_seconds||0}s`)}${status(d.ok,'Overall health')}${d.generated_at?`<p class="admin-subtitle">Checked ${fmt(d.generated_at)}</p>`:''}</div>`;
  }catch(e){box.innerHTML=`<div class="admin-panel"><h3>System health unavailable</h3><p class="field-error">${esc(e.message)}</p><button type="button" class="admin-btn light" data-admin-action="load-health">Retry</button></div>`}
}

async function refreshStats(){const s=await get('/api/admin/overview');renderStats(s);await loadOverview(s)}
function adminActionButtonBusy(btn,busy){if(!btn)return;btn.disabled=busy;btn.setAttribute('aria-busy',busy?'true':'false');}
function logout(reload=true){token='';localStorage.removeItem('sabilinka_admin');if(reload)location.reload();else{$("loginBox").classList.remove('hidden');$("dashboard").classList.add('hidden')}}
$("login").addEventListener('submit',async e=>{e.preventDefault();const email=$("email"),password=$("password");if(!email.value.trim()||!email.value.includes('@')){$("emailError").textContent='Enter a valid email';return}if(!password.value.trim()){$("passwordError").textContent='Password is required';return}$("loginBtn").disabled=true;message('Signing in...','ok');try{const r=await fetch('/api/admin/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:email.value,password:password.value})});const d=await r.json();if(!r.ok)throw Error(d.error||'Invalid login');token=d.token;localStorage.setItem('sabilinka_admin',token);message('');await show()}catch(e){message(e.message);$("loginBtn").disabled=false}});
document.querySelectorAll('.tab').forEach(b=>b.addEventListener('click',async()=>{document.querySelectorAll('.tab').forEach(x=>x.classList.remove('active'));b.classList.add('active');document.querySelectorAll('.tab-panel').forEach(x=>x.classList.add('hidden'));$("tab-"+b.dataset.tab).classList.remove('hidden');if(b.dataset.tab==='health')await loadSystemHealth();if(b.dataset.tab==='disputes')await loadDisputes()}));
if(token)show();setInterval(async()=>{if(!token||$("dashboard").classList.contains('hidden'))return;try{await refreshStats();if(!$('tab-chats').classList.contains('hidden'))await loadChats();if(!$('tab-activity').classList.contains('hidden'))await loadActivity()}catch{}},10000);


/* SabiLinka UX polish: non-blocking notifications and mobile menu accessibility. */
document.addEventListener('click', async function(e){
  const el=e.target.closest('[data-admin-action]');
  if(!el) return;
  const action=el.dataset.adminAction;
  try{
    if(action==='logout'){ logout(); return; }
    if(action==='load-chats'){ await loadChats(); return; }
    if(action==='load-users'){ await loadUsers(); return; }
    if(action==='load-listings'){ await loadListings(); return; }
    if(action==='load-activity'){ await loadActivity(); return; }
    if(action==='load-health'){ await loadSystemHealth(); return; }
    if(action==='load-disputes'){ await loadDisputes(); return; }
    if(action==='open-chat'){ await openAdminChat(el.dataset.chatId); return; }
    if(action==='status'){ adminActionButtonBusy(el,true); await setStatus(el.dataset.id,el.dataset.status); return; }
    if(action==='toggle'){ adminActionButtonBusy(el,true); await toggle(el.dataset.id,el.dataset.key,el.dataset.value==='true'); return; }
    if(action==='delete'){ if(confirm('Delete this listing permanently?')){ adminActionButtonBusy(el,true); await delListing(el.dataset.id); } return; }
  }catch(err){ console.error(err); if(typeof window.slToast==='function') window.slToast(err.message||'Action failed','error'); }finally{ if(el) adminActionButtonBusy(el,false); }
});
document.addEventListener('DOMContentLoaded', function () {
  if (typeof window.slToast === 'function') {
    const nativeAlert = window.alert;
    window.alert = function (message) {
      try { window.slToast(message); }
      catch (_) { nativeAlert(message); }
    };
  }

  document.querySelectorAll(
    'button[aria-label*="menu" i], .hamburger, .menu-toggle, .mobile-menu-toggle'
  ).forEach(function (button) {
    if (!button.hasAttribute('aria-expanded')) {
      button.setAttribute('aria-expanded', 'false');
    }
    if (!button.hasAttribute('aria-label')) {
      button.setAttribute('aria-label', 'Open menu');
    }
    button.addEventListener('click', function () {
      const expanded = button.getAttribute('aria-expanded') === 'true';
      button.setAttribute('aria-expanded', String(!expanded));
      button.setAttribute('aria-label', expanded ? 'Open menu' : 'Close menu');
    });
  });

  // Add lazy loading to non-critical images.
  document.querySelectorAll('img:not([loading])').forEach(function (img) {
    if (!img.closest('header, nav, .logo, .brand')) img.loading = 'lazy';
  });
});

