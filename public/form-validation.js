(() => {
  "use strict";
  const email=/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  const phone=/^(?:\+234|0)[789]\d{9}$/;
  const rules={
    loginForm:[
      ['email',v=>email.test(v),'Enter a valid email address.'],
      ['password',v=>v.length>=8,'Password must be at least 8 characters.']
    ],
    signupForm:[
      ['name',v=>v.length>=2,'Enter your full name.'],
      ['email',v=>email.test(v),'Enter a valid email address.'],
      ['phone',v=>!v || phone.test(v.replace(/[\s()-]/g,'')),'Enter a valid Nigerian phone number, or leave it blank.'],
      ['password',v=>v.length>=8 && /[A-Za-z]/.test(v) && /\d/.test(v),'Password must be at least 8 characters and include a letter and a number.']
    ],
    contactForm:[
      ['name',v=>v.length>=2,'Enter your name.'],
      ['email',v=>email.test(v),'Enter a valid email address.'],
      ['message',v=>v.length>=10,'Please enter at least 10 characters in your message.']
    ],
    forgotForm:[['email',v=>email.test(v),'Enter a valid email address.']],
    resetForm:[
      ['otp',v=>/^\d{6}$/.test(v),'Enter the 6-digit reset code.'],
      ['password',v=>v.length>=8 && /[A-Za-z]/.test(v) && /\d/.test(v),'Password must be at least 8 characters and include a letter and a number.']
    ],
    verifyForm:[['otp',v=>/^\d{6}$/.test(v),'Enter the 6-digit verification code.']],
    serviceRequestForm:[
      ['category',v=>v.length>=2,'Enter the service category.'],
      ['city',v=>v.length>=2,'Enter the city.'],
      ['description',v=>v.length>=15,'Describe the work you need in at least 15 characters.'],
      ['budget_naira',v=>!v || (Number(v)>=0 && Number.isFinite(Number(v))),'Enter a valid budget or leave it blank.']
    ],
    businessListingForm:[
      ['name',v=>v.length>=2,'Enter the business name.'],
      ['category',v=>!!v,'Select a business category.'],
      ['city',v=>v.length>=2,'Enter the city.'],
      ['email',v=>email.test(v),'Enter a valid business email.'],
      ['description',v=>v.length>=30,'Tell customers about the business in at least 30 characters.']
    ]
  };
  function clear(form){form.querySelectorAll('.field-error').forEach(x=>x.remove());form.querySelectorAll('.validation-invalid').forEach(x=>x.classList.remove('validation-invalid'));}
  function error(el,msg){el.classList.add('validation-invalid');const wrap=el.closest('.field,.portfolio-upload')||el.parentElement;const p=document.createElement('p');p.className='field-error';p.textContent=msg;p.setAttribute('role','alert');wrap.appendChild(p);}
  function validate(form){
    clear(form); let ok=true;
    (rules[form.id]||[]).forEach(([name,test,msg])=>{const el=form.elements[name];if(!el)return;const value=(el.value||'').trim();if(!test(value)){error(el,msg);if(ok)el.focus();ok=false;}});
    if(form.id==='businessListingForm'){
      const files=form.querySelector('#portfolioImages');
      if(files && files.files.length<1){error(files,'Upload at least one clear photo of completed work.');ok=false;}
      if(files && files.files.length>3){error(files,'Upload no more than 3 photos.');ok=false;}
      if(files) for(const file of files.files){if(!/^image\/(jpeg|png|webp)$/.test(file.type)){error(files,'Only JPG, PNG or WebP images are accepted.');ok=false;break;} if(file.size>5*1024*1024){error(files,'Each image must be 5 MB or smaller.');ok=false;break;}}
    }
    return ok;
  }
  function attach(form){
    if(form.dataset.jsValidationBound==='1')return;
    form.dataset.jsValidationBound='1';
    form.addEventListener('submit',e=>{if(!validate(form)){e.preventDefault();e.stopImmediatePropagation();}} ,true);
    form.querySelectorAll('input,select,textarea').forEach(el=>el.addEventListener('input',()=>{el.classList.remove('validation-invalid');const er=el.closest('.field,.portfolio-upload')?.querySelector('.field-error');if(er)er.remove();}));
  }
  function init(){document.querySelectorAll('form').forEach(attach);}
  init();
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});
  window.SabiLinkaFormValidation={validate,attach};
})();
