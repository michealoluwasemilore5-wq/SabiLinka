(function(){
  'use strict';
  const token=localStorage.getItem('sabilinka_token')||localStorage.getItem('token');
  const headers=()=>token?{'Authorization':'Bearer '+token,'Content-Type':'application/json'}:{'Content-Type':'application/json'};
  async function api(url,opts={}){const r=await fetch(url,{...opts,headers:{...headers(),...(opts.headers||{})}});const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.error||'Request failed');return d}
  const $=(s)=>document.querySelector(s);
  async function dashboard(){
    if(!token){return;}
    try{const [account,bookings,notes,favs]=await Promise.all([api('/api/account'),api('/api/bookings'),api('/api/notifications'),api('/api/favourites')]);
      const set=(id,v)=>{const e=$(id);if(e)e.textContent=v};
      set('#liveBookings',bookings.length);set('#liveNotifications',notes.filter(n=>!n.read_at).length);set('#liveSaved',favs.length);set('#liveListings',account.listings?.length||0);
      const list=$('#liveActivity'); if(list) list.innerHTML=bookings.slice(0,5).map(b=>`<li><b>${escapeHtml(b.listing_name||'Service')}</b> — ${escapeHtml(b.status)}</li>`).join('')||'<li>No bookings yet.</li>';
    }catch(e){console.warn(e)}
  }
  function escapeHtml(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
  async function smart(){const form=$('#smartMatchForm');if(!form)return;form.addEventListener('submit',async e=>{e.preventDefault();const q=$('#smartQuery').value.trim();const out=$('#smartResults');if(!q)return;out.textContent='Finding the best matches…';try{const d=await api('/api/smart-match?q='+encodeURIComponent(q));out.innerHTML=(d.results||[]).map(x=>`<a class="feature-result" href="/professional?id=${encodeURIComponent(x.id)}">${x.profile_photo?`<img src="${escapeHtml(x.profile_photo)}" alt="" loading="lazy">`:''}<span><b>${escapeHtml(x.name)}</b><small>${escapeHtml(x.category)} · ${escapeHtml(x.city)} · ★ ${x.rating||0}</small></span></a>`).join('')||'<p>No matching professionals found yet.</p>'}catch(err){out.textContent=err.message}})}
  async function requestForm(){const form=$('#serviceRequestForm');if(!form)return;form.addEventListener('submit',async e=>{e.preventDefault();const data=Object.fromEntries(new FormData(form));if(data.budget_naira!==undefined&&data.budget_naira!==''){data.budget_kobo=Math.round(Number(data.budget_naira)*100);delete data.budget_naira;}try{await api('/api/service-requests',{method:'POST',body:JSON.stringify(data)});$('#requestStatus').textContent='Request posted. Professionals can now send you quotes.';form.reset()}catch(err){$('#requestStatus').textContent=err.message}})}
  async function notificationPage(){const out=$('#notificationList');if(!out||!token)return;try{const d=await api('/api/notifications');out.innerHTML=d.map(n=>`<article class="feature-card ${n.read_at?'':'unread'}"><b>${escapeHtml(n.title)}</b><p>${escapeHtml(n.body)}</p><small>${new Date(n.created_at).toLocaleString()}</small>${n.read_at?'':'<button data-read="'+n.id+'">Mark read</button>'}</article>`).join('')||'<p>No notifications.</p>';out.querySelectorAll('[data-read]').forEach(b=>b.addEventListener('click',async()=>{await api('/api/notifications/'+encodeURIComponent(b.dataset.read)+'/read',{method:'PATCH'});notificationPage()}))}catch(e){out.textContent=e.message}}
  document.addEventListener('DOMContentLoaded',()=>{dashboard();smart();requestForm();notificationPage()});
})();
