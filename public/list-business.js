(() => {
  "use strict";
  const tokenKey="sabilinka_token";
  const $=s=>document.querySelector(s);
  const esc=v=>String(v??"").replace(/[&<>"']/g,m=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[m]));
  const token=()=>localStorage.getItem(tokenKey)||"";
  const status=$("#listingStatus"), form=$("#businessListingForm"), gate=$("#listingGate"), result=$("#promoResult"), button=$("#submitListingButton");

  // Searchable category picker: typing narrows the large category list before selection.
  const categorySearch=$("#businessCategorySearch");
  const categorySelect=$("#businessCategory");
  const categoryEmpty=$("#categoryEmpty");
  const categoryOptions=categorySelect ? Array.from(categorySelect.options).map(option=>({
    value:option.value,
    label:(option.textContent||option.value||"").trim()
  })) : [];

  function filterCategories(query=""){
    if(!categorySelect) return;
    const q=query.trim().toLowerCase();
    const current=categorySelect.value;
    const matches=categoryOptions.filter((item,index)=>index===0 || !q || item.label.toLowerCase().includes(q));
    categorySelect.replaceChildren(...matches.map(item=>{
      const option=document.createElement("option");
      option.value=item.value;
      option.textContent=item.label;
      return option;
    }));
    if(current && matches.some(item=>item.value===current)){
      categorySelect.value=current;
    }else if(q){
      const exact=categoryOptions.find((item,index)=>index>0 && item.label.toLowerCase()===q);
      if(exact) categorySelect.value=exact.value;
      else categorySelect.value="";
    }else{
      categorySelect.value="";
    }
    if(categoryEmpty) categoryEmpty.hidden=matches.length>1 || !q;
  }

  categorySearch?.addEventListener("input",()=>filterCategories(categorySearch.value));
  categorySelect?.addEventListener("change",()=>{
    const selected=categorySelect.options[categorySelect.selectedIndex];
    if(selected?.value && categorySearch) categorySearch.value=selected.textContent.trim();
  });
  filterCategories();

  async function api(path,opts={}){
    const headers={"Content-Type":"application/json",...(opts.headers||{})};
    if(token())headers.Authorization="Bearer "+token();
    const requestPath=String(path||"").startsWith("/")?String(path):`/${path}`;
    const r=await fetch(`/api${requestPath}`,{...opts,headers});
    const d=await r.json().catch(()=>({}));
    if(!r.ok){
      const error=new Error(d.error||d.message||`Request failed (${r.status})`);
      error.status=r.status;
      throw error;
    }
    return d;
  }

  async function directCompress(file){
    // Memory-safe fallback: downsample during decode before creating a canvas.
    // This prevents large Android camera/gallery images from exhausting the
    // browser process while preparing a 320px work-photo thumbnail.
    let bitmap=null, canvas=null;
    try{
      if("createImageBitmap" in window){
        bitmap=await createImageBitmap(file,{resizeWidth:900,resizeHeight:900,imageOrientation:"from-image",resizeQuality:"high"});
        const w=bitmap.width,h=bitmap.height;
        if(w*h>810000)throw new Error("This photo is too large for this phone browser. Please choose a smaller photo or take a new photo with the camera.");
        canvas=document.createElement("canvas");canvas.width=w;canvas.height=h;
        const c=canvas.getContext("2d",{alpha:false});
        if(!c)throw new Error("Your browser could not prepare this photo.");
        c.imageSmoothingEnabled=true;c.imageSmoothingQuality="high";
        c.drawImage(bitmap,0,0,w,h);bitmap.close?.();bitmap=null;
        const square=document.createElement("canvas");square.width=320;square.height=320;
        const ctx=square.getContext("2d",{alpha:false});
        const scale2=Math.max(320/w,320/h),dw=w*scale2,dh=h*scale2;
        ctx.fillStyle="#fff";ctx.fillRect(0,0,320,320);ctx.drawImage(canvas,(320-dw)/2,(320-dh)/2,dw,dh);
        let quality=.82,data=square.toDataURL("image/jpeg",quality);
        while(data.length>220000&&quality>.35){quality-=.05;data=square.toDataURL("image/jpeg",quality);}
        if(data.length>220000)throw new Error("The photo is too large. Please choose another photo.");
        return data;
      }
      if(Number(file.size||0)>6*1024*1024)throw new Error("This photo is too large for this phone browser. Please choose a smaller photo or take a new photo with the camera.");
      const url=URL.createObjectURL(file);
      try{
        const img=new Image();img.decoding="async";
        await new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=()=>reject(new Error("Could not read the selected photo."));img.src=url;});
        const size=320;canvas=document.createElement("canvas");canvas.width=size;canvas.height=size;
        const ctx=canvas.getContext("2d",{alpha:false});const scale=Math.max(size/img.naturalWidth,size/img.naturalHeight),w=img.naturalWidth*scale,h=img.naturalHeight*scale;
        ctx.fillStyle="#fff";ctx.fillRect(0,0,size,size);ctx.drawImage(img,(size-w)/2,(size-h)/2,w,h);
        let quality=.82,data=canvas.toDataURL("image/jpeg",quality);while(data.length>220000&&quality>.35){quality-=.05;data=canvas.toDataURL("image/jpeg",quality);}
        if(data.length>220000)throw new Error("The photo is too large. Please choose another photo.");return data;
      }finally{URL.revokeObjectURL(url);}
    }finally{bitmap?.close?.();if(canvas){canvas.width=1;canvas.height=1;}}
  }

  async function compress(file){
    if(!file || !String(file.type||"").startsWith("image/"))
      throw new Error("Please choose an image of your work.");
    try{
      if(window.SabiLinkaCropper){
        const data=await window.SabiLinkaCropper.open(file,{shape:'square',title:'Crop work photo',maxChars:220000});
        if(data)return data;
        return null;
      }
    }catch(e){
      // Fall back instead of making the work-photo field unusable on a
      // browser/device whose gallery image cannot be handled by the editor.
      console.warn("Photo editor fallback:",e);
    }
    return directCompress(file);
  }

  const fileInput=$("#portfolioImages"), preview=$("#portfolioPreview");
  fileInput?.addEventListener("change",async()=>{
    const files=[...(fileInput.files||[])].slice(0,3);
    preview.innerHTML="";fileInput._portfolioData=[];
    if(files.length<1||files.length>3){status.textContent="Please choose 1 to 3 photos of your work.";return;}
    try{
      for(let i=0;i<files.length;i++){
        status.textContent=`Crop work photo ${i+1} of ${files.length}…`;
        const cropped=await compress(files[i]);
        if(!cropped)throw new Error("Photo cropping was cancelled. Please select the work photos again.");
        fileInput._portfolioData.push(cropped);
        preview.innerHTML+=`<div><img src="${cropped}" alt="Work photo ${i+1}"><small>Work photo ${i+1}</small></div>`;
      }
      status.textContent=`${fileInput._portfolioData.length} work photo${fileInput._portfolioData.length===1?"":"s"} cropped and ready.`;
    }catch(e){fileInput.value="";fileInput._portfolioData=[];preview.innerHTML="";status.textContent=e.message;}
  });

  function showResult(message,link){
    result.hidden=false;
    result.innerHTML=`<span class="tag">Listing submitted</span><h2>Welcome to SabiLinka 🎉</h2><p class="muted">${esc(message)}</p>${link?`<div class="share-business-box"><strong>Your business link</strong><input readonly value="${esc(location.origin+link)}" id="shareBusinessLink"><div><button class="btn primary" id="copyBusinessLink" type="button">Copy link</button></div><small class="muted">The link becomes publicly viewable after SabiLinka approves the listing.</small></div>`:""}<p class="muted"><small>Your business becomes publicly searchable after SabiLinka approval. The listing remains active for 2 months during the launch period. Renewal options will be announced after the promotion.</small></p>`;
    $("#copyBusinessLink")?.addEventListener("click",async()=>{try{await navigator.clipboard.writeText($("#shareBusinessLink").value);$("#copyBusinessLink").textContent="Copied ✓";}catch{$("#shareBusinessLink").select();document.execCommand("copy");}});
  }

  const params=new URLSearchParams(location.search);
  const businessPath=params.get("business");
  if(params.get("promo")==="launch") showResult("Your free launch listing was submitted. Save your business link and share it after approval. Your listing is active for 2 months.",businessPath);

  async function init(){
    if(!token()){gate.hidden=false;return;}
    try{
      const d=await api("auth/me");
      form.hidden=false;
      const email=$("#businessEmail");
      if(email)email.value=d.user.email||"";
      const referralInput=$("#referralCode");
      const savedReferral=localStorage.getItem("sabilinka_referral_code");
      const urlReferral=new URLSearchParams(location.search).get("ref");
      if(referralInput && (urlReferral || savedReferral)) {
        referralInput.value=(urlReferral || savedReferral).trim().toUpperCase();
      }
    }catch(error){
      // Do not destroy a valid login session because of a temporary/network error.
      // Only clear the token when the API explicitly rejects it as unauthorized.
      if(error?.status===401) localStorage.removeItem(tokenKey);
      gate.hidden=false;
      status.textContent=error?.status===401
        ? "Your login session has expired. Please log in again."
        : "We could not verify your login right now. Please refresh and try again.";
    }
  }

  form?.addEventListener("submit",async e=>{
    e.preventDefault();
    const photos=Array.isArray(fileInput?._portfolioData)?fileInput._portfolioData:[];
    if(photos.length<1){status.textContent="You must add at least one photo of your work before listing your business.";return;}
    if(photos.length>3){status.textContent="You can upload a maximum of 3 photos.";return;}
    const data=Object.fromEntries(new FormData(form).entries());
    // The backend expects the processed data-URI images, not the raw FileList.
    // Keep this assignment explicit so the browser file input name never
    // overrides or replaces the processed payload.
    data.portfolio_images=photos;
    button.disabled=true;button.textContent="Submitting free listing…";status.textContent="";
    try{
      const d=await api("listing/free-launch",{method:"POST",body:JSON.stringify(data)}); if(d.free){location.href=d.redirect_url;return;} throw new Error(d.error||"Could not submit your free listing.");
    }catch(err){status.textContent=err.message;button.disabled=false;button.textContent="List My Business FREE";}
  });

  init();
})();
