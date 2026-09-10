(() => {
"use strict";
const token=()=>localStorage.getItem("sabilinka_token")||"";
const id=new URLSearchParams(location.search).get("id");
let session=null,map,customerMarker,workerMarker,line,watchId=null,reader;

async function api(path,opts={}){
 const headers={"Content-Type":"application/json",...(opts.headers||{})}; if(token())headers.Authorization="Bearer "+token();
 const r=await fetch("/api/"+path,{...opts,headers}); let d={}; try{d=await r.json()}catch{}; if(!r.ok)throw new Error(d.error||"Request failed"); return d;
}
function setText(id,v){const e=document.getElementById(id);if(e)e.textContent=v}
function render(p){
 session=p; document.getElementById("loading").hidden=true; document.getElementById("panel").hidden=false;
 setText("statusText",p.status==="requested"?"Waiting for worker to accept":p.status==="active"?"Live — tracking is active":"Tracking ended");
 setText("distance",p.distance_km==null?"—":(p.distance_km<1?(p.distance_km*1000).toFixed(0)+" m":p.distance_km.toFixed(1)+" km"));
 setText("workerState",p.worker?"Sharing live location":"Not shared");
 setText("customerState",p.customer?"Sharing live location":"Not shared");
 const share=document.getElementById("shareBtn");
 share.disabled=p.status!=="active";
 share.textContent=p.status!=="active"?"Available after acceptance":(p[(locationRole==="customer"?"customer":"worker")]?"Location sharing enabled":"Enable live location");
 if(p.status==="requested"&&locationRole==="worker")document.getElementById("requestBox").hidden=false;
 if(p.status==="active")document.getElementById("requestBox").hidden=true;
 updateMap(p);
}
function updateMap(p){
 if(!map)return;
 const pts=[];
 if(p.customer){const ll=[p.customer.latitude,p.customer.longitude];pts.push(ll); if(!customerMarker)customerMarker=L.marker(ll).addTo(map).bindPopup("Customer");else customerMarker.setLatLng(ll)}
 if(p.worker){const ll=[p.worker.latitude,p.worker.longitude];pts.push(ll); if(!workerMarker)workerMarker=L.marker(ll).addTo(map).bindPopup("Worker");else workerMarker.setLatLng(ll)}
 if(pts.length>=2){if(line)line.setLatLngs(pts);else line=L.polyline(pts,{color:"#087f5b",weight:5}).addTo(map)}
 if(pts.length===1)map.setView(pts[0],15); if(pts.length>1)map.fitBounds(pts,{padding:[40,40]});
}
async function load(){
 if(!id){document.getElementById("loading").innerHTML="<h3>Tracking link is missing.</h3>";return}
 if(!token()){location.href="/login?redirect="+encodeURIComponent(location.href);return}
 try{const d=await api("tracking/"+encodeURIComponent(id));locationRole=d.viewer_role;initMap();render(d.session);connect();}catch(e){document.getElementById("loading").innerHTML="<h3>Could not load tracking</h3><p class='muted'>"+e.message+"</p>"}
}
let locationRole="customer";
function initMap(){
 map=L.map("map",{zoomControl:true,attributionControl:true}).setView([9.082,8.675],6);
 const tiles=L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png",{
  maxZoom:19,
  detectRetina:true,
  attribution:"© OpenStreetMap contributors",
  crossOrigin:true
 });
 tiles.on("tileerror",()=>{
  const note=document.getElementById("mapStatus");
  if(note){note.hidden=false;note.textContent="Map tiles could not be loaded. Check your internet connection and try again.";}
 });
 tiles.on("load",()=>{
  const note=document.getElementById("mapStatus");
  if(note)note.hidden=true;
 });
 tiles.addTo(map);
 setTimeout(()=>map.invalidateSize(),150);
}
async function connect(){
 const res=await fetch("/api/tracking/"+encodeURIComponent(id)+"/events",{headers:{Authorization:"Bearer "+token()}});
 if(!res.ok)return;
 reader=res.body.getReader();const dec=new TextDecoder();let buf="";
 while(true){const {value,done}=await reader.read();if(done)break;buf+=dec.decode(value,{stream:true});const chunks=buf.split("\n\n");buf=chunks.pop();for(const c of chunks){const m=c.match(/data:\s*(.*)/);if(m){try{render(JSON.parse(m[1]))}catch{}}}}
}
async function startLocationSharing(firstPosition){
 if(!navigator.geolocation){alert("This phone does not support location.");return false}
 try{
  // The first GPS request is deliberately initiated from the user's Accept click so
  // mobile browsers can show their native Location permission prompt.
  await api("tracking/"+id+"/sharing",{method:"PATCH",body:JSON.stringify({share:true})});
  const send=async pos=>{
    try{await api("tracking/"+id+"/location",{method:"POST",body:JSON.stringify({latitude:pos.coords.latitude,longitude:pos.coords.longitude})})}catch(e){console.warn(e)}
  };
  if(firstPosition) await send(firstPosition);
  if(watchId==null){
   watchId=navigator.geolocation.watchPosition(send,err=>{
    if(err && err.code===1) alert("Location is blocked for SabiLinka. Open your browser site settings and allow Location, then try again.");
    else if(err && err.code===3) alert("Your phone did not return a location in time. Turn on phone Location/GPS and try again.");
    else alert("Your phone could not determine your location. Turn on Location/GPS and try again.");
   },{enableHighAccuracy:true,maximumAge:10000,timeout:30000});
  }
  return true;
 }catch(e){alert(e.message);return false}
}
function enableSharing(){
 if(!navigator.geolocation){alert("This phone does not support location.");return}
 navigator.geolocation.getCurrentPosition(pos=>startLocationSharing(pos),err=>{
  if(err && err.code===1) alert("Location permission is required. Please press Allow for SabiLinka to share your live location with the customer.");
  else if(err && err.code===3) alert("Your phone did not return a location in time. Turn on phone Location/GPS and try again.");
  else alert("Your phone could not determine your location. Turn on Location/GPS and try again.");
 },{enableHighAccuracy:true,maximumAge:0,timeout:30000});
}
document.getElementById("shareBtn").onclick=enableSharing;
document.getElementById("endBtn").onclick=async()=>{if(confirm("Stop live location sharing?")){try{await api("tracking/"+id+"/end",{method:"POST",body:"{}"});if(watchId!=null)navigator.geolocation.clearWatch(watchId)}catch(e){alert(e.message)}}};
document.getElementById("acceptBtn").onclick=()=>{
 if(!navigator.geolocation){alert("This phone does not support location.");return}
 const btn=document.getElementById("acceptBtn");
 btn.disabled=true;
 btn.textContent="Requesting location permission…";
 // Request GPS immediately from the user gesture. This is important on Android/iOS
 // because browsers may reject a permission prompt triggered only after an awaited API call.
 navigator.geolocation.getCurrentPosition(async pos=>{
  try{
   await api("tracking/"+id+"/accept",{method:"POST",body:"{}"});
   await startLocationSharing(pos);
   document.getElementById("requestBox").hidden=true;
  }catch(e){alert(e.message);btn.disabled=false;btn.textContent="Accept & share location"}
 },err=>{
  btn.disabled=false;btn.textContent="Accept & share location";
  if(err && err.code===1) alert("Location permission was not allowed. The customer cannot see your location until you press Accept and Allow location for SabiLinka.");
  else if(err && err.code===3) alert("Your phone did not return a location in time. Turn on phone Location/GPS and press Accept again.");
  else alert("Your phone could not determine your location. Turn on Location/GPS and press Accept again.");
 },{enableHighAccuracy:true,maximumAge:0,timeout:30000});
};
load();
})();