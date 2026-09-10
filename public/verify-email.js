(function(){
"use strict";
const API="/api/"; // Same-origin absolute API base; avoids /verify-email.html relative URL resolution.
const TOKEN_KEY="sabilinka_token";
const userId=sessionStorage.getItem("sabilinka_verify_user");
const form=document.getElementById("verifyForm");
const otp=document.getElementById("otp");
const status=document.getElementById("verifyStatus");
const verifyBtn=document.getElementById("verifyBtn");
const resend=document.getElementById("resendOtp");

function setStatus(msg,ok){
 status.textContent=msg||"";
 status.className="verify-status"+(ok?" ok":" error");
}
async function api(path,options){
 let res;
 try{res=await fetch(API+path,Object.assign({headers:{"Content-Type":"application/json"}},options||{}));}
 catch(e){throw new Error("SabiLinka could not reach the verification service. Please check your connection and try again.");}
 const data=await res.json().catch(()=>({}));
 if(!res.ok) throw new Error(data.error||data.message||`Verification failed (${res.status}). Please try again.`);
 return data;
}
if(!userId){
 setStatus("Your verification session has expired. Please create your account again.");
 form.querySelectorAll("input,button").forEach(el=>el.disabled=true);
}else{
 form.addEventListener("submit",async function(e){
  e.preventDefault();
  const code=otp.value.replace(/\D/g, "").slice(0,6);
  if(!/^\d{6}$/.test(code)){setStatus("Enter the 6-digit verification code.");return;}
  verifyBtn.disabled=true; verifyBtn.textContent="Checking code…";
  try{
   const data=await api("auth/verify-email",{method:"POST",body:JSON.stringify({user_id:userId,otp:code})});
   localStorage.setItem(TOKEN_KEY,data.token);
   sessionStorage.removeItem("sabilinka_verify_user");
   setStatus("Email verified. Redirecting...",true);
   setTimeout(()=>location.href="/dashboard",350);
  }catch(err){setStatus(err.message);}
  finally{verifyBtn.disabled=false;verifyBtn.textContent="Continue";}
 });
 resend.addEventListener("click",async function(){
  resend.disabled=true;resend.textContent="Sending...";
  try{
   await api("auth/resend-otp",{method:"POST",body:JSON.stringify({user_id:userId,purpose:"verify_email"})});
   setStatus("A new verification code has been sent.",true);
  }catch(err){setStatus(err.message);}
  finally{resend.disabled=false;resend.textContent="Resend code";}
 });
}
})();