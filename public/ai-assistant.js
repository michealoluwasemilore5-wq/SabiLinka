(function(){
  const KEY='sabilinka_ai_history_v1';
  const esc=s=>String(s??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
  const path=location.pathname||'/';
  const suggestions=[
    ['🔎 Find a professional','Help me find the right professional for my problem.'],
    ['🛠️ Post a job','How do I post a service request and receive quotes?'],
    ['🏪 List my business','Help me list my business on SabiLinka.'],
    ['⚠️ Something is not working','Check what I should do if a SabiLinka feature is not working.']
  ];
  function getToken(){try{return localStorage.getItem('sabilinka_token')||localStorage.getItem('token')||''}catch{return ''}}
  function history(){try{return JSON.parse(localStorage.getItem(KEY)||'[]').slice(-12)}catch{return []}}
  function save(h){try{localStorage.setItem(KEY,JSON.stringify(h.slice(-12)))}catch{}}
  async function api(url,opts={}){
    const headers={'Content-Type':'application/json',...(opts.headers||{})}; const t=getToken(); if(t) headers.Authorization='Bearer '+t;
    const r=await fetch(url,{...opts,headers}); let d={}; try{d=await r.json()}catch{}
    if(!r.ok) throw new Error(d.error||'The AI assistant is temporarily unavailable.'); return d;
  }
  function actionsFor(text){
    const t=String(text).toLowerCase(); const a=[];
    if(/find|professional|worker|service provider|plumber|electrician|mechanic/.test(t))a.push(['/services','Find a service']);
    if(/post|job|request|quote/.test(t))a.push(['/service-request','Post a job']);
    if(/business|listing|list my/.test(t))a.push(['/list-business','List a business']);
    if(/dashboard|account|profile/.test(t))a.push(['/dashboard','Open dashboard']);
    if(/support|customer care|contact/.test(t))a.push(['/contact','Contact support']);
    if(/trust|safety|report|scam/.test(t))a.push(['/security-center','Trust & Safety']);
    return [...new Map(a.map(x=>[x[0],x])).values()].slice(0,4);
  }
  const routeNames={
    '/services.html':'Services page','services.html':'Services page',
    '/service-request.html':'Service Request page','service-request.html':'Service Request page',
    '/list-business.html':'List Your Business page','list-business.html':'List Your Business page',
    '/dashboard.html':'Dashboard','dashboard.html':'Dashboard',
    '/contact.html':'Contact Support page','contact.html':'Contact Support page',
    '/security-center.html':'Trust & Safety page','security-center.html':'Trust & Safety page'
  };
  function cleanReply(text){
    let out=String(text??'');
    out=out.replace(/\[([^\]]+)\]\((?:https?:\/\/[^\s)]+)?\/?(?:services|service-request|list-business|dashboard|security-center|contact)(?:\.html)?\)/gi,'$1');
    const replacements=[
      [/https?:\/\/[^\s)]+\/services(?:\.html)?/gi,'Services page'],
      [/https?:\/\/[^\s)]+\/service-request(?:\.html)?/gi,'Service Request page'],
      [/https?:\/\/[^\s)]+\/list-business(?:\.html)?/gi,'List Your Business page'],
      [/https?:\/\/[^\s)]+\/dashboard(?:\.html)?/gi,'Dashboard'],
      [/https?:\/\/[^\s)]+\/security-center(?:\.html)?/gi,'Trust & Safety page'],
      [/https?:\/\/[^\s)]+\/contact(?:\.html)?/gi,'Contact Support page'],
      [/\/?services\.html/gi,'Services page'],
      [/\/?service-request\.html/gi,'Service Request page'],
      [/\/?list-business\.html/gi,'List Your Business page'],
      [/\/?dashboard\.html/gi,'Dashboard'],
      [/\/?security-center\.html/gi,'Trust & Safety page'],
      [/\/?contact\.html/gi,'Contact Support page']
    ];
    replacements.forEach(([re,label])=>{out=out.replace(re,label)});
    return out.replace(/\s{2,}/g,' ').replace(/\s+([,.;!?])/g,'$1').trim();
  }

  function renderMessage(role,text){
    const wrap=document.createElement('div'); wrap.className='sabi-ai-msg '+role;
    wrap.innerHTML='<div class="sabi-ai-avatar">'+(role==='user'?'You':'AI')+'</div><div class="sabi-ai-bubble">'+esc(text).replace(/\n/g,'<br>')+'</div>';
    return wrap;
  }
  async function refreshQuota(ui){
    const t=getToken();
    if(!t){ ui.quota.textContent='Log in to use SabiLinka AI. Daily limit: 20 chats.'; return; }
    try{
      const d=await api('/api/ai/usage');
      ui.quota.textContent=`Daily AI chats: ${d.remaining} remaining of ${d.limit}. Resets at midnight Nigeria time.`;
      ui.quota.dataset.remaining=String(d.remaining);
    }catch(e){ ui.quota.textContent='Daily AI chat limit: 20 chats. Sign in to view your remaining chats.'; }
  }
  async function send(text,ui){
    text=String(text||'').trim(); if(!text)return;
    if(!getToken()){
      ui.messages.appendChild(renderMessage('assistant','Please log in to your SabiLinka account before using SabiLinka AI. Your daily AI limit is tied to your account.'));
      return;
    }
    ui.messages.appendChild(renderMessage('user',text)); ui.input.value=''; ui.send.disabled=true;
    const h=history(); h.push({role:'user',content:text}); save(h);
    const typing=renderMessage('assistant','Thinking…'); ui.messages.appendChild(typing); ui.messages.scrollTop=ui.messages.scrollHeight;
    try{
      let health={}; try{health=await api('/api/health')}catch{}
      const d=await api('/api/ai/chat',{method:'POST',body:JSON.stringify({message:text,history:h.slice(-10),page:path,health,account:!!getToken()})});
      typing.remove(); ui.messages.appendChild(renderMessage('assistant',cleanReply(d.reply||'I could not generate a response right now.')));
      if(Number.isFinite(Number(d.aiRemaining))) ui.quota.textContent=`Daily AI chats: ${d.aiRemaining} remaining of ${d.aiLimit}. Resets at midnight Nigeria time.`;
      (d.actions||actionsFor(cleanReply(d.reply||text))).forEach(x=>{const b=document.createElement('a');b.className='sabi-ai-action';b.href=x[0];b.textContent=x[1];ui.messages.appendChild(b)});
      h.push({role:'assistant',content:cleanReply(d.reply||'')}); save(h);
    }catch(e){typing.remove();ui.messages.appendChild(renderMessage('assistant',e.message||'Please try again.'));}
    finally{ui.send.disabled=false;ui.input.focus();ui.messages.scrollTop=ui.messages.scrollHeight;}
  }
  function build(){
    const style=document.createElement('link'); style.rel='stylesheet'; style.href='./ai-assistant.css?v=20260905-f2'; document.head.appendChild(style);
    const root=document.createElement('div'); root.id='sabiAiRoot'; root.innerHTML=`<button id="sabiAiFab" class="sabi-ai-fab" aria-label="Open SabiLinka AI assistant"><span>✦</span><b>Ask SabiLinka AI</b></button><section id="sabiAiPanel" class="sabi-ai-panel" aria-label="SabiLinka AI assistant" aria-hidden="true"><header><div><strong>SabiLinka AI</strong><small>Customer care + smart website assistant</small></div><button id="sabiAiClose" aria-label="Close AI assistant">×</button></header><div class="sabi-ai-note">Ask about SabiLinka, find a service, list a business, post a job, understand an error, or get help using the website.</div><div id="sabiAiQuota" class="sabi-ai-note" style="margin-top:0;font-size:12px"></div><div id="sabiAiMessages" class="sabi-ai-messages"></div><div class="sabi-ai-suggestions">${suggestions.map(s=>`<button type="button" data-ai-q="${esc(s[1])}">${esc(s[0])}</button>`).join('')}</div><form id="sabiAiForm" class="sabi-ai-form"><input id="sabiAiInput" autocomplete="off" maxlength="2000" placeholder="Ask anything about SabiLinka…" aria-label="Ask SabiLinka AI"><button type="submit" aria-label="Send">➤</button></form><small class="sabi-ai-disclaimer">AI can make mistakes. It cannot see private account data unless the website explicitly provides it, and sensitive actions require your confirmation.</small></section>`;
    document.body.appendChild(root);
    const ui={root,panel:root.querySelector('#sabiAiPanel'),messages:root.querySelector('#sabiAiMessages'),input:root.querySelector('#sabiAiInput'),send:root.querySelector('#sabiAiForm button'),quota:root.querySelector('#sabiAiQuota')};
    const open=()=>{ui.panel.classList.add('open');ui.panel.setAttribute('aria-hidden','false');refreshQuota(ui);ui.input.focus(); if(!ui.messages.children.length){ui.messages.appendChild(renderMessage('assistant','Hi! I’m SabiLinka AI. Tell me what you need help with, including what is not working, and I’ll guide you step by step.'));}};
    root.querySelector('#sabiAiFab').onclick=open; root.querySelector('#sabiAiClose').onclick=()=>{ui.panel.classList.remove('open');ui.panel.setAttribute('aria-hidden','true')};
    root.querySelector('#sabiAiForm').onsubmit=e=>{e.preventDefault();send(ui.input.value,ui)};
    root.querySelectorAll('[data-ai-q]').forEach(b=>b.onclick=()=>send(b.dataset.aiQ,ui));
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',build);else build();
})();
