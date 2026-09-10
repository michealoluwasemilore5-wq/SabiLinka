
(() => {
  "use strict";
  const API="/api";
  const TOKEN_KEY="sabilinka_token";
  const $=(s,r=document)=>r.querySelector(s);
  const $$=(s,r=document)=>[...r.querySelectorAll(s)];
  const token=()=>localStorage.getItem(TOKEN_KEY)||"";
  function toast(message,type="success"){
    if(window.slToast) return window.slToast(message,type);
    let t=$(".toast"); if(!t){t=document.createElement("div");t.className="toast";document.body.appendChild(t)}
    t.textContent=message;t.classList.add("show");setTimeout(()=>t.classList.remove("show"),2800);
  }
  window.toast=toast;
  // Photo upload helper: the editor is preferred, but profile/discover uploads must
  // still work if a deferred script is late or a mobile browser cannot run the editor.
  async function preparePhotoForUpload(file, options={}){
    if(!file || !/^image\/(jpeg|png|webp)$/.test(file.type||'')) throw new Error('Use JPG, PNG or WebP images only.');
    if(window.SabiLinkaCropper?.open){
      try{
        return await window.SabiLinkaCropper.open(file, options);
      }catch(editorError){
        // A mobile browser can fail inside the editor even though a simple
        // downsample/crop is still possible. Try the safe fallback before
        // reporting the upload as broken.
        console.warn('Photo editor failed; using upload fallback.',editorError);
      }
    }
    let bitmap=null, url=null;
    try{
      const canvas=document.createElement('canvas'); canvas.width=320; canvas.height=320;
      const ctx=canvas.getContext('2d',{alpha:false});
      if(!ctx) throw new Error('Your browser could not prepare this photo.');
      let w=0,h=0,source=null;
      if('createImageBitmap' in window){
        try{
          bitmap=await createImageBitmap(file,{resizeWidth:900,resizeHeight:900,imageOrientation:'from-image',resizeQuality:'high'});
          w=bitmap.width; h=bitmap.height; source=bitmap;
        }catch(_){}
      }
      if(!source){
        if(Number(file.size||0)>6*1024*1024) throw new Error('This photo is too large for this phone browser. Please choose a smaller photo or take a new photo with the camera.');
        url=URL.createObjectURL(file);
        const img=new Image(); img.decoding='async';
        await new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=()=>reject(new Error('Could not read the selected photo.'));img.src=url;});
        w=img.naturalWidth; h=img.naturalHeight; source=img;
      }
      const scale=Math.max(320/w,320/h),dw=w*scale,dh=h*scale;
      ctx.fillStyle='#fff'; ctx.fillRect(0,0,320,320);
      if(options.shape==='circle'){ctx.save();ctx.beginPath();ctx.arc(160,160,160,0,Math.PI*2);ctx.clip();}
      ctx.drawImage(source,(320-dw)/2,(320-dh)/2,dw,dh);
      if(options.shape==='circle')ctx.restore();
      let q=.84,data=canvas.toDataURL('image/jpeg',q);
      const maxChars=Number(options.maxChars||650000);
      while(data.length>maxChars && q>.35){q-=.05;data=canvas.toDataURL('image/jpeg',q);}
      if(data.length>maxChars) throw new Error('The cropped photo is too large. Please choose another image.');
      return data;
    }finally{bitmap?.close?.(); if(url)URL.revokeObjectURL(url);}
  }
  window.SabiLinkaPreparePhoto=preparePhotoForUpload;

  // Shared location helper. Location is optional for chat/booking when a full
  // address is supplied; when the user asks for GPS we retry with a lower-
  // accuracy request so Android devices that take longer to acquire GPS work.
  async function getSabiLocation(onStatus){
    if(!navigator.geolocation) throw new Error("Location is not available on this device.");
    const setStatus=(m)=>{try{onStatus&&onStatus(m)}catch(_){}};
    let permission="unknown";
    try{
      if(navigator.permissions?.query){
        const result=await navigator.permissions.query({name:"geolocation"});
        permission=result.state;
      }
    }catch(_){}
    if(permission==="denied") throw new Error("Location is blocked for SabiLinka. Open your browser site settings and allow Location, then try again.");
    const attempt=(options)=>new Promise((resolve,reject)=>navigator.geolocation.getCurrentPosition(
      pos=>resolve({latitude:pos.coords.latitude,longitude:pos.coords.longitude}),
      reject,options
    ));
    setStatus("Getting your location…");
    // Prefer a recent cached Android location so Near Me responds quickly.
    try{return await attempt({enableHighAccuracy:false,timeout:10000,maximumAge:600000});}
    catch(first){
      // A previously granted permission can still return TIMEOUT/POSITION_UNAVAILABLE.
      // Retry once with a fresh, higher accuracy request before reporting failure.
      setStatus("Still finding your location…");
      try{return await attempt({enableHighAccuracy:true,timeout:15000,maximumAge:0});}
      catch(second){
        if(second?.code===1 || permission==="denied") throw new Error("Location is blocked for SabiLinka. Open your browser site settings and allow Location, then try again.");
        if(second?.code===3) throw new Error("Your phone did not return a location in time. Turn on phone Location/GPS and try again, or continue with the full address.");
        throw new Error("Your phone could not determine its location. Turn on Location/GPS and try again, or continue with the full address.");
      }
    }
  }
  window.getSabiLinkaLocation=getSabiLocation;

  function enhancePasswordFields(){
    document.querySelectorAll('input[type="password"]').forEach(input=>{
      if(input.dataset.passwordEnhanced) return;
      input.dataset.passwordEnhanced="1";
      const wrap=document.createElement("span");
      wrap.className="password-field-wrap";
      input.parentNode.insertBefore(wrap,input);
      wrap.appendChild(input);
      const btn=document.createElement("button");
      btn.type="button";
      btn.className="password-toggle";
      btn.setAttribute("aria-label","Show password");
      btn.textContent="Show";
      btn.addEventListener("click",()=>{
        const show=input.type==="password";
        input.type=show?"text":"password";
        btn.textContent=show?"Hide":"Show";
        btn.setAttribute("aria-label",show?"Hide password":"Show password");
      });
      wrap.appendChild(btn);
    });
  }
  async function api(path,opts={}){
    const headers={"Content-Type":"application/json",...(opts.headers||{})};
    if(token()) headers.Authorization="Bearer "+token();
    let res;
    let timeoutId;
    let controller;
    try{
      const requestPath=String(path||"").startsWith("/")?String(path):`/${path}`;
      // Never let a sleeping/unreachable API leave a public page stuck on
      // "Loading…" forever. Callers that have local fallbacks can recover
      // immediately; authenticated actions receive a normal timeout error.
      controller=new AbortController();
      timeoutId=window.setTimeout(()=>controller.abort(),8000);
      const requestOpts={...opts,headers,signal:opts.signal||controller.signal};
      res=await fetch(`${API}${requestPath}`,requestOpts);
    }catch(networkErr){
      if(networkErr?.name==="AbortError") throw new Error("SabiLinka is taking too long to respond. Please try again.");
      throw new Error("SabiLinka is temporarily unable to reach its service. Please try again shortly.");
    }finally{
      if(timeoutId) window.clearTimeout(timeoutId);
    }
    let data={}; try{data=await res.json()}catch{}
    if(!res.ok){
      if(res.status===429){
        const retry=res.headers.get("Retry-After");
        const seconds=retry?Number(retry):0;
        const msg=seconds>0
          ? `SabiLinka is busy. Please try again in ${seconds} seconds.`
          : (data.error||data.message||"SabiLinka is busy. Please try again shortly.");
        throw new Error(msg);
      }
      const msg=data.error||data.message||`Request failed (${res.status})`;
      throw new Error(msg);
    }
    return data;
  }
  async function startLiveTracking(listingId){
    if(!token()){ location.href="/login?redirect="+encodeURIComponent(location.href); return; }
    try{
      const d=await api("tracking/start",{method:"POST",body:JSON.stringify({listing_id:decodeURIComponent(listingId),share_location:false})});
      location.href="/tracking?id="+encodeURIComponent(d.tracking_id);
    }catch(e){ toast(e.message,"error"); }
  }
  window.startLiveTracking=startLiveTracking;
  window.SabiLinkaAPI=api;

  function toggleMenu(){
    const m=$(".mobile"),b=$(".menu");
    if(!m)return;
    const open=m.classList.toggle("open");
    if(b){
      b.textContent=open?"✕":"☰";
      b.setAttribute("aria-expanded",String(open));
      b.setAttribute("aria-label",open?"Close navigation menu":"Open navigation menu");
    }
    document.body.classList.toggle("menuOpen",open);
  }
  window.toggleMenu=toggleMenu;

  const esc=v=>String(v??"").replace(/[&<>"']/g,m=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[m]));
  const naira=n=>n==null||n===""?"Contact provider":"₦"+Number(n).toLocaleString("en-NG");
  const stars=r=>`<span class="stars">★ ${Number(r||0).toFixed(1)}</span>`;

  function listingCard(x,kind="service"){
    const id=encodeURIComponent(x.id||"");
    const title=esc(x.name||x.category||"Local provider");
    const desc=esc(x.description||`Trusted ${x.category||"local"} service provider available in ${x.city||"Nigeria"}.`);
    const page=currentPageName();
    // Search results can contain professionals even when the search page itself
    // is not the Professionals directory. Always use the professional profile
    // route for worker-owned listings; otherwise /business?id=... returns the
    // wrong profile endpoint and the user sees "Profile unavailable".
    const isWorkerListing = kind === "worker" || String(x.owner_role||x.worker_role||"").toLowerCase() === "worker";
    const href=`${isWorkerListing?"/professional":page==="professionals.html"?"/professional":page==="services.html"?"/service":"/business"}?id=${id}`;
    const workerPhoto=isWorkerListing && x.profile_photo ? `<img class="profile-card-photo" src="${esc(x.profile_photo)}" alt="${title} profile photo" loading="lazy">` : `<div class="pic">${kind==="product"?"🛍️":isWorkerListing?"👤":"🛠️"}</div>`;
    return `<article class="card dataCard workerDataCard">
      ${workerPhoto}
      ${x.verified?'<span class="tag">✓ Verified</span>':''}
      ${x.featured?'<span class="tag" style="margin-left:5px">Featured</span>':''}
      <h3>${title}</h3><p class="muted">${desc}</p>
      <p>${stars(x.rating)} <span class="muted">(${Number(x.reviews||0)})</span></p>
      <div class="growth-card-meta">${x.promoted?'<span class="growth-pill">🚀 Boosted</span>':''}${x.verified?'<span class="growth-pill">✓ Verified</span>':''}${Number.isFinite(Number(x.trust_score))?`<span class="growth-pill">🛡️ Trust ${Math.round(Number(x.trust_score))}</span>`:''}${x.available_now?'<span class="growth-pill">🟢 Available now</span>':''}${x.emergency_available?'<span class="growth-pill">⚡ Urgent</span>':''}${x.starting_price_kobo?`<span class="growth-price">From ${naira(Number(x.starting_price_kobo)/100)}</span>`:''}${Number.isFinite(Number(x.distance_km))?`<span class="muted">📍 ${Number(x.distance_km).toFixed(1)} km</span>`:''}</div>
      <p class="muted">📍 ${esc([x.city,x.state].filter(Boolean).join(", ")||"Nigeria")}</p>
      <a class="btn primary" href="${href}">View details</a>
      ${kind==="worker" && token()?`<button class="btn outline liveTrackingBtn" type="button" data-listing-id="${esc(id)}">Request live tracking</button>`:""}
    </article>`;
  }

  async function loadListings(container,query=""){
    if(!container)return;
    container.innerHTML='<div class="card loadingCard" aria-live="polite"><h3>Loading providers…</h3><p class="muted">Finding active providers from SabiLinka.</p></div>';
    try{
      const data=await api((currentPageName()==="services.html"?"services":"listings")+(query?"?"+query:""));
      const forcedWorker=/role=worker/.test(query);
      window.__lastListingData=Array.isArray(data)?data:[];
      container.innerHTML=data.length?data.map(x=>listingCard(x,forcedWorker||String(x.owner_role||"").toLowerCase()==="worker"?"worker":"service")).join(""):'<div class="card emptyCard"><h3>No providers found</h3><p class="muted">Try another service or location.</p></div>';
      return data;
    }catch(e){
      console.error("Listings load failed", e);
      container.innerHTML=`<div class="card errorCard"><div><h3>We could not load providers</h3><p class="muted">SabiLinka is having trouble loading live providers right now. Please try again shortly.</p><button class="btn primary retryBtn" type="button">Retry</button></div></div>`;
    }
  }

  async function fetchCategories(){
    // Use the complete catalogue. Providers are filtered separately by /api/listings.
    return api("categories");
  }

  // Complete Nigeria directory catalogue. These local fallbacks keep Spark/standalone
  // preview useful even when the Node/PostgreSQL API is not running. The deployed
  // site still refreshes these lists from the live API when available.
  const POPULAR_LOCATIONS=[
    {label:"Abia",state:"Abia"},{label:"Adamawa",state:"Adamawa"},{label:"Akwa Ibom",state:"Akwa Ibom"},
    {label:"Anambra",state:"Anambra"},{label:"Bauchi",state:"Bauchi"},{label:"Bayelsa",state:"Bayelsa"},
    {label:"Benue",state:"Benue"},{label:"Borno",state:"Borno"},{label:"Cross River",state:"Cross River"},
    {label:"Delta",state:"Delta"},{label:"Ebonyi",state:"Ebonyi"},{label:"Edo",state:"Edo"},
    {label:"Ekiti",state:"Ekiti"},{label:"Enugu",state:"Enugu"},{label:"Gombe",state:"Gombe"},
    {label:"Imo",state:"Imo"},{label:"Jigawa",state:"Jigawa"},{label:"Kaduna",state:"Kaduna"},
    {label:"Kano",state:"Kano"},{label:"Katsina",state:"Katsina"},{label:"Kebbi",state:"Kebbi"},
    {label:"Kogi",state:"Kogi"},{label:"Kwara",state:"Kwara"},{label:"Lagos",state:"Lagos"},
    {label:"Nasarawa",state:"Nasarawa"},{label:"Niger",state:"Niger"},{label:"Ogun",state:"Ogun"},
    {label:"Ondo",state:"Ondo"},{label:"Osun",state:"Osun"},{label:"Oyo",state:"Oyo"},
    {label:"Plateau",state:"Plateau"},{label:"Rivers",state:"Rivers"},{label:"Sokoto",state:"Sokoto"},
    {label:"Taraba",state:"Taraba"},{label:"Yobe",state:"Yobe"},{label:"Zamfara",state:"Zamfara"},
    {label:"Abuja",state:"Federal Capital Territory"}
  ];

  const PROFESSIONS=[
    "Plumber",
    "Electrician",
    "Mechanic",
    "Car Service",
    "Painter",
    "Caterer",
    "Cleaner",
    "Tailor",
    "Shoe Making",
    "Barber",
    "Tutor",
    "Photographer",
    "Welder",
    "Bricklayer",
    "AC Technician",
    "Generator Technician",
    "Laundry",
    "Pest Control",
    "Event Planner",
    "Makeup Artist",
    "Hair Stylist",
    "Security",
    "Moving Services",
    "Appliance Repair",
    "IT Services",
    "Graphic Design",
    "Health Services",
    "Transport",
    "Carpenter",
    "Roofer",
    "Tiler",
    "Plasterer",
    "Furniture Maker",
    "Locksmith",
    "CCTV Installer",
    "Solar Technician",
    "Inverter Technician",
    "Auto Electrician",
    "Auto Body Repair",
    "Tyre/Vulcanizer",
    "Car Wash",
    "Driving Instructor",
    "Courier & Delivery",
    "Logistics Services",
    "Gardener/Landscaper",
    "Interior Designer",
    "Architect",
    "Quantity Surveyor",
    "Land Surveyor",
    "Estate Agent",
    "Real Estate Services",
    "Lawyer/Legal Services",
    "Accountant",
    "Tax Consultant",
    "Insurance Agent",
    "Financial Consultant",
    "Web Designer",
    "Web Developer",
    "Software Developer",
    "Digital Marketer",
    "Social Media Manager",
    "Content Creator",
    "Videographer",
    "Printing Services",
    "Signage/Branding",
    "Phone Repair",
    "Computer Repair",
    "TV Repair",
    "Refrigerator Repair",
    "Washing Machine Repair",
    "Beauty Spa",
    "Nail Technician",
    "Florist",
    "Cake Baker",
    "Bakery",
    "Food Vendor",
    "Restaurant/Cook",
    "DJ",
    "MC/Host",
    "Event Decorator",
    "Party Equipment Rental",
    "Music Teacher",
    "Language Tutor",
    "Childcare",
    "Home Tutor",
    "Fitness Trainer",
    "Travel Agent",
    "Tour Guide",
    "Hotel/Guest House",
    "Laundry Pickup & Delivery",
    "Delivery Rider",
    "Pet Care",
    "Veterinary Services",
    "Agricultural Services",
    "Farming Services",
    "Poultry Services",
    "Fish Farming",
    "Home Health Care",
    "Nursing Services",
    "Dental Services",
    "Optical Services",
    "Pharmacy Services",
    "Fashion Designer",
    "Fabric & Textile Shop",
    "Clothing Store",
    "Boutique",
    "Thrift/Okirika Shop",
    "Shoe Store",
    "Bag & Accessories Shop",
    "Jewelry & Accessories",
    "Watch Repair",
    "Optician",
    "Medical Laboratory",
    "Physiotherapy Services",
    "Massage Therapist",
    "Nutrition Consultant",
    "Elderly Care",
    "Baby Products",
    "Baby Sitter",
    "Daycare Centre",
    "School",
    "Vocational Training",
    "Computer Training",
    "Driving School",
    "Exam Preparation Tutor",
    "Music Band",
    "Sound Engineer",
    "Recording Studio",
    "Event Equipment Rental",
    "Ushers & Protocol",
    "Catering Equipment Rental",
    "Restaurant Delivery",
    "Fast Food",
    "African Food",
    "Bakery & Pastry",
    "Ice Cream & Desserts",
    "Butcher/Meat Shop",
    "Fish Seller",
    "Foodstuff Store",
    "Supermarket",
    "Provision Store",
    "Fruit & Vegetable Seller",
    "Drinks & Beverage Vendor",
    "Water Supply",
    "Pure Water Business",
    "Gas Delivery",
    "Cooking Gas Services",
    "Fire Safety Services",
    "Security Systems",
    "Alarm Installer",
    "Internet/Cable Installer",
    "Satellite/DSTV Installer",
    "Solar Panel Installer",
    "Electrical Supplies",
    "Building Materials",
    "Hardware Store",
    "Plumbing Supplies",
    "Paint & Decor Shop",
    "Furniture Sales",
    "Mattress & Bedding",
    "Curtain & Blinds",
    "Upholstery",
    "Carpet Cleaning",
    "Office Cleaning",
    "Industrial Cleaning",
    "Pool Cleaning",
    "Waste Management",
    "Septic Tank Services",
    "Borehole Services",
    "Water Treatment",
    "Generator Sales",
    "Generator Parts",
    "Auto Parts",
    "Motorcycle Repair",
    "Tricycle/Keke Repair",
    "Car Rental",
    "Truck/Bus Services",
    "Towing Services",
    "Roadside Assistance",
    "Vehicle Inspection",
    "Car Detailing",
    "Auto Spare Parts",
    "Bike Delivery",
    "Moving & Relocation",
    "Storage Services",
    "Freight & Cargo",
    "Import & Export Services",
    "Travel & Visa Assistance",
    "Ticketing Services",
    "Photography Studio",
    "Photo Printing",
    "Video Editing",
    "Animation",
    "UI/UX Design",
    "Brand Strategy",
    "Copywriting",
    "Translation Services",
    "Virtual Assistant",
    "Data Entry Services",
    "Cybersecurity Services",
    "IT Support",
    "Mobile App Developer",
    "Computer Sales",
    "Phone Accessories",
    "Electronics Store",
    "Home Appliances Store",
    "Generator Repair",
    "Solar Battery Services",
    "Inverter Sales",
    "Air Conditioning Sales",
    "Refrigeration Sales",
    "Laundry Equipment",
    "Kitchen Equipment",
    "Farm Equipment",
    "Agricultural Supplies",
    "Farm Produce",
    "Livestock Farming",
    "Goat/Sheep Farming",
    "Cattle Farming",
    "Snail Farming",
    "Beekeeping",
    "Aquaculture",
    "Farm Consultancy",
    "Poultry Feed",
    "Veterinary Pharmacy",
    "Pet Grooming",
    "Dog Training",
    "Landscaping Supplies",
    "Tree Cutting Services",
    "Pest Fumigation",
    "House Painting",
    "Road Construction",
    "Drainage Services",
    "Asphalt Services",
    "Masonry Services",
    "Ceiling Installer",
    "POP Ceiling",
    "Aluminium Works",
    "Glass & Aluminium",
    "Welding & Fabrication",
    "Iron Bender",
    "Metal Works",
    "Gate & Fence Installer",
    "Roofing Materials",
    "Solar Street Light",
    "Borehole Drilling",
    "Surveying Services",
    "Building Contractor",
    "Project Manager",
    "Property Manager",
    "Facility Management",
    "Property Valuation",
    "Mortgage Consultant",
    "Legal Documentation",
    "Notary Services",
    "Tax Filing Services",
    "Bookkeeping",
    "Payroll Services",
    "Business Consultant",
    "Human Resources Consultant",
    "Recruitment Services",
    "Marketing Agency",
    "Public Relations",
    "Call Center Services",
    "Printing & Photocopy",
    "Stationery Shop",
    "Sign Maker",
    "T-Shirt Printing",
    "Embroidery",
    "Gift Shop",
    "Florist & Gifts",
    "Wedding Planner",
    "Birthday Planner",
    "Children's Party Services",
    "Funeral Services",
    "Funeral Home",
    "Cremation/Memorial Services",
    "Religious Event Services",
    "Security Guard Services",
    "Private Investigator",
    "Cleaning Products",
    "Cosmetics Store",
    "Perfume Store",
    "Skincare Products",
    "Hair Products",
    "Salon Equipment",
    "Barber Supplies",
    "Nail Supplies",
    "Fashion Accessories",
    "Art & Craft",
    "Artisan Crafts",
    "Interior Decor Shop",
    "Home Decor",
    "Kitchen Cabinet Maker",
    "Door & Window Maker",
    "Furniture Repair",
    "Wood Carving",
    "Leather Works",
    "Shoe Repair",
    "Key Cutting",
    "Watch & Clock Services",
    "Laundry Pressing",
    "Tailoring Alterations",
    "Embroidery Services",
    "Home Delivery Services",
    "Errand Services",
    "Personal Shopper",
    "Errand Runner",
    "Babysitting Services",
    "Home Maintenance",
    "Handyman",
    "General Contractor",
    "Other",
  ];

  async function populateStateFilters(){
    const selects=$$("#stateFilter,.stateFilter,[data-state-filter],#homeLocationFilter");
    if(!selects.length)return POPULAR_LOCATIONS;
    let locations=POPULAR_LOCATIONS;
    const render=(items)=>selects.forEach(select=>{
      const current=select.value;
      select.innerHTML='<option value="">All locations</option>'+items.map(x=>`<option value="${esc(x.state)}">${esc(x.label)}</option>`).join("");
      if(items.some(x=>x.state===current))select.value=current;
    });
    // Always render the complete 37-location list before asking the API.
    render(locations);
    try{
      const remote=await api("states");
      if(Array.isArray(remote)&&remote.length){
        const normalized=remote.map(x=>typeof x==="string"?{label:x,state:x}:x).filter(x=>x&&x.label&&x.state);
        if(normalized.length)render(normalized);
      }
    }catch{}
    return locations;
  }

  async function populateProfessionFilters(){
    const selects=$$("#categoryFilter.professionFilter,#professionFilter,[data-profession-filter]");
    if(!selects.length)return PROFESSIONS;
    const render=(professions)=>selects.forEach(select=>{
      const current=select.value;
      select.innerHTML='<option value="">All professions</option>'+professions.map(p=>`<option value="${esc(p)}">${esc(p)}</option>`).join("");
      if(professions.includes(current))select.value=current;
    });
    // Render immediately so Spark Preview never leaves an empty one-option dropdown.
    render(PROFESSIONS);
    try{
      const professions=await api("professions");
      if(Array.isArray(professions)&&professions.length)render([...new Set(professions)].sort((a,b)=>String(a).localeCompare(String(b))));
    }catch{}
    return PROFESSIONS;
  }

  async function populateCategoryFilters(){
    const selects=$$("#categoryFilter,.categoryFilter,[data-category-filter]");
    if(!selects.length)return [];
    try{
      const categories=await fetchCategories();
      selects.forEach(select=>{
        const current=select.value;
        select.innerHTML='<option value="">All categories</option>'+categories.map(c=>`<option value="${esc(c)}">${esc(c)}</option>`).join("");
        if(categories.includes(current))select.value=current;
      });
      return categories;
    }catch(e){
      // Keep the local catalogue visible even if the API is temporarily unavailable.
      const fallback=[...new Set(PROFESSIONS)];
      selects.forEach(select=>{
        select.innerHTML='<option value="">All categories</option>'+fallback.map(c=>`<option value="${esc(c)}">${esc(c)}</option>`).join("");
      });
      return fallback;
    }
  }

  function categoryCard(category){
    const encoded=encodeURIComponent(category);
    const icons={Plumber:"🔧",Electrician:"⚡",Mechanic:"🚗",Painter:"🎨",Caterer:"🍲",Cleaner:"🧹",Tailor:"🧵",Barber:"💈",Tutor:"📚",Photographer:"📸",Welder:"🧰",Laundry:"👕",Security:"🛡️","IT Services":"💻"};
    return `<article class="card dataCard"><div class="pic">${icons[category]||"🛠️"}</div><span class="tag">Service category</span><h3>${esc(category)}</h3><p class="muted">Browse providers in this category. If none are available yet, you can be the first to list here.</p><a class="btn primary" href="/services?category=${encoded}">Find a provider</a></article>`;
  }

  async function initPopularCategories(){
    const grid=$("#popularServicesGrid");
    if(!grid)return;
    // Render a usable catalogue immediately; the API refreshes it when available.
    const local=[...new Set(PROFESSIONS)].slice(0,8);
    grid.innerHTML=local.map(categoryCard).join("");
    try{
      const remote=await fetchCategories();
      const categories=Array.isArray(remote)&&remote.length?remote:local;
      grid.innerHTML=categories.slice(0,8).map(categoryCard).join("");
    }catch(e){ /* local catalogue remains usable */ }
  }

  function currentPageName(){
    const parts=location.pathname.split("/").filter(Boolean);
    if(!parts.length || parts[0]==="home") return "index.html";
    const first=parts[0];
    const map={services:"services.html",businesses:"businesses.html",professionals:"professionals.html",professional:"professional.html",business:"business.html",service:"service.html",product:"product.html",search:"search.html",login:"login.html",signup:"signup.html",dashboard:"dashboard.html",contact:"contact.html",marketplace:"marketplace.html",about:"about.html",bookings:"bookings.html",chat:"chat.html",tracking:"tracking.html",worker:"worker.html",settings:"settings.html",notifications:"notifications.html","service-request":"service-request.html","service-request-details":"service-request-details.html","worker-requests":"worker-requests.html","worker-tracking":"worker-tracking.html","list-business":"list-business.html","customer-profile":"customer-profile.html","verify-email":"verify-email.html","forgot-password":"forgot-password.html","reset-password":"reset-password.html",faq:"faq.html",privacy:"privacy.html",terms:"terms.html",refund:"refund.html",cookies:"cookies.html",security:"security-center.html"};
    return map[first] || (first.includes(".")?first:`${first}.html`);
  }

  async function initHome(){
    await populateStateFilters();
    await initPopularCategories();
    const grids=$$(".grid");
    const workerGrid=grids.find(g=>g.closest("section")?.textContent?.match(/Top-rated professionals|Trusted professionals|Professionals/i));
    if(workerGrid) loadListings(workerGrid,"role=worker");
    const search=$(".searchBox input,.search input");
    if(search){
      const button=search.closest(".searchBox,.search")?.querySelector("button") || $("#homeSearchButton");
      const locationSelect=search.closest(".searchBox,.search")?.querySelector("select");
      const go=(event)=>{ event?.preventDefault(); const p=new URLSearchParams(); if(search.value)p.set("q",search.value); if(locationSelect?.value)p.set("state",locationSelect.value); const href=`/search${p.toString()?"?"+p.toString():""}`; if(button?.tagName==="A") button.href=href; location.href=href; };
      button?.addEventListener("click",go);
      search.addEventListener("keydown",e=>{if(e.key==="Enter")go(e)});
    }
  }

  async function initDirectory(){
    const grid=$(".grid");
    if(!grid)return;
    const formInput=$(".filters input");
    const selects=$$(".filters select");
    const pageName=currentPageName();
    const isProfessionals=pageName==="professionals.html";
    const isBusinesses=pageName==="businesses.html";
    // Never block the public directory on a secondary filter request. Render
    // local filter options immediately, then refresh them from the API in the
    // background. This prevents /services/ from sitting on "Loading services"
    // when the API is waking up or a filter endpoint is slow.
    if(isProfessionals) {
      populateProfessionFilters().catch(()=>{});
    } else {
      populateCategoryFilters().catch(()=>{});
    }
    populateStateFilters().catch(()=>{});
    const initialCategory=new URLSearchParams(location.search).get("category")||"";
    const initialService=new URLSearchParams(location.search).get("service")||initialCategory;
    const initialState=new URLSearchParams(location.search).get("state")||"";
    const categorySelect=$("#categoryFilter"); const stateSelect=$("#stateFilter");
    if(initialService && categorySelect)categorySelect.value=initialService;
    if(initialState && stateSelect)stateSelect.value=initialState;
    if(isProfessionals && categorySelect && !categorySelect.options.length){
      categorySelect.innerHTML='<option value="">All professions</option>';
    }
    const run=()=>{
      const params=new URLSearchParams();
      // Services loads the complete approved directory by default. Location is
      // optional and is only added when the user selects a state or uses Near Me.
      if(!isProfessionals && formInput?.value)params.set("q",formInput.value);
      if(categorySelect?.value)params.set("service",categorySelect.value);
      if(stateSelect?.value)params.set("state",stateSelect.value);
      // Services is the public listing directory: do not force owner role=worker.
      // A listing can be created by a customer/business owner and still be an approved service.
      if(isProfessionals) params.set("role","worker");
      if(isBusinesses) params.set("role","business");
      const sortSelect=selects.find(s=>!['categoryFilter','stateFilter'].includes(s.id) && s.options?.length);
      if(sortSelect && ['rating','price','recent','verified'].some(v=>String(sortSelect.value).toLowerCase().includes(v))) {
        const v=String(sortSelect.value).toLowerCase(); params.set('sort',v.includes('price')?'price':v.includes('recent')?'recent':v.includes('verified')?'verified':'rating');
      }
      const urlParams=new URLSearchParams(location.search);
      for(const k of ['lat','lng','emergency','available_now']) if(urlParams.get(k)) params.set(k,urlParams.get(k));
      loadListings(grid,params.toString());
    };
    // Nearby controls and other deferred UI enhancements can refresh the same
    // directory without forcing a full page reload.
    window.sabiReloadDirectory=run;
    if(!isProfessionals) formInput?.addEventListener("input",()=>{clearTimeout(window.__searchTimer);window.__searchTimer=setTimeout(run,350)});
    selects.forEach(s=>s.addEventListener("change",run));
    run();
  }

  async function initSearch(){
    // Search page uses its own isolated controls so global directory filters
    // cannot accidentally resize or capture the form.
    const form=$(".search-page-bar");
    const input=$("#sabiSearchInput");
    const btn=form?.querySelector("button[type=submit]");
    const stateSelect=$("#stateFilter");
    const categorySelect=$("#searchCategoryFilter");
    const sortSelect=$("#searchSort");
    const availableNow=$("#searchAvailableNow");
    const locationBtn=$("#useMyLocation");
    const grid=$(".search-results-grid");
    if(!form || !grid)return;

    await Promise.all([populateStateFilters(), populateCategoryFilters()]);
    // populateCategoryFilters targets #categoryFilter by default, so fill the search-specific control too.
    try{
      const cats=await fetchCategories();
      if(categorySelect) categorySelect.innerHTML='<option value="">All services</option>'+cats.map(c=>`<option value="${esc(c)}">${esc(c)}</option>`).join("");
    }catch{}
    const params=new URLSearchParams(location.search);
    if(input)input.value=params.get("q")||"";
    if(stateSelect)stateSelect.value=params.get("state")||"";
    if(categorySelect)categorySelect.value=params.get("service")||params.get("category")||"";

    let geo={lat:params.get("lat"),lng:params.get("lng")};
    const run=(event)=>{
      event?.preventDefault();
      const p=new URLSearchParams();
      const q=input?.value?.trim();
      if(q)p.set("q",q);
      if(stateSelect?.value)p.set("state",stateSelect.value);
      if(categorySelect?.value)p.set("service",categorySelect.value);
      if(sortSelect?.value)p.set("sort",sortSelect.value);
      if(availableNow?.checked)p.set("available_now","true");
      if(geo.lat&&geo.lng){p.set("lat",geo.lat);p.set("lng",geo.lng);}
      loadListings(grid,p.toString());
    };
    form.addEventListener("submit",run);
    [stateSelect,categorySelect,sortSelect,availableNow].forEach(el=>el?.addEventListener(el===availableNow?"change":"change",run));
    locationBtn?.addEventListener("click",()=>{
      if(!navigator.geolocation){alert("Location is not supported on this device.");return;}
      locationBtn.disabled=true; locationBtn.textContent="📍 Locating…";
      navigator.geolocation.getCurrentPosition(pos=>{
        geo={lat:String(pos.coords.latitude),lng:String(pos.coords.longitude)};
        locationBtn.disabled=false; locationBtn.textContent="📍 Location enabled";
        run();
      },()=>{
        locationBtn.disabled=false; locationBtn.textContent="📍 Use my location";
        alert("Location permission was not granted. You can still search by city.");
      },{enableHighAccuracy:true,timeout:10000,maximumAge:300000});
    });
    run();
  }

  async function initDetail(){
    const segments=location.pathname.split("/").filter(Boolean);
    const queryId=new URLSearchParams(location.search).get("id");
    const isBusinessPath=segments[0]==="business";
    const isNestedBusiness=isBusinessPath && segments.length>=3;
    const ownerSlug=isNestedBusiness ? segments[1] : "";
    const businessSlug=isNestedBusiness ? segments[2] : "";
    const isBusinessIdPath=isBusinessPath && segments.length===2;
    const id=queryId || (isNestedBusiness || !isBusinessPath ? segments[segments.length-1] : (isBusinessIdPath ? segments[1] : ""));
    const currentPath=currentPageName();
    const isProfessionalDetail=currentPath==="professional.html" || currentPath==="worker-profile.html" || currentPath==="worker-profile";
    if((!id && !isNestedBusiness) || ["business.html","service.html","professional.html"].includes(id))return;

    let x=null;
    let lastError=null;
    const attempts=[];
    const tryProfile=async(label,path)=>{
      try{
        const result=await api(path);
        if(result && !Array.isArray(result)){
          x=result;
          attempts.push(`${label}:ok`);
          return true;
        }
      }catch(e){
        lastError=e;
        attempts.push(`${label}:${e.message||"failed"}`);
      }
      return false;
    };

    try{
      // Use the exact listing id whenever the card supplied one. This is the
      // canonical public-profile lookup and is shared by Services and Businesses.
      if(isNestedBusiness){
        await tryProfile("business-slug",`business/${encodeURIComponent(ownerSlug)}/${encodeURIComponent(businessSlug)}`);
      } else if(id){
        if(isProfessionalDetail) await tryProfile("professional",`professional/${encodeURIComponent(id)}`);
        await tryProfile("listing",`listings/${encodeURIComponent(id)}`);
        if(!x && !isProfessionalDetail) await tryProfile("business",`business/${encodeURIComponent(id)}`);
      }

      // Directory fallback: this is deliberately an exact-id match, never the
      // first result, so one person's profile can never display another person's data.
      if(!x && id){
        try{
          const q=isProfessionalDetail ? "?role=worker" : "";
          const directory=await api(`listings${q}`);
          x=Array.isArray(directory) ? directory.find(item=>String(item.id)===String(id)) : null;
          if(x) attempts.push("directory:ok");
        }catch(e){ lastError=e; attempts.push(`directory:${e.message||"failed"}`); }
      }

      if(!x) throw (lastError || new Error("Profile not found."));

      const title=$("main h1"); if(title)title.textContent=x.name||"SabiLinka profile";
      const muted=$("main .detailMeta") || $("main .muted");
      if(muted)muted.textContent=`${x.category||"Service"} · ${[x.city,x.state].filter(Boolean).join(", ")||"Nigeria"} · ${Number(x.rating||0).toFixed(1)} ★ (${Number(x.reviews||0)} reviews)`;
      const desc=$("main .detailDescription"); if(desc)desc.textContent=x.description||"No description provided yet.";
      document.title=`${x.name||"Profile"} | SabiLinka`;
      const main=$( "main .detail" );
      if(main){
        if(isProfessionalDetail){
          const profileHost=main.querySelector(':scope > div');
          if(profileHost && !profileHost.querySelector('.professional-profile-avatar')){
            const avatar=document.createElement('div');
            avatar.className='professional-profile-avatar';
            const personName=x.worker_name || x.name || 'Professional';
            const initials=personName.trim().split(/\s+/).filter(Boolean).slice(0,2).map(v=>v[0]).join('').toUpperCase() || 'P';
            if(x.profile_photo){
              const photo=document.createElement('img');
              photo.className='professional-profile-photo';
              photo.src=x.profile_photo;
              photo.alt=`${personName} profile photo`;
              photo.loading='lazy';
              photo.onerror=()=>{ photo.remove(); avatar.textContent=initials; avatar.classList.add('has-initials'); };
              avatar.appendChild(photo);
            }else{
              avatar.textContent=initials;
              avatar.classList.add('has-initials');
            }
            profileHost.prepend(avatar);
          }
        }
        const portfolioPath=isProfessionalDetail
          ? `professional/${encodeURIComponent(id)}/portfolio`
          : (isNestedBusiness
            ? `business/${encodeURIComponent(ownerSlug)}/${encodeURIComponent(businessSlug)}/portfolio`
            : `business/${encodeURIComponent(id)}/portfolio`);
        const portfolio=await api(portfolioPath).catch(()=>[]);
        if(portfolio.length){
          const host=document.createElement("div");host.className="portfolioGrid";
          host.innerHTML=portfolio.map(p=>`<img src="${p.src}" alt="${esc(x.name)} portfolio image" loading="lazy">`).join("");
          main.querySelector(":scope > div")?.append(host);
        }
        let actions=main.querySelector(".profileActions");
        if(!actions){
          actions=document.createElement("div");
          actions.className="profileActions";
          actions.style.cssText="display:flex;gap:10px;flex-wrap:wrap;margin-top:18px";
          main.querySelector(":scope > div")?.append(actions);
        }
        if(!actions.querySelector(".profileBookBtn")){
          const book=document.createElement("button");
          book.type="button";
          book.className="btn primary profileBookBtn";
          book.textContent=`Book ${x.name||"provider"}`;
          book.addEventListener("click",()=>openBookingForm(x));
          actions.append(book);
        }
        if(!actions.querySelector(".profileChatBtn")){
          const chat=document.createElement("button");
          chat.type="button";
          chat.className="btn outline profileChatBtn";
          chat.textContent=`Chat with ${x.name||"provider"}`;
          chat.addEventListener("click",()=>startChat(x));
          actions.append(chat);
        }
        const chatButtons=$$("button",main).filter(b=>/chat/i.test(b.textContent||""));
        chatButtons.forEach(b=>{ if(!b.dataset.chatWired){ b.dataset.chatWired="1"; b.addEventListener("click",()=>startChat(x)); } });
      }
      // Transparent SabiLinka Trust Card: reputation is calculated from real activity.
      if(isProfessionalDetail && main && !main.querySelector('.sabi-trust-card')){
        try{
          const t=await api(`listings/${encodeURIComponent(id)}/trust`);
          const host=main.querySelector(":scope > div") || main;
          const card=document.createElement("section");
          card.className="sabi-trust-card";
          const levelLabel={
            identity_verified:"Identity Verified",
            pending:"Verification Pending",
            unverified:"Not Yet Verified"
          }[t.verification_level] || "Verification";
          const stars=(n)=>"★".repeat(Math.max(0,Math.min(5,Number(n)||0)))+"☆".repeat(Math.max(0,5-Math.min(5,Number(n)||0)));
          const badges=(t.badges||[]).map(b=>`<span class="trust-badge">✓ ${esc(b.label)}</span>`).join("");
          const dist=t.breakdown||{};
          const total=Math.max(1,Object.values(dist).reduce((n,v)=>n+Number(v||0),0));
          card.innerHTML=`
            <div class="trust-head">
              <div><span class="trust-kicker">SABILINKA TRUST PROFILE</span><h2>Trust & reputation</h2></div>
              <div class="trust-score"><strong>${Number(t.trust_score||0)}</strong><span>/100</span></div>
            </div>
            <div class="trust-main">
              <div class="trust-rating"><strong>${Number(t.rating||0).toFixed(1)}</strong> <span>${stars(Math.round(Number(t.rating||0)))} · ${Number(t.reviews||0)} verified review${Number(t.reviews||0)===1?"":"s"}</span></div>
              <div class="trust-level">✓ ${esc(levelLabel)}</div>
            </div>
            <div class="trust-stats">
              <div><b>${Number(t.completed_jobs||0)}</b><span>Completed jobs</span></div>
              <div><b>${Number(t.response_rate||0)}%</b><span>Response rate</span></div>
              <div><b>${t.response_time_minutes==null?"—":Number(t.response_time_minutes)+"m"}</b><span>Typical response</span></div>
              <div><b>${t.cancellation_rate==null?"0":Number(t.cancellation_rate).toFixed(0)}%</b><span>Cancellation rate</span></div>
            </div>
            ${badges?`<div class="trust-badges">${badges}</div>`:""}
            <div class="trust-breakdown">
              <div class="trust-break-title">Review breakdown</div>
              ${[5,4,3,2,1].map(n=>`<div class="trust-row"><span>${n} ★</span><i><em style="width:${Math.round(Number(dist[["","one","two","three","four","five"][n]]||0)/total*100)}%"></em></i><b>${Number(dist[["","one","two","three","four","five"][n]]||0)}</b></div>`).join("")}
            </div>
            <p class="trust-note">Trust scores are based on SabiLinka activity such as verification, completed jobs, response rate and genuine customer reviews. They are not paid ratings.</p>`;
          host.appendChild(card);
        }catch(_){}
      }
      window.currentListing=x;
    }catch(e){
      console.error("Detail load failed",{error:e, id, attempts});
      const detail=$( "main .detail" );
      if(detail){
        const backPage=isProfessionalDetail?'professionals.html':'businesses.html';
        const backLabel=isProfessionalDetail?'Back to professionals':'Back to businesses';
        const message=e?.message||"We could not load this profile right now.";
        detail.innerHTML=`<div class="card errorCard"><h1>Profile unavailable</h1><p class="muted">${esc(message)}</p><p class="muted">Please refresh once. If the listing is approved and active, its exact profile will load from SabiLinka.</p><a class="btn primary" href="${backPage}">${backLabel}</a></div>`;
      }
    }
  }

  function lockModalScroll(){
    document.documentElement.classList.add('sabiModalOpen');
    document.body.classList.add('sabiModalOpen');
  }
  function unlockModalScroll(){
    if(!document.querySelector('.sabi-modal-backdrop')){
      document.documentElement.classList.remove('sabiModalOpen');
      document.body.classList.remove('sabiModalOpen');
    }
  }

  function openBookingForm(x){
    if(!token()){ location.href="/login?next="+encodeURIComponent(location.href); return; }
    if(document.querySelector('#sabiBookingModal')) return;
    const modal=document.createElement('div');
    modal.id='sabiBookingModal';
    modal.className='sabi-modal-backdrop';
    const now=new Date();
    const minDate=new Date(now.getTime()-now.getTimezoneOffset()*60000).toISOString().slice(0,10);
    modal.innerHTML=`<div class="sabi-modal booking-modal" role="dialog" aria-modal="true" aria-labelledby="sabiBookingTitle">
      <button type="button" class="sabi-modal-close" aria-label="Close">×</button>
      <div class="sabi-modal-icon">📅</div>
      <h2 id="sabiBookingTitle">Book ${esc(x.name||'provider')}</h2>
      <p class="muted">Choose when you need the service and tell the professional where the job will take place. The booking will be sent directly to them.</p>
      <div class="booking-form-grid">
        <label>Service date<input id="sabiBookingDate" type="date" min="${minDate}"></label>
        <label>Arrival time<input id="sabiBookingTime" type="time"></label>
      </div>
      <label>Full service address<input id="sabiBookingAddress" type="text" maxlength="500" placeholder="e.g. No 1, Thompson Street, Iju Ishaga, Lagos" autocomplete="street-address"></label>
      <button type="button" id="sabiBookingLocation" class="btn outline">📍 Use my current location</button>
      <small id="sabiBookingLocationStatus" class="muted">Your location helps the professional find the job and can support live tracking.</small>
      <label>Job details / notes<textarea id="sabiBookingNotes" maxlength="1500" rows="4" placeholder="Tell the professional what you need, access details, preferred arrival notes, etc."></textarea></label>
      <label>Agreed price (optional)<input id="sabiBookingAmount" type="number" min="0" step="100" placeholder="e.g. 15000"></label>
      <p id="sabiBookingStatus" class="muted" aria-live="polite"></p>
      <div class="sabi-modal-actions"><button type="button" class="btn outline" id="sabiCancelBooking">Cancel</button><button type="button" class="btn primary" id="sabiSubmitBooking">Send booking request</button></div>
    </div>`;
    document.body.append(modal);
    lockModalScroll();
    const close=()=>{modal.remove();unlockModalScroll()};
    modal.querySelector('.sabi-modal-close').onclick=close;
    modal.querySelector('#sabiCancelBooking').onclick=close;
    modal.addEventListener('click',e=>{if(e.target===modal)close()});
    let coords=null;
    const status=modal.querySelector('#sabiBookingLocationStatus');
    modal.querySelector('#sabiBookingLocation').onclick=async()=>{
      try{coords=await getSabiLocation(m=>status.textContent=m);status.textContent='✓ Current location selected.';}
      catch(e){status.textContent=e.message+' You can continue by entering the full address.';}
    };
    modal.querySelector('#sabiSubmitBooking').onclick=async()=>{
      const date=modal.querySelector('#sabiBookingDate').value;
      const time=modal.querySelector('#sabiBookingTime').value;
      const address=modal.querySelector('#sabiBookingAddress').value.trim();
      const notes=modal.querySelector('#sabiBookingNotes').value.trim();
      const amount=Number(modal.querySelector('#sabiBookingAmount').value);
      const out=modal.querySelector('#sabiBookingStatus');
      if(!date||!time){out.textContent='Please choose the service date and arrival time.';return;}
      if(!address){out.textContent='Please enter the full service address.';return;}
      const scheduled=new Date(`${date}T${time}`);
      if(Number.isNaN(scheduled.getTime())||scheduled.getTime()<=Date.now()){out.textContent='Please choose a future date and time.';return;}
      const btn=modal.querySelector('#sabiSubmitBooking');btn.disabled=true;btn.textContent='Sending booking…';out.textContent='';
      try{
        const d=await api('bookings',{method:'POST',body:JSON.stringify({listing_id:x.id,scheduled_at:scheduled.toISOString(),service_address:address,latitude:coords?.latitude||null,longitude:coords?.longitude||null,notes,agreed_amount_kobo:Number.isFinite(amount)&&amount>0?Math.round(amount*100):null})});
        close();
        toast('Booking sent to the professional. You will be notified when they respond.','success');
        setTimeout(()=>{location.href='/bookings';},700);
      }catch(e){btn.disabled=false;btn.textContent='Send booking request';out.textContent=e.message||'Could not send booking.';}
    };
  }
  window.openSabiLinkaBooking=openBookingForm;

  function openChatAddressForm(x){
    if(document.querySelector('#sabiChatAddressModal')) return;
    const modal=document.createElement('div');
    modal.id='sabiChatAddressModal';
    modal.className='sabi-modal-backdrop';
    modal.innerHTML=`<div class="sabi-modal" role="dialog" aria-modal="true" aria-labelledby="sabiChatTitle">
      <button type="button" class="sabi-modal-close" aria-label="Close">×</button>
      <div class="sabi-modal-icon">💬</div>
      <h2 id="sabiChatTitle">Chat with ${esc(x.name||'provider')}</h2>
      <p class="muted">First tell the professional where the service will take place. You can then chat normally in SabiLinka.</p>
      <label>Full service address<input id="sabiServiceAddress" type="text" maxlength="500" placeholder="e.g. 12 Allen Avenue, Ikeja, Lagos" autocomplete="street-address"></label>
      <button type="button" id="sabiUseLocation" class="btn outline">📍 Use my current location</button>
      <small id="sabiLocationStatus" class="muted">Location is used only to support this service request and live tracking.</small>
      <label>First message<textarea id="sabiInitialMessage" maxlength="2000" rows="3" placeholder="Hello, I would like to ask about your service.">Hello, I would like to ask about your service.</textarea></label>
      <div class="sabi-modal-actions"><button type="button" class="btn outline" id="sabiCancelChat">Cancel</button><button type="button" class="btn primary" id="sabiStartChat">Start chat</button></div>
    </div>`;
    document.body.append(modal);
    lockModalScroll();
    const close=()=>{modal.remove();unlockModalScroll()};
    modal.querySelector('.sabi-modal-close').onclick=close;
    modal.querySelector('#sabiCancelChat').onclick=close;
    modal.addEventListener('click',e=>{if(e.target===modal)close()});
    let coords=null;
    const status=modal.querySelector('#sabiLocationStatus');
    modal.querySelector('#sabiUseLocation').onclick=async()=>{
      try{coords=await getSabiLocation(m=>status.textContent=m);status.textContent='✓ Current location selected.';}
      catch(e){status.textContent=e.message+' You can continue with the full address.';}
    };
    modal.querySelector('#sabiStartChat').onclick=async()=>{
      const address=modal.querySelector('#sabiServiceAddress').value.trim();
      const message=modal.querySelector('#sabiInitialMessage').value.trim();
      if(!address){status.textContent='Please enter the full service address.';return;}
      if(!message){status.textContent='Please enter your first message.';return;}
      // GPS is helpful but not required to start a chat. A full service address
      // is enough; the user can add GPS later from the booking/tracking flow.
      const btn=modal.querySelector('#sabiStartChat');btn.disabled=true;btn.textContent='Starting…';
      try{
        const d=await api('chat/conversations',{method:'POST',body:JSON.stringify({listing_id:x.id,message,service_address:address,latitude:coords?.latitude ?? null,longitude:coords?.longitude ?? null})});
        location.href='/chat?conversation='+encodeURIComponent(d.conversation_id);
      }catch(e){btn.disabled=false;btn.textContent='Start chat';status.textContent=e.message||'Could not start the chat.';}
    };
  }
  async function startChat(x){
    if(!token()){location.href='/login?next='+encodeURIComponent(location.href);return}
    openChatAddressForm(x);
  }
  window.startSabiLinkaChat=startChat;

  async function initAuth(){
    const login=$("#loginForm");
    if(login)login.onsubmit=async e=>{
      e.preventDefault();
      if(window.SabiLinkaFormValidation && !window.SabiLinkaFormValidation.validate(login)) return;
      try{
        const f=new FormData(login);
        const d=await api("auth/login",{method:"POST",body:JSON.stringify({email:f.get("email"),password:f.get("password")})});
        localStorage.setItem(TOKEN_KEY,d.token);
        toast("Welcome back");
        location.href=new URLSearchParams(location.search).get("next")||"/dashboard";
      }catch(err){toast(err.message,"error")}
    };
    const signup=$("#signupForm");
    const profileInput=signup?.querySelector('#profilePhoto');
    const profilePreview=signup?.querySelector('#signupProfilePreview');
    const profilePreviewImg=profilePreview?.querySelector('img');
    profileInput?.addEventListener('change',async()=>{
      const file=profileInput.files?.[0]; if(!file)return;
      try{
        if(!window.SabiLinkaCropper) throw new Error('Photo editor is still loading. Please try again.');
        const cropped=await preparePhotoForUpload(file,{shape:'circle',title:'Crop your profile photo',maxChars:220000});
        if(!cropped){profileInput.value='';signup._croppedProfilePhoto=null;return;}
        signup._croppedProfilePhoto=cropped;
        if(profilePreviewImg){profilePreviewImg.src=cropped;profilePreview.hidden=false;}
      }catch(err){profileInput.value='';signup._croppedProfilePhoto=null;toast(err.message||'Could not crop the photo.','error');}
    });
    if(signup)signup.onsubmit=async e=>{
      e.preventDefault();
      if(window.SabiLinkaFormValidation && !window.SabiLinkaFormValidation.validate(signup)) return;
      const submitButton=signup.querySelector('button[type="submit"]');
      if(submitButton?.disabled) return;
      if(submitButton){submitButton.disabled=true;submitButton.dataset.originalText=submitButton.textContent;submitButton.textContent='Creating account…';}
      try{
        const f=new FormData(signup);
        let profilePhoto=signup._croppedProfilePhoto||null;
        const profileFile=signup.querySelector('#profilePhoto')?.files?.[0];
        if(profileFile && !profilePhoto) throw new Error('Please crop your profile photo before creating the account.');
        const referralFromUrl=new URLSearchParams(location.search).get("ref");
        if(referralFromUrl) localStorage.setItem("sabilinka_referral_code", referralFromUrl.trim().toUpperCase());
        const d=await api("auth/register",{method:"POST",body:JSON.stringify({
          name:f.get("name"),email:f.get("email"),phone:f.get("phone"),password:f.get("password"),
          account_role:f.get("account_role")||f.get("role")||"customer",
          profile_photo: profilePhoto
        })});
        if(d.token){
          localStorage.setItem(TOKEN_KEY,d.token);
          toast("Account created successfully");
          location.href=new URLSearchParams(location.search).get("next")||"/dashboard";
        }else{
          sessionStorage.setItem("sabilinka_verify_user",d.user_id);
          location.href="/verify-email";
        }
      }catch(err){toast(err.message,"error");if(submitButton){submitButton.disabled=false;submitButton.textContent=submitButton.dataset.originalText||'Create Account';}}
    };
  }

  function showVerify(userId){
    let box=$("#verifyBox");
    if(!box){
      box=document.createElement("div");box.id="verifyBox";box.className="authBox";
      box.innerHTML=`<div class="logo logoImage"><img src="/sabilinka-logo.png" alt="SabiLinka"></div><h2>Verify your email</h2><p class="muted">Enter the 6-digit code sent to your email.</p><form id="verifyForm"><div class="field"><label>Verification code</label><input name="otp" inputmode="numeric" maxlength="6"></div><button class="btn primary" style="width:100%">Verify email</button></form><button id="resendOtp" class="btn outline" style="width:100%;margin-top:10px">Resend code</button>`;
      document.querySelector("main.auth")?.replaceChildren(box) || document.body.append(box);
    }
    $("#verifyForm").onsubmit=async e=>{
      e.preventDefault();
      try{
        const otp=new FormData(e.currentTarget).get("otp");
        const d=await api("auth/verify-email",{method:"POST",body:JSON.stringify({user_id:userId,otp})});
        localStorage.setItem(TOKEN_KEY,d.token);toast("Email verified");location.href="/dashboard";
      }catch(err){toast(err.message,"error")}
    };
    $("#resendOtp").onclick=async()=>{
      try{await api("auth/resend-otp",{method:"POST",body:JSON.stringify({user_id:userId,purpose:"verify_email"})});toast("New code sent")}
      catch(e){toast(e.message,"error")}
    };
  }

  async function initDashboard(){
    if(!token()){location.href="/login?next=dashboard.html";return}
    try{
      const d=await api("account");
      const h=$("main h1"); if(h)h.textContent=`Good to see you, ${d.user.name.split(" ")[0]} 👋`;
      if(!$("#profilePhotoCard")){
        const host=document.querySelector('main .main')||document.querySelector('main');
        const section=document.createElement('section'); section.id='profilePhotoCard'; section.className='section profile-photo-section'; section.style.paddingLeft='0'; section.style.paddingRight='0';
        const current=d.user.profile_photo;
        section.innerHTML=`<div class="card profile-photo-card"><div class="profile-photo-copy"><span class="tag">Your profile</span><h2>Profile photo</h2><p class="muted">Add a clear photo of yourself so customers can recognise you. This photo appears on your professional profile when you are listed as a worker.</p><label class="profile-photo-upload"><span>Choose profile photo</span><input id="dashboardProfilePhoto" type="file" accept="image/jpeg,image/png,image/webp"></label><div class="profile-photo-actions"><button id="saveProfilePhoto" class="btn primary" type="button">Save photo</button>${current?'<button id="removeProfilePhoto" class="btn outline" type="button">Remove photo</button>':''}</div><p id="profilePhotoStatus" class="muted" aria-live="polite"></p></div><div class="profile-photo-preview-wrap"><img id="profilePhotoPreview" class="profile-photo-preview" src="${current?esc(current):''}" alt="Your profile photo" ${current?'':'hidden'}><div id="profilePhotoPlaceholder" class="profile-photo-placeholder" ${current?'hidden':''}>${esc((d.user.name||'S').split(/\s+/).slice(0,2).map(v=>v[0]).join('').toUpperCase())}</div></div></div>`;
        host?.insertBefore(section,host.querySelector('.stats')||null);
        const input=section.querySelector('#dashboardProfilePhoto'),preview=section.querySelector('#profilePhotoPreview'),placeholder=section.querySelector('#profilePhotoPlaceholder'),status=section.querySelector('#profilePhotoStatus');
        let selectedPhoto=null;
        input?.addEventListener('change',async()=>{const file=input.files?.[0];if(!file)return;try{if(!window.SabiLinkaCropper)throw new Error('Photo editor is still loading. Please try again.');selectedPhoto=await preparePhotoForUpload(file,{shape:'circle',title:'Crop your profile photo',maxChars:220000});if(!selectedPhoto){input.value='';return;}preview.src=selectedPhoto;preview.hidden=false;placeholder.hidden=true;status.textContent='Photo cropped and ready to save.';}catch(e){selectedPhoto=null;input.value='';status.textContent=e.message;}});
        section.querySelector('#saveProfilePhoto')?.addEventListener('click',async()=>{if(!selectedPhoto){status.textContent='Choose a profile photo first.';return;}const btn=section.querySelector('#saveProfilePhoto');btn.disabled=true;btn.textContent='Saving…';try{const r=await api('profile/photo',{method:'PUT',body:JSON.stringify({profile_photo:selectedPhoto})});preview.src=r.profile_photo;preview.hidden=false;placeholder.hidden=true;status.textContent='Profile photo saved successfully.';if(!section.querySelector('#removeProfilePhoto')){const b=document.createElement('button');b.id='removeProfilePhoto';b.className='btn outline';b.type='button';b.textContent='Remove photo';section.querySelector('.profile-photo-actions').appendChild(b);b.addEventListener('click',removePhoto);}}catch(e){status.textContent=e.message||'Could not save photo.';}finally{btn.disabled=false;btn.textContent='Save photo';}});
        async function removePhoto(){const btn=section.querySelector('#removeProfilePhoto');if(btn){btn.disabled=true;btn.textContent='Removing…';}try{await api('profile/photo',{method:'PUT',body:JSON.stringify({profile_photo:null})});preview.removeAttribute('src');preview.hidden=true;placeholder.hidden=false;selectedPhoto=null;input.value='';status.textContent='Profile photo removed.';btn?.remove();}catch(e){status.textContent=e.message||'Could not remove photo.';if(btn){btn.disabled=false;btn.textContent='Remove photo';}}}
        section.querySelector('#removeProfilePhoto')?.addEventListener('click',removePhoto);
      }
      if(!$("#dashboardListBusiness")){
        const host=$("main .main")||$("main");
        const c=document.createElement("div");
        c.id="dashboardListBusiness";
        c.className="dashboard-list-business";
        c.innerHTML='<a class="btn primary" href="/list-business">List Your Business — FREE 2 Months</a><span class="muted">Customers, workers and business owners can all list.</span>';
        host?.insertBefore(c,host.querySelector(".stats")||null);
      }
      const totalReferrals=(d.referrals||[]).reduce((n,r)=>n+Number(r.successful_referrals||0),0);
      const totalCredits=(d.referrals||[]).reduce((n,r)=>n+Number(r.free_credits||0),0);
      const stats=$$(".stat"); if(stats.length>=4){
        stats[0].innerHTML=`Listings<br><b>${d.listings.length}</b>`;
        stats[1].innerHTML=`Approved<br><b>${d.listings.filter(x=>x.status==="approved").length}</b>`;
        stats[2].innerHTML=`Referrals<br><b>${totalReferrals}</b>`;
        stats[3].innerHTML=`Messages<br><b id="messageCount">—</b>`;
      }
      if(!document.querySelector('#referralRewards')){
        const refs=d.referrals||[];
        const primaryCode=refs.find(r=>Number(r.free_credits||0)>0)?.code || refs[0]?.code || '';
        const shareUrl=primaryCode ? `${location.origin}/signup.html?ref=${encodeURIComponent(primaryCode)}` : '';
        const host=document.querySelector('main .main')||document.querySelector('main');
        if(host){
          const section=document.createElement('section');
          section.id='referralRewards'; section.className='section';
          section.style.paddingLeft='0'; section.style.paddingRight='0';
          section.innerHTML=`<h2>🎁 Refer &amp; Earn</h2><p class="muted">Each genuine referred person counts only once. Every 5 successful qualifying referrals earns 1 free listing credit.</p><div class="stats" style="margin:12px 0"><div class="stat">Successful referrals<br><b>${totalReferrals}</b></div><div class="stat">Free listing credits<br><b>${totalCredits}</b></div><div class="stat">Progress<br><b>${totalReferrals%5}/5</b></div></div>${primaryCode?`<div class="field"><label>Your referral code</label><input id="referralShareCode" value="${esc(primaryCode)}" readonly></div><div style="display:flex;gap:10px;flex-wrap:wrap"><button id="copyReferralLink" class="btn primary" type="button">Copy referral link</button><a class="btn outline" href="https://wa.me/?text=${encodeURIComponent('Join SabiLinka using my referral link: '+shareUrl)}" target="_blank" rel="noopener">Share on WhatsApp</a></div>`:`<p class="muted">Your referral code will appear after you have an eligible business listing.</p>`}<div style="margin-top:14px">${refs.map(r=>`<div class="feature-card" style="margin-bottom:8px"><b>${esc(r.code)}</b><span>${Number(r.successful_referrals||0)} successful referrals · ${Number(r.free_credits||0)} free credit${Number(r.free_credits||0)===1?'':'s'}</span></div>`).join('')}</div>`;
          const activity=document.querySelector('#liveActivity')?.closest('.section');
          host.insertBefore(section,activity||null);
          document.querySelector('#copyReferralLink')?.addEventListener('click',async()=>{try{await navigator.clipboard.writeText(shareUrl);toast('Referral link copied.')}catch(e){toast('Could not copy the link. Please copy it manually.','error')}});
        }
      }
      if(d.role==="worker" && !document.querySelector("#liveTrackingLink")){
        const host=document.querySelector(".dashMain .sectionHead")||document.querySelector("main .container");
        if(host){const a=document.createElement("a");a.id="liveTrackingLink";a.className="btn outline";a.href="/worker-tracking";a.textContent="📍 Live tracking requests";host.appendChild(a)}
      }
      
      const table=$(".table");
      if(table){
        table.innerHTML=`<tr><th>Listing</th><th>Status</th><th>Business link</th><th>Expires</th><th>Action</th></tr>`+
          d.listings.slice(0,10).map(x=>{
            const path=x.public_owner_slug&&x.public_business_slug?`business/${encodeURIComponent(x.public_owner_slug)}/${encodeURIComponent(x.public_business_slug)}`:"";
            const expiry=x.listing_expires_at?new Date(x.listing_expires_at):null;
            const expired=!expiry || expiry <= new Date();
            const displayStatus=expired ? 'expired' : x.status;
            const action=expired ? `<span class="muted">Promo renewal will be available after the launch promotion.</span>` : `<span class="muted">Active</span>`;
            return `<tr><td>${esc(x.name)}</td><td><span class="tag ${expired?'danger':''}">${esc(displayStatus)}</span></td><td>${path?`<a class="dashboard-share-link" href="${esc(path)}">Open</a>`:`<span class="muted">Available after approval</span>`}</td><td>${expiry?expiry.toLocaleDateString('en-NG'):'—'}</td><td>${action}</td></tr>`;
          }).join("");
        
      }
      const messages=await api("chat/conversations").catch(()=>[]);
      const mc=$("#messageCount");if(mc)mc.textContent=messages.length;
    }catch(e){localStorage.removeItem(TOKEN_KEY);location.href="/login"}
  }


  async function initContact(){
    const form=$("#contactForm");
    if(!form)return;
    const button=$("#contactSubmit",form);
    const status=$("#contactStatus",form);

    form.addEventListener("submit",async e=>{
      e.preventDefault();
      const original=button.textContent;
      button.disabled=true;
      button.textContent="Sending…";
      status.textContent="";
      try{
        const data=Object.fromEntries(new FormData(form).entries());
        const response=await api("contact",{
          method:"POST",
          body:JSON.stringify({
            name:data.name,
            email:data.email,
            phone:data.phone,
            subject:data.subject,
            message:data.message
          })
        });
        status.textContent=response.message||"Your message has been sent successfully.";
        toast("Message sent successfully");
        form.reset();
      }catch(err){
        console.error("Contact form error:",err);
        status.textContent=err.message||"We could not send your message right now. Please try again shortly.";
        toast(status.textContent,"error");
      }finally{
        button.disabled=false;
        button.textContent=original;
      }
    });
  }

  document.addEventListener("click",(event)=>{
    const retry=event.target.closest?.(".retryBtn");
    if(retry){ event.preventDefault(); location.reload(); return; }
    const track=event.target.closest?.(".liveTrackingBtn");
    if(track){
      event.preventDefault();
      const id=track.getAttribute("data-listing-id");
      if(id) startLiveTracking(id);
    }
  });

  async function init(){
    enhancePasswordFields();
    const path=currentPageName();
    if(path==="index.html")initHome();
    if(["services.html","businesses.html","professionals.html"].includes(path))initDirectory();
    if(path==="search.html")initSearch();
    if(["business.html","service.html","professional.html"].includes(path) || location.pathname.split("/").filter(Boolean)[0]==="business")initDetail();
    if(path==="login.html"||path==="signup.html")initAuth();
    if(path==="dashboard.html")initDashboard();
    if(path==="contact.html")initContact();
    const logout=document.querySelector("#logoutLink");
    if(logout) logout.addEventListener("click",e=>{e.preventDefault();localStorage.removeItem(TOKEN_KEY);sessionStorage.removeItem("sabilinka_verify_user");sessionStorage.removeItem("sabilinka_reset_user");location.href="/home";});
    const current=(location.pathname.split("/").pop()||"index.html").split("?")[0];
    document.querySelectorAll(".links a").forEach(a=>{if(a.getAttribute("href")===current)a.setAttribute("aria-current","page")});
    document.querySelectorAll(".side a").forEach(a=>{if(a.getAttribute("href")===current)a.classList.add("active")});
    // Keep every SabiLinka logo on the root-served asset, including pages
    // opened with a trailing slash such as /search/ or /services/.
    $$(`img[src*="sabilinka-logo.png"]`).forEach(img=>{
      img.src="/sabilinka-logo.png";
      img.addEventListener("error",()=>{ if(img.src !== location.origin+"/sabilinka-logo.png") img.src="/sabilinka-logo.png"; },{once:true});
    });
  }
  document.addEventListener("DOMContentLoaded",init);
})();


