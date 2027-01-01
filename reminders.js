(() => {
  const dialog = document.querySelector('#settings-dialog');
  const settingsButton = document.querySelector('#settings-toggle');
  settingsButton.onclick = () => dialog.showModal();
  document.querySelector('#settings-close').onclick = () => dialog.close();
  dialog.addEventListener('close', () => settingsButton.focus());
  dialog.addEventListener('click', event => {
    const bounds = dialog.getBoundingClientRect();
    if (event.target === dialog && (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom)) dialog.close();
  });
  const status = document.querySelector('#reminder-status');
  const enable = document.querySelector('#enable-reminders');
  const disable = document.querySelector('#disable-reminders');
  const test = document.querySelector('#test-reminders');
  let registration, publicKey, subscription;
  async function request(method, value, path = '/api/reminders') {
    const response = await fetch(path, { method, headers: { 'Content-Type': 'application/json' }, body: value ? JSON.stringify(value) : undefined });
    const result = await response.json();
    if (!response.ok) throw Error(result.error || 'Unable to save reminders. Try again.');
    return result;
  }
  function render() { enable.disabled = Boolean(subscription); disable.disabled = test.disabled = !subscription; }
  async function action(fn) {
    enable.disabled = disable.disabled = test.disabled = true;
    try { await fn(); } catch (error) { status.textContent = error.message; }
    finally { render(); }
  }
  enable.onclick = () => {
    // Request permission directly from the tap, before any asynchronous network work.
    const permission = Notification.requestPermission();
    action(async () => {
      if (await permission !== 'granted') throw Error('Notifications are blocked. Allow them in your browser or device settings.');
      const bytes = Uint8Array.from(atob(publicKey.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
      subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes });
      try { await request('POST', subscription); }
      catch (error) { await subscription.unsubscribe(); subscription = null; throw error; }
      status.textContent = 'Enabled on this device · daily, 10 AM–midnight Eastern.';
    });
  };
  disable.onclick = () => action(async () => {
    await request('DELETE', subscription);
    await subscription.unsubscribe(); subscription = null;
    status.textContent = 'Reminders disabled on this device.';
  });
  test.onclick = () => action(async () => {
    await request('POST', subscription, '/api/reminders/test');
    status.textContent = 'Test sent to the push service. Check this device for the notification.';
  });
  (async () => {
    try {
      if (!isSecureContext || !('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) throw Error('Web Push is unavailable here. On iPhone, open Splitboard from your Home Screen.');
      ({ publicKey } = await request('GET'));
      await navigator.serviceWorker.register('/sw.js');
      registration = await navigator.serviceWorker.ready;
      subscription = await registration.pushManager.getSubscription();
      if (subscription) await request('POST', subscription);
      status.textContent = subscription ? 'Enabled on this device · daily, 10 AM–midnight Eastern.' : 'Ready to enable on this device.';
      render();
    } catch (error) { status.textContent = error.message; }
  })();
})();
