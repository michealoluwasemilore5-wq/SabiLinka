/* SabiLinka PWA install + first-visit reminder. */
(() => {
  const SEEN_KEY = 'sabilinka_install_reminder_seen_v1';
  const DISMISS_KEY = 'sabilinka_install_prompt_dismissed_until';
  let deferredPrompt = null;
  let popup = null;

  const isStandalone = () =>
    window.matchMedia('(display-mode: standalone)').matches ||
    window.navigator.standalone === true;

  const isSecureInstallContext = () =>
    window.isSecureContext || location.hostname === 'localhost' || location.hostname === '127.0.0.1';

  const isAndroid = () => /android/i.test(navigator.userAgent);

  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    deferredPrompt = e;
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    localStorage.setItem(SEEN_KEY, '1');
    popup?.remove(); popup = null;
    if (window.slToast) window.slToast('SabiLinka has been installed on your device.');
  });

  function isIOS() {
    return /iphone|ipad|ipod/i.test(navigator.userAgent);
  }

  function addStyles() {
    if (document.getElementById('sabilinka-install-styles')) return;
    const style = document.createElement('style');
    style.id = 'sabilinka-install-styles';
    style.textContent = `
      .sabi-install-overlay{position:fixed;inset:0;background:rgba(6,27,79,.52);display:grid;place-items:end center;padding:16px;z-index:99999}
      .sabi-install-card{width:min(520px,100%);max-height:calc(100vh - 32px);overflow:auto;background:#fff;border:1px solid #e1e8f2;border-radius:22px;box-shadow:0 25px 80px rgba(6,27,79,.28);padding:24px;position:relative}
      .sabi-install-close{position:absolute;right:12px;top:12px;width:38px;height:38px;border:0;border-radius:50%;background:#f1f5f9;color:#52617b;font-size:22px;cursor:pointer}
      .sabi-install-brand img{width:52px;height:52px;object-fit:contain;margin-bottom:10px}
      .sabi-install-card h2{margin:0 42px 7px 0;color:#061b4f;font-size:clamp(20px,5vw,26px)}
      .sabi-install-card p{margin:0 0 18px;color:#61708b}
      .sabi-install-actions{display:flex;gap:10px;flex-wrap:wrap}
      .sabi-install-actions button{border:0;border-radius:11px;padding:13px 17px;font:inherit;font-weight:800;cursor:pointer;min-height:46px}
      .sabi-install-download{background:#16a34a;color:#fff}.sabi-install-later{background:#eef2f7;color:#10234a}
      .sabi-install-help{margin-top:14px;padding:12px;border-radius:10px;background:#f5f9ff;color:#42526b;font-size:13px}
      @media(max-width:560px){.sabi-install-overlay{padding:8px}.sabi-install-card{padding:20px;border-radius:18px}.sabi-install-actions{display:grid;grid-template-columns:1fr}.sabi-install-actions button{width:100%}}
    `;
    document.head.appendChild(style);
  }

  function closePopup(saveDismiss=true) {
    if (saveDismiss) localStorage.setItem(DISMISS_KEY, String(Date.now() + 7*24*60*60*1000));
    popup?.remove(); popup=null;
  }

  function showInstallHelp(button) {
    if (!popup) return;
    const help = popup.querySelector('.sabi-install-help');
    if (!help) return;
    if (isIOS()) {
      help.textContent = 'On iPhone/iPad: tap Share in your browser, then choose “Add to Home Screen”.';
    } else {
      help.textContent = isAndroid()
        ? 'If the install prompt did not appear, open your browser menu (⋮) and choose “Install app” or “Add to Home screen”.'
        : 'Open your browser menu and choose “Install app” or “Add to Home screen”.';
    }
    help.hidden = false;
    if (button) button.textContent = isIOS() ? 'Add to Home Screen' : 'Install from browser menu';
  }

  window.installSabilinkaApp = async function(button) {
    if (isStandalone()) return true;
    if (deferredPrompt) {
      try {
        deferredPrompt.prompt();
        const choice = await deferredPrompt.userChoice;
        deferredPrompt = null;
        if (choice?.outcome === 'accepted') {
          localStorage.setItem(SEEN_KEY, '1');
          return true;
        }
      } catch (_) { deferredPrompt=null; }
    }
    showInstallHelp(button);
    return false;
  };

  function bindInstallButtons() {
    document.querySelectorAll('[data-install-app]').forEach(btn => {
      if (btn.dataset.installBound) return;
      btn.dataset.installBound = '1';
      btn.addEventListener('click', () => window.installSabilinkaApp(btn));
    });
  }

  function showPopup() {
    if (popup || isStandalone()) return;
    if (localStorage.getItem(SEEN_KEY) === '1') return;
    const until=Number(localStorage.getItem(DISMISS_KEY)||0);
    if (until>Date.now()) return;

    localStorage.setItem(SEEN_KEY, '1');
    addStyles();
    popup=document.createElement('div');
    popup.className='sabi-install-overlay';
    popup.setAttribute('role','dialog');
    popup.setAttribute('aria-modal','true');
    popup.setAttribute('aria-label','Install SabiLinka app');
    popup.innerHTML=`
      <div class="sabi-install-card">
        <button class="sabi-install-close" aria-label="Close">×</button>
        <div class="sabi-install-brand"><img src="/sabilinka-logo.png" alt="SabiLinka"></div>
        <h2>Get the SabiLinka App</h2>
        <p>You've been exploring SabiLinka for 2 minutes. Install the app for faster access to professionals, live tracking, chats and your account.</p>
        <div class="sabi-install-actions">
          <button class="sabi-install-download" type="button">Install SabiLinka</button>
          <button class="sabi-install-later" type="button">Maybe Later</button>
        </div>
        <div class="sabi-install-help" hidden></div>
      </div>`;
    document.body.appendChild(popup);
    const close=()=>closePopup(true);
    popup.querySelector('.sabi-install-close').onclick=close;
    popup.querySelector('.sabi-install-later').onclick=close;
    popup.addEventListener('click',e=>{if(e.target===popup)close()});
    popup.querySelector('.sabi-install-download').onclick=async()=>{
      const ok=await window.installSabilinkaApp(popup.querySelector('.sabi-install-download'));
      if(ok) closePopup(false);
    };
  }

  window.addEventListener('DOMContentLoaded',()=>{
    bindInstallButtons();
    if (!isStandalone() && localStorage.getItem(SEEN_KEY) !== '1') {
      window.setTimeout(showPopup,120000);
    }
  });

  if ('serviceWorker' in navigator && isSecureInstallContext()) {
    window.addEventListener('load',()=>navigator.serviceWorker.register('./sw.js?v=14-20260903').catch(()=>{}));
  }
})();