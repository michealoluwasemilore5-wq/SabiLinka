/* SabiLinka phone notifications (Web Push). */
(() => {
  const TOKEN_KEY = 'sabilinka_token';
  const token = () => localStorage.getItem(TOKEN_KEY) || '';

  function b64ToBytes(base64) {
    const pad = '='.repeat((4 - base64.length % 4) % 4);
    const raw = atob((base64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
    return Uint8Array.from(raw, c => c.charCodeAt(0));
  }

  async function api(path, options = {}) {
    const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
    if (token()) headers.Authorization = `Bearer ${token()}`;
    const r = await fetch(path, { ...options, headers });
    let data = {};
    try { data = await r.json(); } catch (_) {}
    if (!r.ok) throw new Error(data.error || `Request failed (${r.status})`);
    return data;
  }

  async function getRegistration() {
    if (!('serviceWorker' in navigator) || !window.isSecureContext) {
      throw new Error('Phone notifications require HTTPS and a supported browser.');
    }
    const registration = await navigator.serviceWorker.register('./sw.js');
    await registration.update().catch(() => {});
    return await navigator.serviceWorker.ready;
  }

  async function syncSubscription() {
    if (!token() || !('PushManager' in window)) return false;
    const registration = await getRegistration();
    const existing = await registration.pushManager.getSubscription();
    if (!existing) return false;
    await api('/api/push/subscribe', { method: 'POST', body: JSON.stringify({ subscription: existing.toJSON() }) });
    return true;
  }

  async function enableNotifications() {
    if (!token()) throw new Error('Please log in first.');
    if (!('Notification' in window) || !('PushManager' in window)) {
      throw new Error('This browser does not support phone notifications.');
    }
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') {
      throw new Error(permission === 'denied'
        ? 'Notifications are blocked. Allow notifications for SabiLinka in your browser settings.'
        : 'Notification permission was not granted.');
    }
    const registration = await getRegistration();
    const keyResponse = await api('/api/push/public-key');
    if (!keyResponse.publicKey) throw new Error('Phone notifications are not configured yet.');

    // Recreate the subscription so a subscription made with an older VAPID key
    // cannot silently remain unusable after a deployment.
    const existing = await registration.pushManager.getSubscription();
    if (existing) {
      const oldEndpoint = existing.endpoint;
      await existing.unsubscribe().catch(() => {});
      await api('/api/push/subscribe', { method: 'DELETE', body: JSON.stringify({ endpoint: oldEndpoint }) }).catch(() => {});
    }

    const subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: b64ToBytes(keyResponse.publicKey)
    });
    await api('/api/push/subscribe', {
      method: 'POST',
      body: JSON.stringify({ subscription: subscription.toJSON() })
    });
    return true;
  }

  async function disableNotifications() {
    const registration = await getRegistration();
    const subscription = await registration.pushManager.getSubscription();
    if (subscription) {
      const endpoint = subscription.endpoint;
      await subscription.unsubscribe();
      if (token()) await api('/api/push/subscribe', { method: 'DELETE', body: JSON.stringify({ endpoint }) });
    } else if (token()) {
      await api('/api/push/subscribe', { method: 'DELETE', body: JSON.stringify({}) });
    }
  }

  function setStatus(text, type = '') {
    document.querySelectorAll('[data-push-status]').forEach(el => {
      el.textContent = text;
      el.dataset.type = type;
    });
  }

  function updateButtons() {
    const buttons = document.querySelectorAll('[data-enable-notifications]');
    if (!buttons.length) return;
    if (!('Notification' in window)) {
      buttons.forEach(b => { b.disabled = true; b.textContent = 'Notifications not supported'; });
      return;
    }
    const permission = Notification.permission;
    buttons.forEach(b => {
      if (permission === 'granted') {
        b.textContent = 'Phone notifications enabled';
        b.classList.add('is-enabled');
      } else if (permission === 'denied') {
        b.textContent = 'Allow notifications in browser settings';
      } else {
        b.textContent = 'Enable phone notifications';
      }
    });
  }

  async function handleEnable() {
    const buttons = document.querySelectorAll('[data-enable-notifications]');
    buttons.forEach(b => { b.disabled = true; b.textContent = 'Enabling…'; });
    setStatus('Asking for notification permission…');
    try {
      await enableNotifications();
      try {
        await api('/api/push/test', { method: 'POST', body: '{}' });
        setStatus('Phone notifications are enabled. You are all set.', 'success');
      } catch (testError) {
        setStatus(testError.message || 'Notifications are enabled, but the test notification could not be sent.', 'error');
      }
      updateButtons();
    } catch (e) {
      setStatus(e.message, 'error');
      updateButtons();
    } finally {
      buttons.forEach(b => { if (b.textContent === 'Enabling…') b.disabled = false; });
    }
  }


  async function handleTest() {
    const buttons = document.querySelectorAll('[data-test-notifications]');
    buttons.forEach(b => { b.disabled = true; b.textContent = 'Sending…'; });
    try {
      await api('/api/push/test', { method: 'POST', body: '{}' });
      setStatus('Notification check sent. Check your phone notification shade.', 'success');
    } catch (e) {
      setStatus(e.message || 'Could not send test notification.', 'error');
    } finally {
      buttons.forEach(b => { b.disabled = false; b.textContent = 'Check notification delivery'; });
    }
  }

  window.SabiLinkaPush = { enable: enableNotifications, disable: disableNotifications, sync: syncSubscription };

  document.addEventListener('DOMContentLoaded', async () => {
    updateButtons();
    document.querySelectorAll('[data-enable-notifications]').forEach(b => b.addEventListener('click', handleEnable));
    document.querySelectorAll('[data-test-notifications]').forEach(b => b.addEventListener('click', handleTest));
    if (token() && window.Notification?.permission === 'granted') {
      try {
        const synced = await syncSubscription();
        if (synced) setStatus('Phone notifications are connected.', 'success');
        else setStatus('Notification permission is allowed, but this phone is not subscribed yet. Tap Enable phone notifications.', '');
      } catch (e) {
        setStatus(e.message || 'Phone notifications are temporarily unavailable.', 'error');
      }
    }
  });
})();
