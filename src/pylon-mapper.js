/* global module */
(function (root) {
  'use strict';

  const PYLON_APP_ORIGIN = 'https://app.getpylon.com';
  const PYLON_API_ORIGIN = 'https://api.getpylon.com';

  /**
   * Parse Pylon projectUid and optional designUid from a Pylon URL.
   * Supports:
   *  - https://app.getpylon.com/library/{projectUid}/view/{designUid}
   *  - https://app.getpylon.com/library/{projectUid}
   *  - https://app.getpylon.com/map/edit/{projectUid}/{designUid}
   *  - https://app.getpylon.com/map/edit/{projectUid}
   */
  function parsePylonUrl(urlString) {
    if (!urlString) return null;
    try {
      const url = new URL(urlString);
      if (url.hostname !== 'app.getpylon.com') return null;
      const match = url.pathname.match(
        /^\/(?:library|map\/edit)\/([^/?#]+)(?:\/(?:view\/)?([^/?#]+))?/
      );
      if (!match) return null;
      const projectUid = match[1];
      if (!projectUid || projectUid === 'new' || projectUid === 'create') return null;
      const designUid = match[2] || null;
      return { projectUid, designUid };
    } catch {
      return null;
    }
  }

  function formatDateAU(input) {
    let d;
    if (!input) {
      d = new Date();
    } else if (input instanceof Date) {
      d = input;
    } else {
      const str = String(input).trim();
      if (/^\d{1,2}\/\d{1,2}\/\d{2,4}$/.test(str)) return str;
      d = new Date(str);
      if (Number.isNaN(d.getTime())) return str;
    }
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const yyyy = d.getFullYear();
    return `${dd}/${mm}/${yyyy}`;
  }

  function formatCurrencyCents(cents) {
    if (cents === null || cents === undefined || Number.isNaN(Number(cents))) return '';
    const dollars = Number(cents) / 100;
    const hasCents = Math.abs(dollars % 1) > 0.001;
    return (
      '$' +
      dollars.toLocaleString('en-AU', {
        minimumFractionDigits: hasCents ? 2 : 0,
        maximumFractionDigits: 2,
      })
    );
  }

  function cleanStr(v) {
    if (v === null || v === undefined) return '';
    return String(v).trim();
  }

  function buildAddress(p) {
    const line1 = cleanStr(p.site_address);
    const line2 = cleanStr(p.site_address_line_2);
    const city = cleanStr(p.site_city);
    let state = cleanStr(p.site_state);
    if (!state && p.site_region_code) {
      state = cleanStr(p.site_region_code).replace(/^AU-/i, '');
    }
    const zip = cleanStr(p.site_zip);

    const street = [line2, line1].filter(Boolean).join(', ');
    if (!street) return [city, state, zip].filter(Boolean).join(' ');

    // Avoid duplicating suburb/postcode if site_address already contains them
    const lowerStreet = street.toLowerCase();
    const parts = [street];
    const tail = [];
    if (city && !lowerStreet.includes(city.toLowerCase())) tail.push(city);
    if (state && !new RegExp(`\\b${state}\\b`, 'i').test(street)) tail.push(state);
    if (zip && !street.includes(zip)) tail.push(zip);

    if (tail.length > 0) {
      parts.push(tail.join(' '));
    }
    return parts.join(', ');
  }

  function mapHouseType(storeys) {
    if (storeys === null || storeys === undefined || storeys === '') return '';
    const n = Number(storeys);
    if (!Number.isNaN(n)) {
      if (n <= 1) return 'Single Storey';
      if (n >= 2) return 'Multi Storey';
    }
    const s = String(storeys).toLowerCase();
    if (s.includes('single') || s === 'one') return 'Single Storey';
    if (s.includes('multi') || s.includes('double') || s.includes('two')) return 'Multi Storey';
    return '';
  }

  function mapPropertyType(classification) {
    const s = cleanStr(classification).toLowerCase();
    if (!s) return '';
    if (s.includes('res')) return 'Residential';
    if (s.includes('com') || s.includes('bus') || s.includes('ind')) return 'Business';
    return '';
  }

  function mapRoofType(rawRoof) {
    const orig = cleanStr(rawRoof);
    const s = orig.toLowerCase();
    if (!s) return { roofType: '', roofTypeOther: '' };
    if (s.includes('klip') || s.includes('clip')) {
      return { roofType: 'Clip-Lock', roofTypeOther: '' };
    }
    if (s.includes('tile') || s.includes('terracotta')) {
      return { roofType: 'Tiles', roofTypeOther: '' };
    }
    if (s.includes('tin') || s.includes('colorbond') || s.includes('longline') || s.includes('metal')) {
      return { roofType: 'Tin', roofTypeOther: '' };
    }
    if (s.includes('concrete')) {
      return { roofType: 'Concrete Flat', roofTypeOther: '' };
    }
    // Format nicely for "Other"
    const label = orig.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
    return { roofType: 'Other', roofTypeOther: label };
  }

  function mapDistributor(rawDist) {
    const orig = cleanStr(rawDist);
    const s = orig.toLowerCase();
    if (!s) return { electricityDistributor: '', electricityDistributorOther: '' };
    if (s.includes('ausgrid')) {
      return { electricityDistributor: 'Ausgrid', electricityDistributorOther: '' };
    }
    if (s.includes('endeavour')) {
      return { electricityDistributor: 'Endeavour Energy', electricityDistributorOther: '' };
    }
    return { electricityDistributor: 'Other', electricityDistributorOther: orig };
  }

  function mapPhasesNumber(raw) {
    if (raw === null || raw === undefined || raw === '') return '';
    const s = String(raw).trim().toLowerCase();
    if (s === '1' || s === 'one' || s === 'single') return '1';
    if (s === '2' || s === 'two') return '2';
    if (s === '3' || s === 'three') return '3';
    return '';
  }

  function mapProposedPhases(inverterDatasheets, existingPhases) {
    // Prefer actual inverter phase rating from datasheets if available
    const phasesList = Object.values(inverterDatasheets || {})
      .map((ds) => ds && ds.phases)
      .filter((v) => v === 1 || v === 3 || v === '1' || v === '3')
      .map(Number);

    if (phasesList.includes(3)) return 'Three Phase';
    if (phasesList.includes(1)) return 'Single Phase';

    if (existingPhases === '3') return 'Three Phase';
    if (existingPhases === '1') return 'Single Phase';
    return '';
  }

  function findLineItemByAutomation(design, automationType, sku) {
    const items = design?.settings?.quote?.line_items || [];
    if (sku) {
      const exact = items.find(
        (i) => i.automation === automationType && i.automation_id === sku
      );
      if (exact) return exact;
    }
    return items.find((i) => i.automation === automationType) || null;
  }

  function formatPanelModel(design, panelDatasheets) {
    const panels = design?.panel_info || design?.summary?.panels || [];
    const primary = panels[0];
    if (primary && primary.sku && panelDatasheets[primary.sku]) {
      const ds = panelDatasheets[primary.sku];
      const parts = [];
      if (ds.brand) parts.push(cleanStr(ds.brand));
      if (ds.line && !parts.join(' ').toLowerCase().includes(cleanStr(ds.line).toLowerCase())) {
        parts.push(cleanStr(ds.line));
      }
      if (ds.code) parts.push(cleanStr(ds.code));
      if (ds.stc_pmax) parts.push(`${ds.stc_pmax}W`);
      if (parts.length) return parts.join(' ');
    }

    const lineItem = findLineItemByAutomation(design, 'layout.panels', primary?.sku);
    if (lineItem?.description) {
      return cleanStr(lineItem.description).replace(/\s*\(IEC[^)]*\)/gi, '').trim();
    }

    if (primary?.name) {
      return primary.power ? `${primary.name} (${primary.power}W)` : primary.name;
    }
    return '';
  }

  function extractInverters(design, inverterDatasheets) {
    const invList = (design?.settings?.inverters || []).filter(
      (inv) => inv && (inv.quantity === undefined || inv.quantity > 0)
    );
    const results = [];

    for (const inv of invList) {
      const ds = inv.sku ? inverterDatasheets[inv.sku] : null;
      const lineItem = findLineItemByAutomation(design, 'settings.inverters', inv.sku);
      let brand = '';
      let model = '';

      if (ds) {
        brand = cleanStr(ds.short_name || ds.manufacturer);
        const modelParts = [];
        if (ds.series && (!ds.model_number || !ds.model_number.toLowerCase().includes(ds.series.toLowerCase()))) {
          modelParts.push(cleanStr(ds.series));
        }
        if (ds.model_number) modelParts.push(cleanStr(ds.model_number));
        model = modelParts.join(' ');
        if (ds.apparent_ac_power && !model.includes('kW')) {
          const kw = +(Number(ds.apparent_ac_power) / 1000).toFixed(2);
          if (kw > 0) model = model ? `${model} (${kw}kW)` : `${kw}kW`;
        }
      } else if (lineItem?.description) {
        const desc = cleanStr(lineItem.description);
        const tokens = desc.split(/\s+/);
        brand = tokens[0] || '';
        model = tokens.slice(1).join(' ') || desc;
      }

      const qty = Number(inv.quantity) || 1;
      if (qty > 1 && invList.length > 1 && model) {
        model = `${model} x${qty}`;
      }
      results.push({ brand, model, quantity: qty });
    }

    return results;
  }

  function formatBatteryStorage(design, batteryDatasheets) {
    const storages = (design?.settings?.storages || []).filter(
      (s) => s && s.enabled !== false && (s.quantity === undefined || s.quantity > 0)
    );

    if (storages.length === 0) {
      const summarySize = Number(design?.summary?.storage_size || 0);
      if (summarySize > 0) return `${summarySize}kWh`;
      return '';
    }

    const parts = storages.map((st) => {
      const qty = Number(st.quantity) || 1;
      const ds = st.sku ? batteryDatasheets[st.sku] : null;
      const lineItem = findLineItemByAutomation(design, 'settings.storage', st.sku);

      let label = '';
      if (ds) {
        const nameParts = [];
        if (ds.brand) nameParts.push(cleanStr(ds.brand));
        if (ds.model) {
          nameParts.push(cleanStr(ds.model));
        } else if (ds.series) {
          nameParts.push(cleanStr(ds.series));
        }
        label = nameParts.join(' ');
        const cap = ds.nominal_capacity || ds.usable_capacity;
        if (cap) {
          const totalCap = +(Number(cap) * qty).toFixed(2);
          label = `${label} (${totalCap}kWh)`;
        }
      } else if (lineItem?.description) {
        label = cleanStr(lineItem.description);
      } else if (design?.summary?.storage_size) {
        label = `${design.summary.storage_size}kWh`;
      }

      if (qty > 1 && label && !label.startsWith(`${qty}x`)) {
        label = `${qty}x ${label}`;
      }
      return label;
    });

    return parts.filter(Boolean).join(' + ');
  }

  function extractCustomExtras(design) {
    const notes = cleanStr(design?.settings?.notes);
    const items = (design?.settings?.quote?.line_items || []).filter(
      (item) =>
        item &&
        !item.automation &&
        !item.hidden &&
        cleanStr(item.description) &&
        ((item.quantity && Number(item.quantity) > 0) || (item.price && Number(item.price) !== 0))
    );

    const extraParts = [];
    if (notes) extraParts.push(notes.replace(/\s*\n\s*/g, ' | '));

    for (const item of items) {
      const desc = cleanStr(item.description).replace(/\s*\n\s*/g, ' / ');
      const priceVal = Number(item.price || 0);
      const qtyVal = Number(item.quantity || 1);
      const lineTotal = priceVal * qtyVal;
      if (lineTotal > 0 && !desc.includes('$')) {
        extraParts.push(`${desc} (${formatCurrencyCents(lineTotal)})`);
      } else {
        extraParts.push(desc);
      }
    }

    const combinedText = extraParts.join('; ');
    const switchboardDetected = /switchboard|rcbo|main\s*switch|enclosure|msb\s*upgrade|blackout/i.test(
      combinedText
    );

    return { extraByAlex: combinedText, switchboardDetected };
  }

  /**
   * Select the active design from a Pylon project.
   */
  function selectDesign(project, designUid) {
    const designs = Array.isArray(project?.designs) ? project.designs : [];
    if (designs.length === 0) return null;
    if (designUid) {
      const matched = designs.find((d) => d.uid === designUid);
      if (matched) return matched;
    }
    if (project.primary_design_uid) {
      const primary = designs.find((d) => d.uid === project.primary_design_uid);
      if (primary) return primary;
    }
    if (project.recommended_design_uid) {
      const rec = designs.find((d) => d.uid === project.recommended_design_uid);
      if (rec) return rec;
    }
    return designs[0];
  }

  /**
   * Map Pylon project + selected design + datasheets -> Solid Solar Services form fields object.
   */
  function mapPylonToForm(project, design, datasheets = {}, defaults = {}) {
    const builtin = project?.additional_properties?.builtin || {};
    const aus = project?.additional_properties?.locale?.aus || {};
    const multipliers = design?.settings?.quote?.multipliers || {};

    const customerName = cleanStr(project?.customer_name);
    const { roofType, roofTypeOther } = mapRoofType(builtin.roof_type);
    const { electricityDistributor, electricityDistributorOther } = mapDistributor(
      aus.energy_distributor
    );

    const existingPhases = mapPhasesNumber(
      builtin.power_phases !== undefined && builtin.power_phases !== null
        ? builtin.power_phases
        : multipliers.power_phases
    );
    const proposedPhases = mapProposedPhases(datasheets.inverters, existingPhases);

    // Panels
    const panelInfoList = design?.panel_info || design?.summary?.panels || [];
    const totalPanelsNum =
      multipliers.panel_total_quantity ??
      panelInfoList.reduce((acc, item) => acc + (Number(item.count) || 0), 0);
    const systemSizeNum = design?.summary?.size ?? multipliers.pv_total_kw;

    // Inverters
    const inverters = extractInverters(design, datasheets.inverters || {});
    const totalInvertersNum =
      multipliers.inverter_total_quantity ??
      inverters.reduce((acc, inv) => acc + inv.quantity, 0);

    // Battery
    const batteryStorage = formatBatteryStorage(design, datasheets.batteries || {});

    // System Type (Solar / Battery / Solar + Battery)
    const hasSolar = Number(totalPanelsNum) > 0 || Number(systemSizeNum) > 0;
    const hasBattery = Boolean(batteryStorage) || Number(design?.summary?.storage_size || 0) > 0;
    const systemType =
      hasSolar && hasBattery
        ? 'Solar + Battery'
        : hasBattery
          ? 'Battery'
          : hasSolar
            ? 'Solar'
            : '';

    // Price (stored in integer cents)
    const totalCents =
      design?.summary?.total_price ??
      design?.summary?.pricing?.total ??
      design?.settings?.pricing?.total;

    // Financing
    const financingEnabled = design?.settings?.financing?.enabled;
    const finance =
      financingEnabled === true ? 'Y' : financingEnabled === false ? 'N' : '';

    // Off-peak hot water hint
    const controlledLoad = design?.settings?.load_profile?.has_controlled_load;
    const offPeakHotWater =
      controlledLoad === true ? 'Y' : controlledLoad === false ? 'N' : '';

    // Custom extras & switchboard upgrade hint
    const { extraByAlex, switchboardDetected } = extractCustomExtras(design);

    const saleBy =
      cleanStr(defaults.saleBy) ||
      cleanStr(project?.owner?.full_name) ||
      cleanStr(project?.creator?.full_name);

    return {
      // Top bar
      referenceNumber: cleanStr(project?.reference_number),
      bridgeSelect: '',
      systemType,
      installationTeam: cleanStr(defaults.installationTeam),
      saleBy,
      recommendedBy: cleanStr(defaults.recommendedBy),
      date: formatDateAU(),

      // Client details
      homeOwnerName: customerName,
      clientName: customerName,
      phoneNumber: cleanStr(project?.customer_phone),
      dateOfBirth: '',
      driverLicenceNo: '',
      driverLicenceExpiry: '',
      email: cleanStr(project?.customer_email),

      // Property details
      houseType: mapHouseType(
        builtin.number_of_storeys !== undefined && builtin.number_of_storeys !== null
          ? builtin.number_of_storeys
          : multipliers.number_of_storeys
      ),
      propertyType: mapPropertyType(builtin.building_classification),
      landTitleType: '',
      landZoning: '',
      roofType,
      roofTypeOther,
      difficulty: '',
      installationAddress: buildAddress(project || {}),
      installationDate: design?.settings?.installation_date
        ? formatDateAU(design.settings.installation_date)
        : '',
      roughIn: '',

      // Electricity details
      nameOnBill: customerName,
      electricityDistributor,
      electricityDistributorOther,
      electricityRetailer: cleanStr(aus.energy_retailer),
      nmi: cleanStr(aus.nmi_number),
      existingPhases,
      proposedPhases,
      smartMeter: '',
      newBuild: '',
      offPeakHotWater,
      switchboardUpgrade: switchboardDetected ? 'Y' : '',
      mainCable: '',

      // Solar system details
      totalPanels: totalPanelsNum ? String(totalPanelsNum) : '',
      systemSize: systemSizeNum ? String(systemSizeNum) : '',
      panelModel1: formatPanelModel(design, datasheets.panels || {}),
      totalInverters: totalInvertersNum ? String(totalInvertersNum) : '',
      batteryStorage,
      inverterBrand1: inverters[0]?.brand || '',
      inverterBrand2: inverters[1]?.brand || '',
      inverterModel1: inverters[0]?.model || '',
      inverterModel2: inverters[1]?.model || '',
      totalPrice: formatCurrencyCents(totalCents),
      finance,
      stockOrdered: '',
      extraByAlex,
    };
  }

  /**
   * Fetch a single component datasheet safely from Pylon's public API.
   */
  async function fetchDatasheet(kind, sku) {
    if (!sku) return null;
    const url = `${PYLON_API_ORIGIN}/v0/raw_${kind}_datasheets/${encodeURIComponent(sku)}`;
    try {
      const res = await fetch(url, { headers: { Accept: 'application/json' } });
      if (!res.ok) return null;
      const json = await res.json();
      return json?.data?.attributes || null;
    } catch {
      return null;
    }
  }

  /**
   * Fetch all datasheets referenced by a design.
   */
  async function fetchDesignDatasheets(design) {
    const panelSkus = [
      ...new Set(
        (design?.panel_info || design?.summary?.panels || [])
          .map((p) => p?.sku)
          .filter(Boolean)
      ),
    ];
    const inverterSkus = [
      ...new Set((design?.settings?.inverters || []).map((i) => i?.sku).filter(Boolean)),
    ];
    const batterySkus = [
      ...new Set(
        (design?.settings?.storages || [])
          .filter((s) => s && s.enabled !== false)
          .map((s) => s?.sku)
          .filter(Boolean)
      ),
    ];

    const panels = {};
    const inverters = {};
    const batteries = {};

    await Promise.all([
      ...panelSkus.map(async (sku) => {
        const ds = await fetchDatasheet('panel', sku);
        if (ds) panels[sku] = ds;
      }),
      ...inverterSkus.map(async (sku) => {
        const ds = await fetchDatasheet('inverter', sku);
        if (ds) inverters[sku] = ds;
      }),
      ...batterySkus.map(async (sku) => {
        const ds = await fetchDatasheet('battery', sku);
        if (ds) batteries[sku] = ds;
      }),
    ]);

    return { panels, inverters, batteries };
  }

  /**
   * Fetch the full Pylon project JSON using the user's logged-in browser session cookie.
   */
  async function fetchProject(projectUid) {
    const url = `${PYLON_APP_ORIGIN}/api/v0/projects/${encodeURIComponent(projectUid)}`;
    const res = await fetch(url, {
      method: 'GET',
      credentials: 'include',
      headers: {
        'X-Requested-With': 'XMLHttpRequest',
        Accept: 'application/json',
      },
    });
    if (res.status === 401 || res.status === 403) {
      throw new Error('Not signed in to Pylon. Please log in at app.getpylon.com first.');
    }
    if (!res.ok) {
      throw new Error(`Could not load Pylon project (${res.status}).`);
    }
    return res.json();
  }

  function buildDesignSummaryLabel(d, index) {
    const kw = d?.summary?.size ? `${d.summary.size}kW` : `Design ${index + 1}`;
    const price = d?.summary?.total_price ? formatCurrencyCents(d.summary.total_price) : '';
    const bat = Number(d?.summary?.storage_size || 0) > 0 ? ` + ${d.summary.storage_size}kWh` : '';
    return [kw + bat, price].filter(Boolean).join(' · ');
  }

  function buildPdfFilename(formData, style = 'refined') {
    const rawName = (formData.clientName || formData.homeOwnerName || 'Client')
      .replace(/[^a-zA-Z0-9\s-]/g, '')
      .trim()
      .replace(/\s+/g, '-');
    const kw = formData.systemSize ? `_${formData.systemSize}kW` : '';
    const suffix = style === 'classic' ? '_Classic' : '';
    return `SSS-Form_${rawName || 'Project'}${kw}${suffix}.pdf`;
  }

  const DESIGN_SCOPED_FIELDS = new Set([
    'systemType',
    'installationDate',
    'proposedPhases',
    'offPeakHotWater',
    'switchboardUpgrade',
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
    'finance',
    'stockOrdered',
    'extraByAlex',
  ]);

  function isDesignScopedField(field) {
    return DESIGN_SCOPED_FIELDS.has(field);
  }

  /**
   * Merge fresh Pylon-mapped form fields with any saved user edits for this project & design.
   */
  function mergeSavedProjectData(pylonMapped, savedRecord, designUid) {
    const merged = { ...(pylonMapped || {}) };
    const restoredKeys = [];

    if (!savedRecord) {
      return { merged, restoredKeys };
    }

    const projEdits = savedRecord.projectEdits || {};
    for (const [k, v] of Object.entries(projEdits)) {
      if (v !== undefined && !isDesignScopedField(k)) {
        merged[k] = v;
        restoredKeys.push(k);
      }
    }

    const desEdits = (designUid && savedRecord.designEdits && savedRecord.designEdits[designUid]) || {};
    for (const [k, v] of Object.entries(desEdits)) {
      if (v !== undefined) {
        merged[k] = v;
        if (!restoredKeys.includes(k)) restoredKeys.push(k);
      }
    }

    // Keep "Other" text consistent with its parent choice
    if (merged.roofType !== 'Other') merged.roofTypeOther = '';
    if (merged.electricityDistributor !== 'Other') merged.electricityDistributorOther = '';

    return { merged, restoredKeys };
  }

  const api = {
    parsePylonUrl,
    formatDateAU,
    formatCurrencyCents,
    selectDesign,
    mapPylonToForm,
    fetchProject,
    fetchDesignDatasheets,
    buildDesignSummaryLabel,
    buildPdfFilename,
    isDesignScopedField,
    mergeSavedProjectData,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.PylonMapper = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
