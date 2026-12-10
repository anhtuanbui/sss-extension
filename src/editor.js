/* global chrome, PylonMapper, PdfFiller */
(function () {
  'use strict';

  const TEXT_FIELDS = [
    'referenceNumber',
    'installationTeam',
    'saleBy',
    'recommendedBy',
    'date',
    'homeOwnerName',
    'clientName',
    'phoneNumber',
    'dateOfBirth',
    'driverLicenceNo',
    'driverLicenceExpiry',
    'email',
    'roofTypeOther',
    'installationAddress',
    'installationDate',
    'roughIn',
    'nameOnBill',
    'electricityDistributorOther',
    'electricityRetailer',
    'nmi',
    'totalPanels',
    'systemSize',
    'panelModel1',
    'totalInverters',
    'batteryStorage',
    'inverterBrand1',
    'inverterBrand2',
    'inverterModel1',
    'inverterModel2',
    'totalPrice',
    'extraByAlex',
  ];

  const CHOICE_FIELDS = [
    'bridgeSelect',
    'systemType',
    'houseType',
    'propertyType',
    'landTitleType',
    'landZoning',
    'roofType',
    'difficulty',
    'electricityDistributor',
    'existingPhases',
    'proposedPhases',
    'smartMeter',
    'newBuild',
    'offPeakHotWater',
    'switchboardUpgrade',
    'mainCable',
    'finance',
    'stockOrdered',
  ];

  const STORAGE_KEY_DEFAULTS = 'sss_user_defaults_v1';
  const STORAGE_KEY_STYLE = 'sss_output_style_v1';
  const STORAGE_KEY_PROJECTS = 'sss_saved_projects_v1';
  const MAX_SAVED_PROJECTS = 250;

  const params = new URLSearchParams(window.location.search);
  const MODE = params.get('mode') || 'popup'; // 'popup' | 'drawer' | 'quick'

  document.body.classList.remove('mode-popup', 'mode-drawer', 'mode-quick');
  document.body.classList.add(`mode-${MODE}`);

  let currentProject = null;
  let currentProjectUid = params.get('projectUid') || null;
  let currentDesignUid = params.get('designUid') || null;
  let activeTabId = null;
  let savedDefaults = {};
  let savedProjectRecord = null;
  let outputStyle = 'refined'; // 'refined' | 'classic'
  let templateBytesCache = null;
  let logoBytesCache = null;
  let saveDebounceTimer = null;

  const choiceState = {};
  CHOICE_FIELDS.forEach((k) => {
    choiceState[k] = '';
  });

  // DOM helpers
  const $ = (id) => document.getElementById(id);

  function renderExtensionVersion() {
    const el = $('extVersion');
    if (!el || !chrome?.runtime?.getManifest) return;
    const version = chrome.runtime.getManifest()?.version;
    if (version) {
      el.textContent = `v${version}`;
      el.title = `Solid Solar Services Form Filler v${version}`;
    }
  }

  function setStatus(kind, msg) {
    const bar = $('statusBar');
    const txt = $('statusText');
    if (!bar || !txt) return;
    bar.className = `status-bar status-${kind}`;
    txt.textContent = msg;
  }

  function setSubtitle(msg) {
    const el = $('projectSubtitle');
    if (el) el.textContent = msg;
  }

  function updateResetButtonVisibility() {
    const btn = $('btnResetSaved');
    if (!btn) return;
    const hasEdits = Boolean(
      savedProjectRecord &&
        (Object.keys(savedProjectRecord.projectEdits || {}).length > 0 ||
          Object.values(savedProjectRecord.designEdits || {}).some(
            (obj) => obj && Object.keys(obj).length > 0
          ))
    );
    btn.style.display = hasEdits ? 'inline-flex' : 'none';
  }

  function updateOtherVisibility() {
    const roofWrap = $('wrap_roofTypeOther');
    if (roofWrap) {
      roofWrap.classList.toggle('visible', choiceState.roofType === 'Other');
    }
    const distWrap = $('wrap_electricityDistributorOther');
    if (distWrap) {
      distWrap.classList.toggle('visible', choiceState.electricityDistributor === 'Other');
    }
  }

  function setFieldBadge(field, state) {
    const fieldEl = document.querySelector(`.field[data-field="${field}"]`);
    if (!fieldEl) return;
    fieldEl.classList.toggle('autofilled', state === 'auto');
    fieldEl.classList.toggle('saved-edit', state === 'saved');
  }

  function setChoiceValue(field, value, badgeState) {
    choiceState[field] = value || '';
    const group = document.querySelector(`.pill-group[data-choice="${field}"]`);
    if (group) {
      group.querySelectorAll('.pill-btn').forEach((btn) => {
        const isActive = btn.dataset.val === choiceState[field];
        btn.classList.toggle('active', isActive);
        btn.setAttribute('aria-pressed', String(isActive));
      });
    }
    if (badgeState !== undefined) {
      setFieldBadge(field, choiceState[field] ? badgeState : '');
    }
    updateOtherVisibility();
  }

  function setTextValue(field, value, badgeState) {
    const input = $(`f_${field}`);
    if (!input) return;
    input.value = value || '';
    if (badgeState !== undefined) {
      setFieldBadge(field, input.value.trim() ? badgeState : '');
    }
  }

  function populateForm(data, restoredSet = new Set(), markAuto = true) {
    TEXT_FIELDS.forEach((key) => {
      const badge = restoredSet.has(key) ? 'saved' : markAuto ? 'auto' : '';
      setTextValue(key, data[key] || '', badge);
    });
    CHOICE_FIELDS.forEach((key) => {
      const badge = restoredSet.has(key) ? 'saved' : markAuto ? 'auto' : '';
      setChoiceValue(key, data[key] || '', badge);
    });
  }

  function collectFormData() {
    const data = {};
    TEXT_FIELDS.forEach((key) => {
      const el = $(`f_${key}`);
      data[key] = el ? el.value.trim() : '';
    });
    CHOICE_FIELDS.forEach((key) => {
      data[key] = choiceState[key] || '';
    });
    if (data.roofType !== 'Other') data.roofTypeOther = '';
    if (data.electricityDistributor !== 'Other') data.electricityDistributorOther = '';
    return data;
  }

  function applyStyleUi(style) {
    outputStyle = style === 'classic' ? 'classic' : 'refined';
    document.querySelectorAll('#styleToggle .style-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.style === outputStyle);
    });
  }

  function saveOutputStyle(style) {
    applyStyleUi(style);
    if (chrome?.storage?.local) {
      chrome.storage.local.set({ [STORAGE_KEY_STYLE]: outputStyle });
    }
  }

  async function loadSavedDefaults() {
    return new Promise((resolve) => {
      if (!chrome?.storage?.local) return resolve({});
      chrome.storage.local.get([STORAGE_KEY_DEFAULTS, STORAGE_KEY_STYLE], (res) => {
        savedDefaults = (res && res[STORAGE_KEY_DEFAULTS]) || {};
        applyStyleUi((res && res[STORAGE_KEY_STYLE]) || 'refined');
        resolve(savedDefaults);
      });
    });
  }

  async function loadAllSavedProjects() {
    return new Promise((resolve) => {
      if (!chrome?.storage?.local) return resolve({});
      chrome.storage.local.get([STORAGE_KEY_PROJECTS], (res) => {
        resolve((res && res[STORAGE_KEY_PROJECTS]) || {});
      });
    });
  }

  async function loadSavedProjectRecord(projectUid) {
    if (!projectUid) return null;
    const all = await loadAllSavedProjects();
    return all[projectUid] || null;
  }

  async function persistCurrentProjectRecord(showSavedStatus = false) {
    if (!currentProjectUid || !chrome?.storage?.local) return;
    const all = await loadAllSavedProjects();

    const record = savedProjectRecord || {
      updatedAt: Date.now(),
      projectEdits: {},
      designEdits: {},
      lastForm: {},
    };
    record.updatedAt = Date.now();
    if (currentDesignUid) {
      record.lastForm = record.lastForm || {};
      record.lastForm[currentDesignUid] = collectFormData();
    }
    savedProjectRecord = record;
    all[currentProjectUid] = record;

    // Keep storage bounded to most recent MAX_SAVED_PROJECTS
    const keys = Object.keys(all);
    if (keys.length > MAX_SAVED_PROJECTS) {
      keys
        .sort((a, b) => (all[b]?.updatedAt || 0) - (all[a]?.updatedAt || 0))
        .slice(MAX_SAVED_PROJECTS)
        .forEach((oldKey) => {
          delete all[oldKey];
        });
    }

    await new Promise((resolve) => {
      chrome.storage.local.set({ [STORAGE_KEY_PROJECTS]: all }, resolve);
    });

    updateResetButtonVisibility();
    if (showSavedStatus) {
      setStatus('ok', 'Saved changes for this project ✓');
    }
  }

  function recordFieldEdit(field, value) {
    if (!currentProjectUid) return;
    if (!savedProjectRecord) {
      savedProjectRecord = {
        updatedAt: Date.now(),
        projectEdits: {},
        designEdits: {},
        lastForm: {},
      };
    }

    if (PylonMapper.isDesignScopedField(field) && currentDesignUid) {
      savedProjectRecord.designEdits = savedProjectRecord.designEdits || {};
      savedProjectRecord.designEdits[currentDesignUid] =
        savedProjectRecord.designEdits[currentDesignUid] || {};
      savedProjectRecord.designEdits[currentDesignUid][field] = value;
    } else {
      savedProjectRecord.projectEdits = savedProjectRecord.projectEdits || {};
      savedProjectRecord.projectEdits[field] = value;
    }

    setFieldBadge(field, value ? 'saved' : '');
    updateResetButtonVisibility();

    clearTimeout(saveDebounceTimer);
    saveDebounceTimer = setTimeout(() => {
      persistCurrentProjectRecord(true);
    }, 260);
  }

  async function flushPendingSave() {
    if (saveDebounceTimer) {
      clearTimeout(saveDebounceTimer);
      saveDebounceTimer = null;
    }
    if (currentProjectUid) {
      await persistCurrentProjectRecord(false);
    }
  }

  async function clearSavedProjectRecord() {
    if (!currentProjectUid || !chrome?.storage?.local) return;
    clearTimeout(saveDebounceTimer);
    saveDebounceTimer = null;
    const all = await loadAllSavedProjects();
    delete all[currentProjectUid];
    savedProjectRecord = null;
    await new Promise((resolve) => {
      chrome.storage.local.set({ [STORAGE_KEY_PROJECTS]: all }, resolve);
    });
    updateResetButtonVisibility();
  }

  async function saveUserDefaults() {
    const toSave = {
      installationTeam: $('f_installationTeam')?.value.trim() || '',
      saleBy: $('f_saleBy')?.value.trim() || '',
      recommendedBy: $('f_recommendedBy')?.value.trim() || '',
    };
    savedDefaults = toSave;
    return new Promise((resolve) => {
      if (!chrome?.storage?.local) return resolve();
      chrome.storage.local.set({ [STORAGE_KEY_DEFAULTS]: toSave }, () => {
        const btn = $('btnSaveDefaults');
        if (btn) {
          const orig = btn.textContent;
          btn.textContent = '✓ Saved!';
          setTimeout(() => {
            btn.textContent = orig;
          }, 1500);
        }
        resolve();
      });
    });
  }

  /**
   * Fetch Pylon project JSON using the safest path:
   *  - In drawer/quick mode: ask parent content script (100% same-origin on app.getpylon.com)
   *  - In popup mode: ask active tab's content script first, falling back to direct extension fetch
   */
  function fetchProjectViaParent(projectUid) {
    return new Promise((resolve, reject) => {
      const reqId = `sss_${Date.now()}_${Math.random().toString(36).slice(2)}`;
      const timer = setTimeout(() => {
        window.removeEventListener('message', onMsg);
        reject(new Error('Timed out reading project from Pylon page.'));
      }, 12000);

      function onMsg(ev) {
        if (!ev.data || ev.data.type !== 'SSS_PROJECT_RESULT' || ev.data.reqId !== reqId) return;
        clearTimeout(timer);
        window.removeEventListener('message', onMsg);
        if (ev.data.ok) {
          resolve(ev.data.project);
        } else {
          reject(new Error(ev.data.error || 'Failed to read Pylon project'));
        }
      }

      window.addEventListener('message', onMsg);
      window.parent.postMessage({ type: 'SSS_FETCH_PROJECT', reqId, projectUid }, '*');
    });
  }

  async function fetchProjectRobust(projectUid) {
    if (MODE === 'drawer' || MODE === 'quick') {
      try {
        return await fetchProjectViaParent(projectUid);
      } catch {
        return PylonMapper.fetchProject(projectUid);
      }
    }

    if (activeTabId !== null && chrome?.tabs?.sendMessage) {
      try {
        const resp = await new Promise((resolve, reject) => {
          chrome.tabs.sendMessage(
            activeTabId,
            { type: 'FETCH_PYLON_PROJECT', projectUid },
            (r) => {
              if (chrome.runtime.lastError) return reject(chrome.runtime.lastError);
              resolve(r);
            }
          );
        });
        if (resp && resp.ok && resp.project) return resp.project;
      } catch {
        // Content script not loaded on pre-existing tab; fall through to direct fetch
      }
    }

    return PylonMapper.fetchProject(projectUid);
  }

  async function applyDesignToForm(project, designUid) {
    const design = PylonMapper.selectDesign(project, designUid);
    if (!design) {
      throw new Error('No solar design found on this Pylon project.');
    }
    currentDesignUid = design.uid;

    setStatus('loading', 'Fetching panel, inverter & battery specs...');
    const datasheets = await PylonMapper.fetchDesignDatasheets(design);
    const mapped = PylonMapper.mapPylonToForm(project, design, datasheets, savedDefaults);

    // Merge any saved edits/additional inputs stored for this project & design
    const { merged, restoredKeys } = PylonMapper.mergeSavedProjectData(
      mapped,
      savedProjectRecord,
      design.uid
    );

    populateForm(merged, new Set(restoredKeys), true);

    // Snapshot full merged form data for this project/design into extension storage
    await persistCurrentProjectRecord(false);

    // Update design switcher dropdown if multiple designs exist
    const designs = project.designs || [];
    const picker = $('designPicker');
    const select = $('designSelect');
    if (picker && select) {
      if (designs.length > 1) {
        select.innerHTML = '';
        designs.forEach((d, idx) => {
          const opt = document.createElement('option');
          opt.value = d.uid;
          opt.textContent = PylonMapper.buildDesignSummaryLabel(d, idx);
          if (d.uid === design.uid) opt.selected = true;
          select.appendChild(opt);
        });
        picker.classList.add('visible');
      } else {
        picker.classList.remove('visible');
      }
    }

    const ref = merged.referenceNumber || project.uid;
    const cust = merged.clientName || project.customer_name || 'Unnamed Client';
    setSubtitle(`${cust} · ${ref}`);

    const kwLabel = design.summary?.size ? `${design.summary.size}kW` : 'Pylon';
    if (restoredKeys.length > 0) {
      setStatus(
        'ok',
        `Loaded ${kwLabel} + ${restoredKeys.length} saved ${restoredKeys.length === 1 ? 'field' : 'fields'}`
      );
    } else {
      setStatus('ok', `Loaded from Pylon (${kwLabel}) — edits auto-save`);
    }

    updateResetButtonVisibility();
    return merged;
  }

  async function loadTemplateBytes() {
    if (templateBytesCache) return templateBytesCache;
    const pdfUrl = chrome.runtime.getURL('assets/solar-services-form.pdf');
    const res = await fetch(pdfUrl);
    if (!res.ok) throw new Error('Could not load PDF form template.');
    templateBytesCache = await res.arrayBuffer();
    return templateBytesCache;
  }

  async function loadLogoBytes() {
    if (logoBytesCache) return logoBytesCache;
    try {
      const logoUrl = chrome.runtime.getURL('assets/sss-logo.png');
      const res = await fetch(logoUrl);
      if (!res.ok) return null;
      logoBytesCache = await res.arrayBuffer();
      return logoBytesCache;
    } catch {
      return null;
    }
  }

  function uint8ToBase64(bytes) {
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  }

  async function generatePdfBytes(formData) {
    if (outputStyle === 'refined') {
      const logoBytes = await loadLogoBytes();
      return PdfFiller.generateRefinedPdf(formData, undefined, logoBytes);
    }
    const templateBytes = await loadTemplateBytes();
    return PdfFiller.fillClassicPdf(templateBytes, formData);
  }

  async function downloadPdf(formData) {
    const bytes = await generatePdfBytes(formData);
    const filename = PylonMapper.buildPdfFilename(formData, outputStyle);
    const dataUrl = `data:application/pdf;base64,${uint8ToBase64(bytes)}`;

    const resp = await new Promise((resolve) => {
      chrome.runtime.sendMessage(
        { type: 'DOWNLOAD_PDF', dataUrl, filename, saveAs: false },
        (r) => resolve(r || { ok: false })
      );
    });

    if (!resp.ok) {
      const blob = new Blob([bytes], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    }

    return filename;
  }

  async function previewPdf(formData) {
    const bytes = await generatePdfBytes(formData);
    const blob = new Blob([bytes], { type: 'application/pdf' });
    const blobUrl = URL.createObjectURL(blob);

    if (chrome?.tabs?.create) {
      chrome.tabs.create({ url: blobUrl });
    } else {
      window.open(blobUrl, '_blank', 'noopener');
    }
  }

  async function initAndLoad() {
    await loadSavedDefaults();

    if (MODE === 'popup') {
      try {
        const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
        const tab = tabs && tabs[0];
        if (tab) {
          activeTabId = tab.id;
          const parsed = PylonMapper.parsePylonUrl(tab.url);
          if (parsed) {
            currentProjectUid = parsed.projectUid;
            currentDesignUid = parsed.designUid;
          }
        }
      } catch {
        // Ignore
      }
    }

    if (!currentProjectUid) {
      setSubtitle('No Pylon project open');
      setStatus(
        'warn',
        'Open a project on app.getpylon.com to auto-fill, or enter fields manually below.'
      );
      populateForm(
        {
          installationTeam: savedDefaults.installationTeam || '',
          saleBy: savedDefaults.saleBy || '',
          recommendedBy: savedDefaults.recommendedBy || '',
          date: PylonMapper.formatDateAU(),
        },
        new Set(),
        false
      );
      updateResetButtonVisibility();
      return;
    }

    try {
      setStatus('loading', 'Reading open Pylon project...');
      savedProjectRecord = await loadSavedProjectRecord(currentProjectUid);
      currentProject = await fetchProjectRobust(currentProjectUid);
      const merged = await applyDesignToForm(currentProject, currentDesignUid);

      if (MODE === 'quick') {
        const filename = await downloadPdf(merged);
        window.parent.postMessage({ type: 'SSS_QUICK_DONE', ok: true, filename }, '*');
      }
    } catch (err) {
      const msg = err?.message || 'Failed to read Pylon project.';
      // Fallback: if we have a cached snapshot of this project, restore it gracefully!
      const fallbackForms = savedProjectRecord?.lastForm;
      const fallbackData =
        (currentDesignUid && fallbackForms?.[currentDesignUid]) ||
        (fallbackForms && Object.values(fallbackForms)[0]);
      if (fallbackData && MODE !== 'quick') {
        populateForm(fallbackData, new Set(Object.keys(fallbackData)), false);
        setSubtitle(`${fallbackData.clientName || 'Saved Project'} · ${fallbackData.referenceNumber || currentProjectUid}`);
        setStatus('warn', `Offline/Pylon error — restored saved data (${msg})`);
        updateResetButtonVisibility();
        return;
      }

      setSubtitle('Error loading project');
      setStatus('err', msg);
      if (MODE === 'quick') {
        window.parent.postMessage({ type: 'SSS_QUICK_DONE', ok: false, error: msg }, '*');
      }
    }
  }

  // Wire up UI interactions
  function bindEvents() {
    // Segmented choice pills (clicking active pill toggles it off) + auto-save
    document.querySelectorAll('.pill-group').forEach((group) => {
      const field = group.dataset.choice;
      group.querySelectorAll('.pill-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const val = btn.dataset.val;
          const next = choiceState[field] === val ? '' : val;
          setChoiceValue(field, next, next ? 'saved' : '');
          recordFieldEdit(field, next);
          if (field === 'roofType' && next !== 'Other') {
            recordFieldEdit('roofTypeOther', '');
          }
          if (field === 'electricityDistributor' && next !== 'Other') {
            recordFieldEdit('electricityDistributorOther', '');
          }
        });
      });
    });

    // Auto-save whenever any text/textarea input is modified
    TEXT_FIELDS.forEach((key) => {
      const el = $(`f_${key}`);
      if (!el) return;
      el.addEventListener('input', () => {
        recordFieldEdit(key, el.value.trim());
      });
    });

    // Design switcher
    $('designSelect')?.addEventListener('change', async (ev) => {
      if (!currentProject) return;
      await flushPendingSave();
      try {
        await applyDesignToForm(currentProject, ev.target.value);
      } catch (err) {
        setStatus('err', err?.message || 'Could not switch design.');
      }
    });

    // Refresh button (keeps saved edits, pulls fresh Pylon data)
    $('btnReload')?.addEventListener('click', async () => {
      await flushPendingSave();
      initAndLoad();
    });

    // Reset saved edits for this project
    $('btnResetSaved')?.addEventListener('click', async () => {
      await clearSavedProjectRecord();
      if (currentProject) {
        await applyDesignToForm(currentProject, currentDesignUid);
        setStatus('ok', 'Cleared saved edits — restored fresh Pylon data.');
      } else {
        initAndLoad();
      }
    });

    // Close drawer button
    $('btnCloseDrawer')?.addEventListener('click', async () => {
      await flushPendingSave();
      window.parent.postMessage({ type: 'SSS_CLOSE_DRAWER' }, '*');
    });

    // Esc key closes drawer
    window.addEventListener('keydown', async (ev) => {
      if (ev.key === 'Escape' && MODE === 'drawer') {
        await flushPendingSave();
        window.parent.postMessage({ type: 'SSS_CLOSE_DRAWER' }, '*');
      }
    });

    // Save defaults
    $('btnSaveDefaults')?.addEventListener('click', () => {
      saveUserDefaults();
    });

    // Output style toggle (Refined vs Classic)
    document.querySelectorAll('#styleToggle .style-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        saveOutputStyle(btn.dataset.style);
      });
    });

    // Download PDF button
    $('btnDownloadPdf')?.addEventListener('click', async () => {
      const btn = $('btnDownloadPdf');
      const orig = btn.textContent;
      btn.disabled = true;
      btn.textContent = 'Generating PDF...';
      try {
        await flushPendingSave();
        const filename = await downloadPdf(collectFormData());
        setStatus('ok', `Saved & downloaded ${filename}`);
        btn.textContent = '✓ Downloaded!';
        setTimeout(() => {
          btn.textContent = orig;
          btn.disabled = false;
        }, 1600);
      } catch (err) {
        setStatus('err', `PDF error: ${err?.message || err}`);
        btn.textContent = orig;
        btn.disabled = false;
      }
    });

    // Preview / Print PDF button
    $('btnPreviewPdf')?.addEventListener('click', async () => {
      const btn = $('btnPreviewPdf');
      const orig = btn.textContent;
      btn.disabled = true;
      btn.textContent = 'Opening...';
      try {
        await flushPendingSave();
        await previewPdf(collectFormData());
        setStatus('ok', 'Saved & opened filled PDF in new tab (ready to print).');
      } catch (err) {
        setStatus('err', `Preview error: ${err?.message || err}`);
      } finally {
        btn.textContent = orig;
        btn.disabled = false;
      }
    });
  }

  renderExtensionVersion();
  bindEvents();
  initAndLoad();
})();
