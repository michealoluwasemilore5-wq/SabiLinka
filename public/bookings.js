(() => {
  'use strict';
  const token = () => localStorage.getItem('sabilinka_token') || '';
  const $ = (s,r=document) => r.querySelector(s);
  const esc = v => String(v ?? '').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
  async function api(path, opts={}) {
    const headers={'Content-Type':'application/json',...(opts.headers||{})};
    if(token()) headers.Authorization='Bearer '+token();
    const r=await fetch('/api'+path,{...opts,headers});
    const d=await r.json().catch(()=>({}));
    if(!r.ok) throw new Error(d.error||`Request failed (${r.status})`);
    return d;
  }
  function fmtDate(v){ if(!v)return 'Date/time not set'; const d=new Date(v); return Number.isNaN(d.getTime())?String(v):d.toLocaleString('en-NG',{dateStyle:'medium',timeStyle:'short'}); }
  function statusClass(s){ return `booking-status booking-${String(s||'').toLowerCase()}`; }
  async function load(){
    const out=$('#bookingList'); if(!out)return;
    if(!token()){ out.innerHTML='<div class="card"><h2>Login required</h2><p class="muted">Log in to view your bookings.</p><a class="btn primary" href="/login?next=bookings.html">Log in</a></div>'; return; }
    const paymentMessage=new URLSearchParams(location.search).get('payment');
    if(paymentMessage==='success') window.setTimeout(()=>alert('Payment confirmed successfully.'),150);
    out.innerHTML='<div class="card loadingCard"><h3>Loading bookings…</h3><p class="muted">Getting your latest bookings.</p></div>';
    try{
      const [rows,paymentState]=await Promise.all([api('/bookings'),api('/payments/status').catch(()=>({configured:false}))]);
      const paymentsConfigured=Boolean(paymentState?.configured);
      out.innerHTML=rows.length?rows.map(b=>{
        const isWorker=String(b.worker_user_id||'')===String(window.currentUserId||'');
        const canWorker=isWorker && b.status==='requested';
        const canCustomer=!isWorker && b.status==='requested';
        return `<article class="card booking-card">
          <div class="booking-head"><div><span class="tag">${esc(b.category||'Service')}</span><h2>${esc(b.listing_name||'Service booking')}</h2></div><span class="${statusClass(b.status)}">${esc(b.status||'requested')}</span></div>
          <p class="muted">${isWorker?'Customer':'Provider'}: <b>${esc(isWorker?(b.customer_name||'Customer'):(b.worker_name||'Provider'))}</b></p>
          <p>📅 <b>${esc(fmtDate(b.scheduled_at))}</b></p>
          <p>📍 ${esc(b.service_address||'Service address not provided')}</p>
          ${b.notes?`<p>📝 ${esc(b.notes)}</p>`:''}
          ${canWorker?`<div class="booking-actions"><button class="btn primary" data-action="accepted" data-id="${esc(b.id)}">Accept booking</button><button class="btn outline" data-action="rejected" data-id="${esc(b.id)}">Reject</button></div>`:''}
          ${b.status==='accepted'&&isWorker?`<div class="booking-actions"><button class="btn primary" data-action="completed" data-id="${esc(b.id)}">Mark completed</button></div>`:''}
          ${!isWorker&&paymentsConfigured&&b.status==='accepted'&&Number(b.agreed_amount_kobo)>0&&b.payment_status!=='paid'?`<div class="booking-actions"><button class="btn primary" data-pay-booking="${esc(b.id)}">Pay ${esc('₦'+(Number(b.agreed_amount_kobo)/100).toLocaleString('en-NG'))}</button></div>`:''}
          ${!isWorker&&b.payment_status==='paid'?'<p class="muted">✓ Payment confirmed</p>':''}
          ${canCustomer?`<div class="booking-actions"><button class="btn outline" data-action="cancelled" data-id="${esc(b.id)}">Cancel booking</button></div>`:''}
          ${!isWorker && b.status==='completed' && b.listing_id?`<div class="booking-actions"><button class="btn primary" data-review="${esc(b.id)}" data-listing="${esc(b.listing_id)}" data-name="${esc(b.listing_name||'Professional')}">Rate & Review</button></div>`:''}
          ${!['rejected','cancelled'].includes(b.status)?`<div class="booking-actions"><button class="btn outline" data-dispute="${esc(b.id)}">Report a booking problem</button></div>`:''}
        </article>`;
      }).join(''):'<div class="card emptyCard"><h2>No bookings yet</h2><p class="muted">Bookings you make or receive will appear here.</p><a class="btn primary" href="/services">Find a service</a></div>';
      out.querySelectorAll('[data-action]').forEach(btn=>btn.addEventListener('click',async()=>{
        btn.disabled=true; const old=btn.textContent; btn.textContent='Updating…';
        try{ await api(`/bookings/${encodeURIComponent(btn.dataset.id)}/status`,{method:'PATCH',body:JSON.stringify({status:btn.dataset.action})}); load(); }
        catch(e){ btn.disabled=false; btn.textContent=old; alert(e.message); }
      }));
      out.querySelectorAll('[data-pay-booking]').forEach(btn=>btn.addEventListener('click',async()=>{btn.disabled=true;btn.textContent='Preparing payment…';try{const d=await api(`/bookings/${encodeURIComponent(btn.dataset.payBooking)}/payment/initialize`,{method:'POST',body:'{}'});if(d.paid){btn.textContent='✓ Paid';return}if(d.authorization_url){location.href=d.authorization_url;return}throw new Error('Payment link was not returned.')}catch(e){alert(e.message);btn.disabled=false;btn.textContent='Pay booking'}}));
      out.querySelectorAll('[data-dispute]').forEach(btn=>btn.addEventListener('click',()=>openDispute(btn.dataset.dispute)));
      out.querySelectorAll('[data-review]').forEach(btn=>btn.addEventListener('click',()=>openReview(btn.dataset.listing,btn.dataset.id,btn.dataset.name)));
    }catch(e){ out.innerHTML=`<div class="card errorCard"><h2>Could not load bookings</h2><p class="muted">${esc(e.message)}</p><button class="btn primary" id="retryBookings">Retry</button></div>`; $('#retryBookings')?.addEventListener('click',load); }
  }
  function closeReview(){ document.getElementById('reviewModal')?.remove(); document.body.classList.remove('modal-open'); }
  function openReview(listingId,bookingId,name){
    closeReview();
    const modal=document.createElement('div'); modal.id='reviewModal'; modal.className='review-modal';
    modal.innerHTML=`<div class="review-dialog" role="dialog" aria-modal="true" aria-labelledby="reviewTitle">
      <button class="review-close" type="button" aria-label="Close">×</button>
      <span class="tag">Completed job</span><h2 id="reviewTitle">Rate ${esc(name)}</h2>
      <p class="muted">How was your experience?</p>
      <div class="star-picker" role="radiogroup" aria-label="Rating">${[1,2,3,4,5].map(n=>`<button type="button" class="star-choice" data-star="${n}" aria-label="${n} star${n>1?'s':''}">★</button>`).join('')}</div>
      <label class="field"><span>Review (optional)</span><textarea id="reviewBody" maxlength="1000" placeholder="Tell others about your experience…"></textarea></label>
      <p id="reviewStatus" class="muted" aria-live="polite"></p>
      <button id="submitReview" class="btn primary" type="button" disabled>Submit Review</button>
    </div>`;
    document.body.appendChild(modal); document.body.classList.add('modal-open');
    let rating=0;
    const status=modal.querySelector('#reviewStatus');
    modal.querySelectorAll('.star-choice').forEach(star=>star.addEventListener('click',()=>{
      rating=Number(star.dataset.star);
      modal.querySelectorAll('.star-choice').forEach(x=>x.classList.toggle('selected',Number(x.dataset.star)<=rating));
      modal.querySelector('#submitReview').disabled=false; status.textContent=`${rating} out of 5 stars selected.`;
    }));
    modal.querySelector('.review-close').onclick=closeReview;
    modal.addEventListener('click',e=>{if(e.target===modal)closeReview();});
    modal.querySelector('#submitReview').onclick=async()=>{
      const submit=modal.querySelector('#submitReview'); submit.disabled=true; submit.textContent='Submitting…';
      try{ await api(`/listings/${encodeURIComponent(listingId)}/reviews`,{method:'POST',body:JSON.stringify({booking_id:bookingId,rating,body:modal.querySelector('#reviewBody').value})}); status.textContent='Review submitted successfully. Thank you!'; status.className='muted review-success'; setTimeout(()=>{closeReview();load();},700); }
      catch(e){ status.textContent=e.message; status.className='muted review-error'; submit.disabled=false; submit.textContent='Submit Review'; }
    };
  }

  function openDispute(bookingId){
    if(document.querySelector('#disputeModal'))return;
    const modal=document.createElement('div');modal.id='disputeModal';modal.className='review-modal';modal.innerHTML=`<div class="review-dialog"><button class="review-close" type="button">×</button><span class="tag">Trust & Safety</span><h2>Report a booking problem</h2><label class="field"><span>Reason</span><select id="disputeReason"><option>Work not completed</option><option>Service quality issue</option><option>Professional did not show up</option><option>Customer issue</option><option>Payment issue</option><option>Other</option></select></label><label class="field"><span>Details</span><textarea id="disputeDetails" maxlength="1500" rows="5" placeholder="Explain what happened."></textarea></label><p id="disputeStatus" class="muted"></p><button id="submitDispute" class="btn primary">Open dispute</button></div>`;document.body.append(modal);const close=()=>{modal.remove();document.body.classList.remove('modal-open')};document.body.classList.add('modal-open');modal.querySelector('.review-close').onclick=close;modal.querySelector('#submitDispute').onclick=async()=>{const b=modal.querySelector('#submitDispute');b.disabled=true;b.textContent='Submitting…';try{await api(`/bookings/${encodeURIComponent(bookingId)}/disputes`,{method:'POST',body:JSON.stringify({reason:modal.querySelector('#disputeReason').value,details:modal.querySelector('#disputeDetails').value})});modal.querySelector('#disputeStatus').textContent='Dispute opened. SabiLinka support has been notified.';setTimeout(close,1000)}catch(e){modal.querySelector('#disputeStatus').textContent=e.message;b.disabled=false;b.textContent='Open dispute'}};
  }

  async function getAccount(){ try{ const a=await api('/account'); window.currentUserId=a.user?.id||a.id||null; }catch(_){} }
  document.addEventListener('DOMContentLoaded',async()=>{ await getAccount(); load(); });
})();
