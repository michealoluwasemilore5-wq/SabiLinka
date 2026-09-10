(() => {
  'use strict';
  const TOKEN_KEY='sabilinka_token';
  const token=()=>localStorage.getItem(TOKEN_KEY)||'';
  const esc=v=>String(v??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
  const api=async(path,opts={})=>{
    const h={'Content-Type':'application/json',...(opts.headers||{})}; if(token())h.Authorization='Bearer '+token();
    const r=await fetch('/api'+path,{...opts,headers:h}); const d=await r.json().catch(()=>({}));
    if(!r.ok)throw new Error(d.error||`Request failed (${r.status})`); return d;
  };
  const toast=(m,t='success')=>window.toast?window.toast(m,t):alert(m);
  const page=()=>location.pathname.split('/').filter(Boolean)[0]||'home';
  const money=k=>Number(k)>0?'₦'+(Number(k)/100).toLocaleString('en-NG'):'Contact provider';
  const date=v=>v?new Date(v).toLocaleString('en-NG',{dateStyle:'medium',timeStyle:'short'}):'Not set';
  const loc=()=>window.getSabiLinkaLocation?window.getSabiLinkaLocation:async()=>{throw new Error('Location helper unavailable.')};

  async function addNearbyControls(){
    const host=document.querySelector('.filters'); if(!host||document.querySelector('#nearbyTools'))return;
    const wrap=document.createElement('div'); wrap.id='nearbyTools'; wrap.className='growth-filter-tools';
    wrap.innerHTML='<button class="btn outline" type="button" id="nearMeBtn">📍 Near me</button><label class="growth-check"><input type="checkbox" id="emergencyFilter"> ⚡ Available for urgent jobs</label><label class="growth-check"><input type="checkbox" id="availableFilter"> 🟢 Available now</label><span id="nearMeStatus" class="muted" aria-live="polite"></span>';
    host.appendChild(wrap);
    const run=()=>{
      const u=new URL(location.href); const q=u.searchParams; const state=document.querySelector('#stateFilter')?.value; const category=document.querySelector('#categoryFilter')?.value;
      if(state)q.set('state',state); else q.delete('state'); if(category)q.set('service',category); else q.delete('service');
      if(document.querySelector('#emergencyFilter')?.checked)q.set('emergency','true'); else q.delete('emergency');
      if(document.querySelector('#availableFilter')?.checked)q.set('available_now','true'); else q.delete('available_now');
      if(window.SabiLinkaGrowthLocation){const p=window.SabiLinkaGrowthLocation;q.set('lat',p.lat);q.set('lng',p.lng)}
      history.replaceState(null,'',location.pathname+(q.toString()?'?'+q.toString():''));
      if(typeof window.sabiReloadDirectory==='function'){
        window.sabiReloadDirectory();
      }else{
        // The directory initializer is loaded by app.js. If a browser is still
        // finishing script startup, retry briefly instead of losing the filter.
        setTimeout(()=>typeof window.sabiReloadDirectory==='function' ? window.sabiReloadDirectory() : location.reload(),150);
      }
    };
    document.querySelector('#nearMeBtn').onclick=async()=>{
      const status=document.querySelector('#nearMeStatus'); const btn=document.querySelector('#nearMeBtn'); btn.disabled=true; status.textContent='Finding your location…';
      try{
        const p=await loc()((m)=>status.textContent=m);
        window.SabiLinkaGrowthLocation={lat:p.latitude,lng:p.longitude};
        sessionStorage.setItem('sabi_near_lat',p.latitude);
        sessionStorage.setItem('sabi_near_lng',p.longitude);
        status.textContent='✓ Showing providers near you.';
        btn.disabled=false;
        run();
      }catch(e){
        // Location is an optional enhancement. Never leave the Services page
        // disabled or empty because Android GPS is slow/unavailable.
        status.textContent=(e.message||'Location unavailable.')+' Showing all providers instead.';
        window.SabiLinkaGrowthLocation=null;
        sessionStorage.removeItem('sabi_near_lat');
        sessionStorage.removeItem('sabi_near_lng');
        btn.disabled=false;
        run();
      }
    };
    document.querySelector('#emergencyFilter').onchange=run; document.querySelector('#availableFilter').onchange=run;
    const u=new URL(location.href); const lat=Number(u.searchParams.get('lat')),lng=Number(u.searchParams.get('lng')); if(Number.isFinite(lat)&&Number.isFinite(lng)){window.SabiLinkaGrowthLocation={lat,lng}; document.querySelector('#nearMeStatus').textContent='📍 Location filter active';}
    if(u.searchParams.get('emergency')==='true')document.querySelector('#emergencyFilter').checked=true;
    if(u.searchParams.get('available_now')==='true')document.querySelector('#availableFilter').checked=true;
  }

  function patchCards(){
    document.querySelectorAll('.workerDataCard').forEach(card=>{
      if(card.dataset.growthDone)return; card.dataset.growthDone='1';
      const text=card.textContent||''; const title=card.querySelector('h3')?.textContent||'Professional';
      const img=card.querySelector('.profile-card-photo');
      if(!img){const pic=card.querySelector('.pic'); if(pic){pic.textContent='👤';pic.classList.add('growth-avatar')}}
      const data=window.__lastListingData?.find(x=>x.name===title);
      if(data){
        const meta=document.createElement('div');meta.className='growth-card-meta';
        meta.innerHTML=`${data.promoted?'<span class="growth-pill">🚀 Boosted</span>':''}${data.emergency_available?'<span class="growth-pill">⚡ Urgent jobs</span>':''}${data.available_now?'<span class="growth-pill">🟢 Available now</span>':''}${data.starting_price_kobo?`<span class="growth-price">From ${money(data.starting_price_kobo)}</span>`:''}${Number(data.distance_km)>=0?`<span class="muted">📍 ${Number(data.distance_km).toFixed(1)} km</span>`:''}`;
        card.querySelector('h3')?.after(meta);
      }
    });
  }

  async function decorateDirectory(){
    await addNearbyControls();
    const original=window.SabiLinkaAPI;
    // Observe result DOM; app.js remains the source of listing retrieval.
    const grid=document.querySelector('.search-results-grid,.grid');
    if(!grid)return;
    const obs=new MutationObserver(()=>patchCards()); obs.observe(grid,{childList:true,subtree:true});
  }

  async function profileTools(){
    const main=document.querySelector('main .detail'); if(!main)return;
    await new Promise(r=>setTimeout(r,500));
    const x=window.currentListing; if(!x)return;
    fetch('/api/listings/'+encodeURIComponent(x.id)+'/view',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({source:'professional_profile'})}).catch(()=>{});
    const host=main.querySelector(':scope > div')||main;
    if(document.querySelector('#growthProfilePanel'))return;
    const panel=document.createElement('section'); panel.id='growthProfilePanel'; panel.className='growth-profile-panel card';
    panel.innerHTML=`<div class="growth-profile-top"><div><span class="tag">${x.verified?'✓ Verified professional':'Professional profile'}</span>${x.pro_until&&new Date(x.pro_until)>new Date()?'<span class="tag proTag">SabiLinka Pro</span>':''}<h2>Hire with confidence</h2><p class="muted">${x.emergency_available?'⚡ This professional accepts urgent jobs. ':''}${x.service_area?`Serves ${esc(x.service_area)}. `:''}${x.completed_jobs?`${Number(x.completed_jobs)} completed jobs. `:''}${x.response_rate?`${Number(x.response_rate)}% response rate.`:''}</p></div><div class="growth-price-big">${money(x.starting_price_kobo)}<small> starting price</small></div></div><div id="availabilityBox" class="availability-box"><b>Availability</b><span class="muted">Loading schedule…</span></div><div class="growth-actions"><button class="btn outline" id="saveProfileBtn">♡ Save professional</button><button class="btn outline" id="reportProfileBtn">Report profile</button></div><div id="reviewsBox" class="reviews-box"><h3>Customer reviews</h3><p class="muted">Loading reviews…</p></div>`;
    host.append(panel);
    try{const av=await api('/availability/'+encodeURIComponent(x.worker_id)); const names=['Sun','Mon','Tue','Wed','Thu','Fri','Sat']; panel.querySelector('#availabilityBox').innerHTML='<b>Availability</b><div class="availability-list">'+names.map((n,i)=>{const a=av.find(z=>Number(z.weekday)===i);return `<span class="availability-item"><b>${n}</b> ${a&&a.available?(a.start_time&&a.end_time?esc(a.start_time.slice(0,5)+'–'+a.end_time.slice(0,5)):'Available'):'Off'}</span>`}).join('')+'</div>';}catch{}
    panel.querySelector('#reportProfileBtn').onclick=()=>openReport(x);
    panel.querySelector('#saveProfileBtn').onclick=async()=>{if(!token()){location.href='/login?next='+encodeURIComponent(location.href);return}const b=panel.querySelector('#saveProfileBtn');b.disabled=true;try{await api('/favourites/'+encodeURIComponent(x.id),{method:'POST',body:'{}'});b.textContent='♥ Saved';toast('Professional saved to your favourites.')}catch(e){toast(e.message,'error');b.disabled=false}};
    try{const reviews=await api('/listings/'+encodeURIComponent(x.id)+'/reviews');const box=panel.querySelector('#reviewsBox');box.innerHTML=`<h3>Customer reviews (${reviews.length})</h3>`+(reviews.length?reviews.slice(0,10).map(r=>`<article class="review-item"><b>${esc(r.name||'Customer')}</b> <span>★ ${Number(r.rating||0)}</span><p>${esc(r.body||'No written review.')}</p><small class="muted">${esc(date(r.created_at))}</small></article>`).join(''):'<p class="muted">No reviews yet. Be the first customer to complete a job and leave a review.</p>');}catch{panel.querySelector('#reviewsBox').innerHTML='<h3>Customer reviews</h3><p class="muted">Reviews could not be loaded right now.</p>'}
  }
  function openReport(x){
    if(!token()){location.href='/login?next='+encodeURIComponent(location.href);return}
    const modal=document.createElement('div');modal.className='sabi-modal-backdrop';modal.innerHTML=`<div class="sabi-modal"><button class="sabi-modal-close">×</button><h2>Report profile</h2><p class="muted">Tell SabiLinka what looks wrong. Reports are reviewed by the support/admin team.</p><label>Reason<select id="reportReason"><option>Misleading information</option><option>Suspicious activity</option><option>Harassment</option><option>Unsafe service</option><option>Other</option></select></label><label>Details<textarea id="reportDetails" maxlength="1500" rows="4"></textarea></label><p id="reportStatus" class="muted"></p><button id="sendReport" class="btn primary">Submit report</button></div>`;document.body.append(modal);
    const close=()=>modal.remove();modal.querySelector('.sabi-modal-close').onclick=close;
    modal.querySelector('#sendReport').onclick=async()=>{const b=modal.querySelector('#sendReport');b.disabled=true;b.textContent='Submitting…';try{await api('/reports',{method:'POST',body:JSON.stringify({listing_id:x.id,reported_user_id:x.worker_id,reason:modal.querySelector('#reportReason').value,details:modal.querySelector('#reportDetails').value})});modal.querySelector('#reportStatus').textContent='Report submitted. Thank you.';setTimeout(close,900)}catch(e){modal.querySelector('#reportStatus').textContent=e.message;b.disabled=false;b.textContent='Submit report'}};
  }

  async function dashboardGrowth(){
    const host=document.querySelector('main .main'); if(!host||document.querySelector('#growthDashboard'))return;
    let account; try{account=await api('/account')}catch{return}
    const section=document.createElement('section');section.id='growthDashboard';section.className='section growth-dashboard';section.style.paddingLeft='0';section.style.paddingRight='0';
    let workerData=null; if(account.role==='worker'){try{workerData=await api('/worker/profile')}catch{workerData=null}}
    const listing=workerData?.listings?.find(l=>l.status==='approved')||workerData?.listings?.[0]||account.listings?.find(l=>l.status==='approved')||account.listings?.[0];
    section.innerHTML=`<h2>🚀 Grow on SabiLinka</h2><p class="muted">Tools that help customers find you, trust you and hire you.</p><div class="growth-grid"><a class="feature-card" href="/service-request.html"><b>📋 Post a job</b><span>Tell professionals exactly what you need and compare quotes.</span></a><a class="feature-card" href="/discover.html"><b>📸 Discover</b><span>Share completed work and let customers discover your skills.</span></a>${account.role==='worker'?`<a class="feature-card" href="/worker.html"><b>🧑‍🔧 Professional Hub</b><span>Manage availability, urgent jobs, Pro and verification.</span></a>`:''}<a class="feature-card" href="/professionals.html"><b>📍 Find near me</b><span>Search by distance, availability and urgent-service support.</span></a></div>${account.role==='worker'&&listing?`<div class="growth-manager" id="growthManager"><h3>Professional growth settings</h3><p class="muted">These settings appear on your public professional profile.</p><label>Starting price (₦)<input id="growthPrice" type="number" min="0" step="100" value="${listing.starting_price_kobo?Number(listing.starting_price_kobo)/100:''}"></label><label>Service area<input id="growthArea" maxlength="300" value="${esc(listing.service_area||'')}" placeholder="e.g. Ikeja, Agege, Lagos Mainland"></label><label>Description<textarea id="growthDescription" maxlength="1000" rows="4">${esc(listing.description||'')}</textarea></label><label class="growth-check"><input id="growthEmergency" type="checkbox" ${listing.emergency_available?'checked':''}> ⚡ I accept urgent jobs</label><div class="growth-button-row"><button class="btn primary" id="saveGrowth">Save professional settings</button><button class="btn outline" id="verifyGrowth">${listing.verification_status==='verified'?'✓ Verified':listing.verification_status==='pending'?'Verification pending':'Request verification'}</button><button class="btn outline" id="boostGrowth">🚀 Free 7-day launch boost</button><button class="btn outline" id="proGrowth">✨ Activate 30-day Pro trial</button></div><p id="growthStatus" class="muted"></p></div>`:''}`;
    host.append(section);
    if(listing && account.role==='worker'){
      try{const metrics=await api('/listings/'+encodeURIComponent(listing.id)+'/analytics');const views=metrics.find(x=>x.event_type==='profile_view')?.count||0;const bookings=metrics.find(x=>x.event_type==='booking')?.count||0;const box=document.createElement('div');box.className='growth-metrics';box.innerHTML=`<div class='stat'>Profile views<br><b>${views}</b></div><div class='stat'>Tracked actions<br><b>${metrics.reduce((n,x)=>n+Number(x.count||0),0)}</b></div><div class='stat'>Booking events<br><b>${bookings}</b></div>`;section.append(box);}catch{}
    }
    if(!listing||account.role!=='worker')return;
    const status=section.querySelector('#growthStatus');
    section.querySelector('#saveGrowth').onclick=async()=>{const b=section.querySelector('#saveGrowth');b.disabled=true;b.textContent='Saving…';try{await api('/worker/listings/'+encodeURIComponent(listing.id),{method:'PATCH',body:JSON.stringify({starting_price_naira:section.querySelector('#growthPrice').value,service_area:section.querySelector('#growthArea').value,description:section.querySelector('#growthDescription').value,emergency_available:section.querySelector('#growthEmergency').checked})});status.textContent='✓ Professional settings saved.';toast('Professional profile updated.')}catch(e){status.textContent=e.message}finally{b.disabled=false;b.textContent='Save professional settings'}};
    section.querySelector('#verifyGrowth').onclick=async()=>{if(listing.verification_status==='verified')return;const b=section.querySelector('#verifyGrowth');b.disabled=true;try{const d=await api('/listings/'+encodeURIComponent(listing.id)+'/verification-request',{method:'POST',body:'{}'});status.textContent=d.message;b.textContent='Verification pending';}catch(e){status.textContent=e.message;b.disabled=false}};
    section.querySelector('#boostGrowth').onclick=async()=>{const b=section.querySelector('#boostGrowth');b.disabled=true;try{const d=await api('/listings/'+encodeURIComponent(listing.id)+'/launch-boost',{method:'POST',body:'{}'});status.textContent=d.message+' Ends '+date(d.ends_at);b.textContent='🚀 Boost active';}catch(e){status.textContent=e.message;b.disabled=false}};
    section.querySelector('#proGrowth').onclick=async()=>{const b=section.querySelector('#proGrowth');b.disabled=true;try{const d=await api('/worker/pro-trial',{method:'POST',body:JSON.stringify({listing_id:listing.id})});status.textContent=d.message+' Ends '+date(d.pro_until);b.textContent='✨ Pro active';}catch(e){status.textContent=e.message;b.disabled=false}};
  }

  async function workerHubGrowth(){
    if(!document.querySelector('main h1')?.textContent?.includes('Professional Hub'))return;
    const host=document.querySelector('main.container'); if(!host||document.querySelector('#workerGrowth'))return;
    let d;try{d=await api('/worker/profile')}catch{return}
    const section=document.createElement('section');section.id='workerGrowth';section.className='growth-hub card';
    const first=d.listings?.[0];
    section.innerHTML=`<h2>Professional growth centre</h2><p class="muted">Complete your profile to improve trust and conversion.</p><div class="growth-grid"><a class="feature-card" href="/worker-requests.html"><b>📋 Customer requests</b><span>Send quotes to people looking for your service.</span></a><a class="feature-card" href="/discover.html"><b>📸 Post your work</b><span>Share a project photo with the SabiLinka community.</span></a></div>${first?`<div class="growth-manager"><h3>Availability</h3><div class="availability-editor">${['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'].map((n,i)=>{const a=d.availability.find(x=>Number(x.weekday)===i);return `<label class="availability-row"><b>${n}</b><input data-av-day="${i}" type="checkbox" ${a?.available?'checked':''}><input data-av-start="${i}" type="time" value="${a?.start_time?esc(a.start_time.slice(0,5)):'08:00'}"><input data-av-end="${i}" type="time" value="${a?.end_time?esc(a.end_time.slice(0,5)):'18:00'}"></label>`}).join('')}</div><button class="btn primary" id="saveAvailability">Save availability</button><p id="availabilityStatus" class="muted"></p></div>`:''}`;
    host.append(section);
    section.querySelector('#saveAvailability')?.addEventListener('click',async()=>{const b=section.querySelector('#saveAvailability');b.disabled=true;b.textContent='Saving…';const items=[0,1,2,3,4,5,6].map(i=>({weekday:i,available:section.querySelector(`[data-av-day="${i}"]`).checked,start_time:section.querySelector(`[data-av-start="${i}"]`).value||null,end_time:section.querySelector(`[data-av-end="${i}"]`).value||null}));try{await api('/availability',{method:'PUT',body:JSON.stringify({items})});section.querySelector('#availabilityStatus').textContent='✓ Availability saved.'}catch(e){section.querySelector('#availabilityStatus').textContent=e.message}finally{b.disabled=false;b.textContent='Save availability'}});
  }

  async function discoverPage(){
    if(page()!=='discover')return;
    const main=document.querySelector('main'); if(!main||document.querySelector('#discoverFeed'))return;
    const box=document.createElement('section');box.id='discoverFeed';box.className='container section';box.innerHTML=`<div class="section-head"><div><span class="tag">SabiLinka Discover</span><h1>Show your work</h1><p class="lead muted">Share completed projects and discover professionals through real work.</p></div><a class="btn outline" href="/professionals.html">Find professionals</a></div><div class="card discover-compose"><h2>Publish a work post</h2><form id="discoverForm"><label>Caption<textarea id="discoverCaption" maxlength="1000" rows="3" placeholder="Tell customers what you completed…"></textarea></label><label>Work photo (optional)<input id="discoverImage" type="file" accept="image/jpeg,image/png,image/webp"></label><label>Your listing (optional)<select id="discoverListing"><option value="">No listing attached</option></select></label><button class="btn primary">Publish post</button><p id="discoverStatus" class="muted"></p></form></div><div id="discoverList" class="discover-grid">Loading Discover…</div>`;
    main.innerHTML='';main.append(box);
    if(!token()){box.querySelector('#discoverForm').addEventListener('submit',e=>{e.preventDefault();location.href='/login?next=/discover.html'});} else {
      try{const a=await api('/account');const s=box.querySelector('#discoverListing');(a.listings||[]).forEach(l=>{if(l.status==='approved'){const o=document.createElement('option');o.value=l.id;o.textContent=l.name+' — '+l.category;s.append(o)}});}catch{}
      box.querySelector('#discoverForm').onsubmit=async e=>{e.preventDefault();const form=e.currentTarget;const status=form.querySelector('#discoverStatus');const b=form.querySelector('button[type=submit]');b.disabled=true;b.textContent='Publishing…';try{let image=null;const file=form.querySelector('#discoverImage')?.files?.[0];if(file){if(!window.SabiLinkaPreparePhoto && !window.SabiLinkaCropper?.open)throw new Error('Photo editor is still loading. Please try again.');image=await (window.SabiLinkaPreparePhoto ? window.SabiLinkaPreparePhoto(file,{shape:'square',title:'Crop your work photo',maxChars:220000}) : window.SabiLinkaCropper?.open(file,{shape:'square',title:'Crop your work photo',maxChars:220000}));if(!image)throw new Error('Choose a work photo or cancel the upload.');}await api('/discover',{method:'POST',body:JSON.stringify({caption:form.querySelector('#discoverCaption')?.value||'',image,listing_id:form.querySelector('#discoverListing')?.value||null})});status.textContent='✓ Published.';form.reset();await loadDiscover();}catch(err){status.textContent=err.message||'Could not publish your post.'}finally{b.disabled=false;b.textContent='Publish post'}};
    }
    loadDiscover();
  }
  async function loadDiscover(){const out=document.querySelector('#discoverList');if(!out)return;try{const rows=await api('/discover');out.innerHTML=rows.length?rows.map(p=>`<article class="card discover-card">${p.image?`<img src="${esc(p.image)}" alt="Work post" loading="lazy">`:''}<div class="discover-copy"><span class="tag">${esc(p.category||'SabiLinka')}</span><h3>${esc(p.caption||'Completed work')}</h3><p class="muted">By ${esc(p.name||'Professional')} · ${esc(p.city||'Nigeria')} · ${esc(date(p.created_at))}</p>${p.listing_id?`<a class="btn outline" href="/professional.html?id=${encodeURIComponent(p.listing_id)}">View professional</a>`:''}</div></article>`).join(''):'<div class="card"><h2>No posts yet</h2><p class="muted">Be one of the first professionals to share completed work.</p></div>'}catch(e){out.innerHTML=`<div class="card errorCard"><p>${esc(e.message)}</p></div>`}}

  async function serviceRequestEnhance(){
    const form=document.querySelector('#serviceRequestForm'); if(!form)return;
    if(form.dataset.growthEnhanced)return;form.dataset.growthEnhanced='1';
    const extra=document.createElement('div');extra.className='growth-request-extra';extra.innerHTML='<label>Service address<input name="service_address" maxlength="500" placeholder="Where should the professional come?" autocomplete="street-address"></label><label>Preferred date/time<input name="preferred_at" type="datetime-local"></label><label class="growth-check"><input name="urgent" type="checkbox"> ⚡ I need this urgently</label><button type="button" class="btn outline" id="requestLocation">📍 Use my location</button><span id="requestLocationStatus" class="muted"></span>';
    form.insertBefore(extra,form.querySelector('button[type=submit]')); let coords=null;
    extra.querySelector('#requestLocation').onclick=async()=>{const st=extra.querySelector('#requestLocationStatus');try{const p=await loc()((m)=>st.textContent=m);coords=p;st.textContent='✓ Location selected.'}catch(e){st.textContent=e.message}};
    form.addEventListener('submit',async e=>{
      if(form.dataset.growthSubmit)return; e.preventDefault(); e.stopImmediatePropagation(); form.dataset.growthSubmit='1';
      const status=document.querySelector('#requestStatus');const data=Object.fromEntries(new FormData(form).entries());const b=form.querySelector('button[type=submit]');b.disabled=true;b.textContent='Posting…';
      try{if(!token()){location.href='/login?next=/service-request.html';return}const d=await api('/service-requests',{method:'POST',body:JSON.stringify({category:data.category,city:data.city,state:data.state,description:data.description,budget_naira:data.budget_naira,service_address:data.service_address,preferred_at:data.preferred_at,urgent:data.urgent==='on',latitude:coords?.latitude||null,longitude:coords?.longitude||null})});status.textContent='✓ Request posted. Professionals can now send quotes.';form.reset();setTimeout(()=>location.href='/service-request-details.html?id='+encodeURIComponent(d.request.id),600)}catch(err){status.textContent=err.message;form.dataset.growthSubmit='';b.disabled=false;b.textContent='Post Request'}
    },true);
  }

  function run(){
    const p=page();
    if(['professionals','services','search','businesses'].includes(p))decorateDirectory();
    if(p==='professional')setTimeout(profileTools,800);
    if(p==='dashboard')setTimeout(dashboardGrowth,700);
    if(p==='worker')setTimeout(workerHubGrowth,700);
    if(p==='discover')discoverPage();
    if(p==='service-request')serviceRequestEnhance();
    // If app.js exposes live listing data after loading, capture it through DOM only.
  }
  document.addEventListener('DOMContentLoaded',run);
})();
