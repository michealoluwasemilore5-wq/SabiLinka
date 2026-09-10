(() => {
  'use strict';
  const API = '/api';
  const TOKEN_KEY = 'sabilinka_token';
  let clientId = '';
  let next = '/dashboard';
  const $ = (s,r=document) => r.querySelector(s);

  async function getConfig(){
    try { const r=await fetch(`${API}/auth/google/config`,{cache:'no-store'}); if(!r.ok)return null; return await r.json(); } catch(_){ return null; }
  }
  function setLoading(btn,on){
    if(!btn)return;
    btn.classList.toggle('is-loading',!!on); btn.disabled=!!on;
    btn.setAttribute('aria-busy',on?'true':'false');
    const label=btn.querySelector('.google-btn-label');
    if(label)label.textContent=on?'Connecting to Google…':'Continue with Google';
  }
  function strongPassword(v){ return typeof v==='string' && v.length>=8 && v.length<=128 && /[A-Za-z]/.test(v) && /\d/.test(v); }

  function getSignupContext(){
    const form=$('#signupForm');
    if(!form)return {role:'customer',phone:''};
    const role=form.querySelector('[name="account_role"], [name="role"]')?.value || 'customer';
    const phone=form.querySelector('[name="phone"]')?.value || '';
    return {role:role==='worker'?'worker':'customer',phone:String(phone).trim()};
  }

  function openGooglePasswordStep(btn, credential, profile){
    document.getElementById('googlePasswordDialog')?.remove();
    const dialog=document.createElement('div');
    dialog.id='googlePasswordDialog';
    dialog.innerHTML=`<div class="google-password-backdrop" data-google-close></div>
      <section class="google-password-card" role="dialog" aria-modal="true" aria-labelledby="googlePasswordTitle">
        <button type="button" class="google-password-close" aria-label="Close" data-google-close>×</button>
        <h2 id="googlePasswordTitle">Create your SabiLinka password</h2>
        <p class="muted">Google verified your email. For your SabiLinka account, create a password you can also use to log in later.</p>
        <p class="google-account-email"><strong>${escapeHtml(profile?.email||'')}</strong></p>
        <form id="googlePasswordForm" novalidate>
          <div class="field"><label for="googleSignupPassword">Password</label><input id="googleSignupPassword" name="password" type="password" autocomplete="new-password" required minlength="8" aria-describedby="googlePasswordHint"><small id="googlePasswordHint" class="muted">At least 8 characters, including a letter and a number.</small></div>
          <div class="field"><label for="googleSignupPassword2">Confirm password</label><input id="googleSignupPassword2" name="password2" type="password" autocomplete="new-password" required></div>
          <p id="googlePasswordError" class="form-error" role="alert" aria-live="polite"></p>
          <button class="btn primary" type="submit" style="width:100%">Create account</button>
        </form>
      </section>`;
    const style=document.createElement('style'); style.id='google-password-style';
    style.textContent=`#googlePasswordDialog{position:fixed;inset:0;z-index:99999}.google-password-backdrop{position:absolute;inset:0;background:rgba(0,0,0,.55)}.google-password-card{position:relative;z-index:1;width:min(92vw,460px);max-height:90vh;overflow:auto;margin:5vh auto;background:#fff;border-radius:20px;padding:26px;box-shadow:0 20px 60px rgba(0,0,0,.25)}.google-password-close{position:absolute;right:12px;top:8px;border:0;background:transparent;font-size:30px;cursor:pointer;color:#555}.google-account-email{padding:10px 12px;background:#f2f8f5;border-radius:10px;overflow-wrap:anywhere}.form-error{color:#b42318;min-height:20px;font-weight:600}`;
    document.head.appendChild(style); document.body.appendChild(dialog);
    const close=()=>{dialog.remove();setLoading(btn,false);};
    dialog.querySelectorAll('[data-google-close]').forEach(x=>x.addEventListener('click',close));
    const form=$('#googlePasswordForm',dialog), password=$('#googleSignupPassword',dialog), confirm=$('#googleSignupPassword2',dialog), error=$('#googlePasswordError',dialog);
    form.addEventListener('submit',async e=>{
      e.preventDefault(); error.textContent='';
      if(!strongPassword(password.value)){error.textContent='Use at least 8 characters with a letter and a number.';password.focus();return;}
      if(password.value!==confirm.value){error.textContent='The passwords do not match.';confirm.focus();return;}
      const submit=form.querySelector('button[type="submit"]'); submit.disabled=true; submit.textContent='Creating account…';
      try{
        const ctx=getSignupContext();
        const res=await fetch(`${API}/auth/google`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({credential,password:password.value,mode:'signup',account_role:ctx.role,phone:ctx.phone})});
        const data=await res.json().catch(()=>({}));
        if(!res.ok)throw new Error(data.error||'Google account creation failed.');
        if(!data.token)throw new Error('Your account could not be created. Please try again.');
        localStorage.setItem(TOKEN_KEY,data.token); dialog.remove(); toast('Account created successfully'); location.href=next;
      }catch(err){error.textContent=err.message||'Could not create your account.';submit.disabled=false;submit.textContent='Create account';}
    });
    setTimeout(()=>password.focus(),50);
  }

  const escapeHtml=v=>String(v??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));

  async function handleCredential(response){
    const btn=$('.google-auth-btn'); setLoading(btn,true);
    const isSignup=location.pathname.toLowerCase().endsWith('/signup.html') || location.pathname.toLowerCase().endsWith('/signup');
    try{
      if(isSignup){
        const res=await fetch(`${API}/auth/google`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({credential:response.credential,mode:'signup'})});
        const data=await res.json().catch(()=>({}));
        if(!res.ok)throw new Error(data.error||'Google sign-up could not be completed.');
        if(data.needs_password){ openGooglePasswordStep(btn,response.credential,data.google_profile||{}); return; }
        if(!data.token)throw new Error('Google sign-up could not be completed.');
        localStorage.setItem(TOKEN_KEY,data.token); toast('Account created successfully'); location.href=next; return;
      }
      const res=await fetch(`${API}/auth/google`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({credential:response.credential,mode:'login'})});
      const data=await res.json().catch(()=>({}));
      if(!res.ok)throw new Error(data.error||'Google sign-in could not be completed.');
      localStorage.setItem(TOKEN_KEY,data.token); toast('Welcome to SabiLinka'); location.href=next;
    }catch(e){toast(e.message||'Google sign-in failed.','error');setLoading(btn,false);}
  }
  function showGooglePrompt(btn){
    if(!window.google?.accounts?.id){toast('Google sign-in is still loading. Please try again.','error');return;}
    setLoading(btn,true);
    window.google.accounts.id.prompt(notification=>{ if(!notification.isDisplayed?.())setLoading(btn,false); else setTimeout(()=>setLoading(btn,false),450); });
  }
  function render(){
    if(!clientId||!window.google?.accounts?.id)return;
    window.google.accounts.id.initialize({client_id:clientId,callback:handleCredential,auto_select:false,cancel_on_tap_outside:true});
    document.querySelectorAll('.google-auth-btn').forEach(btn=>{if(btn.dataset.googleRendered)return;btn.dataset.googleRendered='1';btn.addEventListener('click',()=>showGooglePrompt(btn));});
  }
  async function init(){
    const q=new URLSearchParams(location.search); next=q.get('next')||q.get('redirect')||'/dashboard';
    const cfg=await getConfig(); if(!cfg?.client_id)return; clientId=cfg.client_id;
    const script=document.createElement('script');script.src='https://accounts.google.com/gsi/client';script.async=true;script.defer=true;script.onload=render;document.head.appendChild(script);
  }
  init();
})();
