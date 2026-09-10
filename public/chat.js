(function(){
  "use strict";
  const TOKEN_KEY='sabilinka_token';
  const token=()=>localStorage.getItem(TOKEN_KEY)||'';
  const api=async (path,opts={})=>{
    const headers={...(opts.headers||{})};
    if(!(opts.body instanceof FormData)) headers['Content-Type']='application/json';
    if(token()) headers.Authorization='Bearer '+token();
    const res=await fetch('/api/'+path,{...opts,headers});
    const data=await res.json().catch(()=>({}));
    if(!res.ok) throw new Error(data.error||'Something went wrong.');
    return data;
  };
  const esc=s=>String(s??'').replace(/[&<>'"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[c]));
  const qs=new URLSearchParams(location.search);
  let conversationId=qs.get('conversation');
  let pollTimer=null;
  let lastSignature='';
  let editingId=null;
  let selectedFile=null;
  const currentUserId=(()=>{try{const p=token().split('.')[1];return p?JSON.parse(atob(p.replace(/-/g,'+').replace(/_/g,'/'))).id:null}catch(e){return null}})();

  function requireLogin(){if(!token()){location.href='login.html?next='+encodeURIComponent(location.href);return false;}return true;}
  function formatTime(v){const d=new Date(v);return isNaN(d)?'':d.toLocaleTimeString('en-NG',{hour:'numeric',minute:'2-digit'});}
  function formatDate(v){const d=new Date(v);return isNaN(d)?'':d.toLocaleDateString('en-NG',{day:'numeric',month:'short',year:'numeric'});}
  function fileSize(n){if(!n)return '';if(n<1024)return n+' B';if(n<1048576)return (n/1024).toFixed(1)+' KB';return (n/1048576).toFixed(1)+' MB';}
  function isMine(m){return String(m.sender_user_id)===String(currentUserId||'');}
  function tickMarkup(m){if(!isMine(m))return '';if(m.read_at)return '<span class="wa-ticks seen" title="Seen">✓✓</span>';if(m.delivered_at)return '<span class="wa-ticks" title="Received">✓✓</span>';return '<span class="wa-ticks" title="Sent">✓</span>';}
  function renderAttachment(m){if(!m.attachment_name)return '';return `<button class="chat-file-card" type="button" data-download-id="${esc(m.id)}"><span class="chat-file-icon">📄</span><span><strong>${esc(m.attachment_name)}</strong><small>${esc(m.attachment_mime||'Document')} · ${esc(fileSize(m.attachment_size))}</small></span><span class="chat-download">↓</span></button>`;}
  function renderMessage(m){
    const mine=isMine(m); const edited=m.edited_at?'<span class="wa-edited">edited</span>':'';
    return `<div class="wa-row ${mine?'mine':''}" data-message-id="${esc(m.id)}"><div class="wa-bubble">${renderAttachment(m)}${m.body?`<div class="wa-body">${esc(m.body).replace(/\n/g,'<br>')}</div>`:''}<div class="wa-meta"><time>${formatTime(m.created_at)}</time>${edited}${tickMarkup(m)}${mine?`<button class="wa-message-menu" type="button" aria-label="Message options" data-menu-id="${esc(m.id)}">⋮</button>`:''}</div></div></div>`;
  }
  async function loadConversations(){
    const list=document.querySelector('#chatList'); if(!list)return [];
    try{
      const rows=await api('chat/conversations');
      if(!rows.length){list.innerHTML='<div class="chat-empty-list"><div class="chat-empty-icon">💬</div><h3>No chats yet</h3><p>Open a professional or business profile and tap Chat to start a conversation.</p></div>';return rows;}
      list.innerHTML=rows.map(c=>`<button class="chat-list-item ${String(c.id)===String(conversationId)?'active':''}" data-id="${esc(c.id)}"><span class="chat-avatar">${esc((c.other_name||'?').slice(0,1).toUpperCase())}</span><span class="chat-list-copy"><strong>${esc(c.other_name||'SabiLinka user')}</strong><small>${esc(c.listing_name||'Service')} · ${esc(c.role==='worker'?'Customer':'Provider')}</small><em>${esc(c.last_message||formatDate(c.created_at))}</em></span></button>`).join('');
      list.querySelectorAll('.chat-list-item').forEach(b=>b.addEventListener('click',()=>{location.href='chat.html?conversation='+encodeURIComponent(b.dataset.id)}));
      return rows;
    }catch(e){list.innerHTML=`<div class="chat-empty-list"><h3>Could not load chats</h3><p>${esc(e.message)}</p></div>`;return [];}
  }
  async function markRead(){if(!conversationId)return;try{await api('chat/conversations/'+encodeURIComponent(conversationId)+'/read',{method:'POST',body:JSON.stringify({})});}catch(_){} }
  async function loadConversation(id,silent=false){
    const shell=document.querySelector('#chatWindow');if(!shell)return;
    try{
      const data=await api('chat/conversations/'+encodeURIComponent(id)+'/messages');
      const c=data.conversation||{}, rows=data.messages||[];
      document.querySelector('#chatTitle').textContent=c.other_name||c.listing_name||'SabiLinka Chat';
      const avatar=document.querySelector('#chatAvatar');if(avatar)avatar.textContent=(c.other_name||c.listing_name||'S').slice(0,1).toUpperCase();
      document.querySelector('#chatSubtitle').textContent=c.listing_name||'Service conversation';
      const address=document.querySelector('#chatAddress');if(address)address.textContent=c.service_address?`📍 ${c.service_address}`:'Service address not set';
      const list=document.querySelector('#chatMessages');
      const signature=rows.map(m=>[m.id,m.body,m.created_at,m.delivered_at,m.read_at,m.edited_at,m.attachment_name].join('|')).join('~');
      if(!silent||signature!==lastSignature){list.innerHTML=rows.map(renderMessage).join('')||'<div class="chat-no-messages">Start the conversation below.</div>';requestAnimationFrame(()=>{list.scrollTop=list.scrollHeight;});lastSignature=signature;}
      shell.classList.add('ready');
      // Mark after rendering. The next poll will show the sender's ticks in blue.
      await markRead();
    }catch(e){shell.classList.add('ready');document.querySelector('#chatMessages').innerHTML=`<div class="chat-error">${esc(e.message)}</div>`;}
  }
  function resetComposer(){
    const input=document.querySelector('#chatInput'), preview=document.querySelector('#chatAttachmentPreview'), file=document.querySelector('#chatDocument');
    if(input){input.value='';input.style.height='44px';}
    selectedFile=null;if(file)file.value='';if(preview){preview.hidden=true;preview.innerHTML='';}
    editingId=null;const send=document.querySelector('#sendChat');if(send)send.innerHTML='<span>➤</span>';
  }
  async function sendMessage(){
    const input=document.querySelector('#chatInput'),btn=document.querySelector('#sendChat');
    const body=(input?.value||'').trim();
    if(editingId){
      if(!body){alert('Edited message cannot be empty.');return;}
      btn.disabled=true;try{await api('chat/messages/'+encodeURIComponent(editingId),{method:'PUT',body:JSON.stringify({body})});resetComposer();await loadConversation(conversationId);}catch(e){alert(e.message);}finally{btn.disabled=false;return;}
    }
    if(!body&&!selectedFile)return;
    btn.disabled=true;
    try{
      const fd=new FormData();fd.append('body',body);if(selectedFile)fd.append('document',selectedFile,selectedFile.name);
      await api('chat/conversations/'+encodeURIComponent(conversationId)+'/messages',{method:'POST',body:fd});
      resetComposer();await loadConversation(conversationId);
    }catch(e){alert(e.message);}finally{btn.disabled=false;input?.focus();}
  }
  function beginEdit(id){
    const row=document.querySelector(`[data-message-id="${CSS.escape(id)}"]`),input=document.querySelector('#chatInput');
    if(!row||!input)return;
    const body=row.querySelector('.wa-body')?.innerText||'';if(!body){alert('This document-only message has no text to edit.');return;}
    editingId=id;input.value=body;input.focus();input.style.height='auto';input.style.height=Math.min(input.scrollHeight,120)+'px';document.querySelector('#sendChat').innerHTML='<span>✓</span>';
  }
  async function downloadAttachment(id){
    try{const res=await fetch('/api/chat/messages/'+encodeURIComponent(id)+'/attachment',{headers:{Authorization:'Bearer '+token()}});if(!res.ok){const d=await res.json().catch(()=>({}));throw new Error(d.error||'Could not download document.');}const blob=await res.blob();const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='document';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch(e){alert(e.message);}
  }
  async function init(){
    if(!requireLogin())return;
    const rows=await loadConversations();
    if(conversationId)document.querySelector('.chat-app')?.classList.add('conversation-open');
    if(!conversationId&&rows[0]){conversationId=rows[0].id;history.replaceState(null,'','chat.html?conversation='+encodeURIComponent(conversationId));}
    if(!conversationId)return;
    await loadConversation(conversationId);
    const input=document.querySelector('#chatInput');
    document.querySelector('#sendChat')?.addEventListener('click',sendMessage);
    input?.addEventListener('input',()=>{input.style.height='auto';input.style.height=Math.min(input.scrollHeight,120)+'px';});
    input?.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();sendMessage();}});
    const file=document.querySelector('#chatDocument'),attach=document.querySelector('#attachChat'),preview=document.querySelector('#chatAttachmentPreview');
    attach?.addEventListener('click',()=>file?.click());
    file?.addEventListener('change',()=>{selectedFile=file.files?.[0]||null;if(preview){preview.hidden=!selectedFile;preview.innerHTML=selectedFile?`<span>📎 ${esc(selectedFile.name)} · ${esc(fileSize(selectedFile.size))}</span><button type="button" id="removeAttachment" aria-label="Remove attachment">×</button>`:'';document.querySelector('#removeAttachment')?.addEventListener('click',()=>{selectedFile=null;file.value='';preview.hidden=true;preview.innerHTML='';});}});
    document.querySelector('#chatMessages')?.addEventListener('click',e=>{const f=e.target.closest('[data-download-id]');if(f)downloadAttachment(f.dataset.downloadId);});
    document.querySelector('#backToChats')?.addEventListener('click',()=>{document.querySelector('.chat-app')?.classList.remove('conversation-open');});
    let chatTick=0;pollTimer=setInterval(()=>{loadConversation(conversationId,true);chatTick++;if(chatTick%3===0)loadConversations();},5000);
  }
  window.addEventListener('beforeunload',()=>{if(pollTimer)clearInterval(pollTimer);});
  init();
})();