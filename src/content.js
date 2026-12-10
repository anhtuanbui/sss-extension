/* global chrome */
(function () {
  'use strict';

  const HOST_ID = 'sss-pylon-ext-host';
  let shadowRoot = null;
  let fabContainer = null;
  let drawerBackdrop = null;
  let drawerPanel = null;
  let drawerIframe = null;
  let toastEl = null;
  let quickIframe = null;
  let lastUrl = '';

  function parsePylonLocation() {
    const match = window.location.pathname.match(
      /^\/(?:library|map\/edit)\/([^/?#]+)(?:\/(?:view\/)?([^/?#]+))?/
    );
    if (!match) return null;
    const projectUid = match[1];
    if (!projectUid || projectUid === 'new' || projectUid === 'create') return null;
    return { projectUid, designUid: match[2] || '' };
  }

  async function fetchPylonProjectSameOrigin(projectUid) {
    const res = await fetch(`/api/v0/projects/${encodeURIComponent(projectUid)}`, {
      method: 'GET',
      credentials: 'include',
      headers: {
        'X-Requested-With': 'XMLHttpRequest',
        Accept: 'application/json',
      },
    });
    if (!res.ok) {
      throw new Error(`Pylon returned HTTP ${res.status}`);
    }
    return res.json();
  }

  function showToast(message, isError = false) {
    if (!toastEl) return;
    toastEl.textContent = message;
    toastEl.className = `sss-toast visible ${isError ? 'error' : 'success'}`;
    clearTimeout(toastEl._timer);
    toastEl._timer = setTimeout(() => {
      toastEl.classList.remove('visible');
    }, 3600);
  }

  function closeDrawer() {
    if (drawerBackdrop) drawerBackdrop.classList.remove('open');
    if (drawerPanel) drawerPanel.classList.remove('open');
    if (drawerIframe) {
      // Clear src after slide-out animation
      setTimeout(() => {
        if (drawerPanel && !drawerPanel.classList.contains('open') && drawerIframe) {
          drawerIframe.src = 'about:blank';
        }
      }, 240);
    }
  }

  function openDrawer() {
    const info = parsePylonLocation();
    if (!info) {
      showToast('Open a Pylon project first.', true);
      return;
    }
    const url = chrome.runtime.getURL(
      `src/editor.html?mode=drawer&projectUid=${encodeURIComponent(info.projectUid)}&designUid=${encodeURIComponent(info.designUid)}`
    );
    drawerIframe.src = url;
    drawerBackdrop.classList.add('open');
    drawerPanel.classList.add('open');
  }

  function runQuickDownload() {
    const info = parsePylonLocation();
    if (!info) {
      showToast('Open a Pylon project first.', true);
      return;
    }
    showToast('Filling Solid Solar Services form...');
    if (quickIframe) {
      quickIframe.remove();
      quickIframe = null;
    }
    const url = chrome.runtime.getURL(
      `src/editor.html?mode=quick&projectUid=${encodeURIComponent(info.projectUid)}&designUid=${encodeURIComponent(info.designUid)}`
    );
    quickIframe = document.createElement('iframe');
    quickIframe.style.display = 'none';
    quickIframe.src = url;
    shadowRoot.appendChild(quickIframe);
  }

  function mountUi() {
    if (document.getElementById(HOST_ID)) return;

    const host = document.createElement('div');
    host.id = HOST_ID;
    host.style.position = 'fixed';
    host.style.zIndex = '2147483640';
    host.style.pointerEvents = 'none';
    host.style.inset = '0';
    document.documentElement.appendChild(host);

    shadowRoot = host.attachShadow({ mode: 'open' });

    const style = document.createElement('style');
    style.textContent = `
      * { box-sizing: border-box; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
      .sss-fab-wrap {
        position: fixed;
        right: 22px;
        bottom: 22px;
        display: none;
        align-items: center;
        gap: 6px;
        pointer-events: auto;
        z-index: 10;
      }
      .sss-fab-wrap.visible {
        display: inline-flex;
      }
      .sss-btn {
        border: none;
        border-radius: 30px;
        height: 42px;
        padding: 0 18px;
        font-size: 13px;
        font-weight: 700;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        gap: 7px;
        box-shadow: 0 8px 24px rgba(9, 6, 1, 0.28);
        transition: transform 0.14s ease, box-shadow 0.14s ease, background 0.14s ease;
      }
      .sss-btn:hover {
        transform: translateY(-1px);
        box-shadow: 0 10px 28px rgba(9, 6, 1, 0.36);
      }
      .sss-btn:active {
        transform: translateY(0);
      }
      .sss-btn-main {
        background: #ead400;
        color: #090601;
      }
      .sss-btn-main:hover {
        background: #d4bf00;
      }
      .sss-btn-quick {
        background: #080807;
        color: #ffffff;
        border: 1.5px solid #ead400;
        padding: 0 15px;
        font-weight: 600;
      }
      .sss-btn-quick:hover {
        background: #1f1f1d;
      }
      .sss-dot {
        width: 8px;
        height: 8px;
        border-radius: 50%;
        background: #090601;
        display: inline-block;
      }
      .sss-backdrop {
        position: fixed;
        inset: 0;
        background: rgba(9, 6, 1, 0.56);
        opacity: 0;
        pointer-events: none;
        transition: opacity 0.2s ease;
        z-index: 20;
      }
      .sss-backdrop.open {
        opacity: 1;
        pointer-events: auto;
      }
      .sss-drawer {
        position: fixed;
        top: 0;
        right: 0;
        bottom: 0;
        width: 560px;
        max-width: 96vw;
        background: #f5f3ed;
        box-shadow: -8px 0 36px rgba(9, 6, 1, 0.36);
        transform: translateX(100%);
        transition: transform 0.22s cubic-bezier(0.22, 1, 0.36, 1);
        pointer-events: auto;
        z-index: 30;
        display: flex;
        flex-direction: column;
      }
      .sss-drawer.open {
        transform: translateX(0);
      }
      .sss-drawer iframe {
        border: none;
        width: 100%;
        height: 100%;
        flex: 1;
      }
      .sss-toast {
        position: fixed;
        right: 22px;
        bottom: 74px;
        padding: 10px 16px;
        border-radius: 30px;
        font-size: 12.5px;
        font-weight: 600;
        color: #ffffff;
        background: #080807;
        border: 1px solid #3f3f3f;
        box-shadow: 0 8px 22px rgba(9, 6, 1, 0.32);
        opacity: 0;
        transform: translateY(6px);
        pointer-events: none;
        transition: opacity 0.18s ease, transform 0.18s ease;
        z-index: 40;
      }
      .sss-toast.visible {
        opacity: 1;
        transform: translateY(0);
      }
      .sss-toast.success {
        background: #080807;
        border-color: #2fbf4a;
        color: #ffffff;
      }
      .sss-toast.error {
        background: #991b1b;
        border-color: #f87171;
      }
    `;
    shadowRoot.appendChild(style);

    fabContainer = document.createElement('div');
    fabContainer.className = 'sss-fab-wrap';

    const quickBtn = document.createElement('button');
    quickBtn.type = 'button';
    quickBtn.className = 'sss-btn sss-btn-quick';
    quickBtn.title = 'Instantly download filled PDF from this Pylon project';
    quickBtn.textContent = '⬇ Quick PDF';
    quickBtn.addEventListener('click', runQuickDownload);

    const extVersion = chrome.runtime.getManifest?.()?.version || '';
    const openBtn = document.createElement('button');
    openBtn.type = 'button';
    openBtn.className = 'sss-btn sss-btn-main';
    openBtn.title = extVersion
      ? `Review & fill Solid Solar Services form (v${extVersion})`
      : 'Review & fill Solid Solar Services form';
    openBtn.innerHTML = '<span class="sss-dot"></span><span>Fill SSS Form</span>';
    openBtn.addEventListener('click', openDrawer);

    fabContainer.appendChild(quickBtn);
    fabContainer.appendChild(openBtn);

    drawerBackdrop = document.createElement('div');
    drawerBackdrop.className = 'sss-backdrop';
    drawerBackdrop.addEventListener('click', closeDrawer);

    drawerPanel = document.createElement('div');
    drawerPanel.className = 'sss-drawer';
    drawerIframe = document.createElement('iframe');
    drawerIframe.src = 'about:blank';
    drawerPanel.appendChild(drawerIframe);

    toastEl = document.createElement('div');
    toastEl.className = 'sss-toast';

    shadowRoot.appendChild(fabContainer);
    shadowRoot.appendChild(drawerBackdrop);
    shadowRoot.appendChild(drawerPanel);
    shadowRoot.appendChild(toastEl);
  }

  function syncVisibility() {
    if (!fabContainer) return;
    const isProject = Boolean(parsePylonLocation());
    fabContainer.classList.toggle('visible', isProject);
  }

  // Listen for messages from our drawer/quick iframes
  window.addEventListener('message', async (ev) => {
    const extOrigin = chrome.runtime.getURL('').replace(/\/$/, '');
    if (ev.origin !== extOrigin) return;
    const data = ev.data;
    if (!data || !data.type) return;

    if (data.type === 'SSS_CLOSE_DRAWER') {
      closeDrawer();
      return;
    }

    if (data.type === 'SSS_QUICK_DONE') {
      if (quickIframe) {
        quickIframe.remove();
        quickIframe = null;
      }
      if (data.ok) {
        showToast(`✓ Downloaded ${data.filename}`);
      } else {
        showToast(data.error || 'Could not generate PDF.', true);
      }
      return;
    }

    if (data.type === 'SSS_FETCH_PROJECT') {
      try {
        const project = await fetchPylonProjectSameOrigin(data.projectUid);
        ev.source?.postMessage(
          { type: 'SSS_PROJECT_RESULT', reqId: data.reqId, ok: true, project },
          extOrigin
        );
      } catch (err) {
        ev.source?.postMessage(
          {
            type: 'SSS_PROJECT_RESULT',
            reqId: data.reqId,
            ok: false,
            error: err?.message || 'Failed to fetch Pylon project',
          },
          extOrigin
        );
      }
    }
  });

  // Listen for messages from extension toolbar popup
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (!msg || !msg.type) return false;

    if (msg.type === 'FETCH_PYLON_PROJECT') {
      const uid = msg.projectUid || parsePylonLocation()?.projectUid;
      if (!uid) {
        sendResponse({ ok: false, error: 'No Pylon project open on this page.' });
        return false;
      }
      fetchPylonProjectSameOrigin(uid)
        .then((project) => sendResponse({ ok: true, project }))
        .catch((err) => sendResponse({ ok: false, error: err?.message || 'Fetch error' }));
      return true;
    }

    if (msg.type === 'OPEN_SSS_DRAWER') {
      openDrawer();
      sendResponse({ ok: true });
      return false;
    }

    return false;
  });

  // Track SPA route changes on Pylon
  function checkRoute() {
    if (window.location.href !== lastUrl) {
      lastUrl = window.location.href;
      syncVisibility();
    }
  }

  mountUi();
  checkRoute();
  window.addEventListener('popstate', checkRoute);
  setInterval(checkRoute, 700);
})();
