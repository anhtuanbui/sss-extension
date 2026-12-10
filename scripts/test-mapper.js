const assert = require('assert');
const fs = require('fs');
const path = require('path');
const PDFLib = require('../lib/pdf-lib.min.js');
const PylonMapper = require('../src/pylon-mapper');
const PdfFiller = require('../src/pdf-filler');

async function runTests() {
  const rootDir = path.join(__dirname, '..');

  // 1. Validate manifest.json, version sync, and all referenced files
  const manifest = JSON.parse(fs.readFileSync(path.join(rootDir, 'manifest.json'), 'utf8'));
  const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
  assert.strictEqual(manifest.manifest_version, 3);
  assert.match(manifest.version, /^\d+\.\d+\.\d+$/, 'manifest.json version must be semver');
  assert.strictEqual(manifest.version, pkg.version, 'manifest.json and package.json versions must match');
  const filesToCheck = [
    manifest.background.service_worker,
    manifest.action.default_popup,
    ...Object.values(manifest.icons),
    ...Object.values(manifest.action.default_icon),
    ...manifest.content_scripts.flatMap((c) => c.js || []),
    ...manifest.web_accessible_resources.flatMap((r) => r.resources || []),
  ];
  for (const rel of filesToCheck) {
    const full = path.join(rootDir, rel);
    assert.ok(fs.existsSync(full), `Missing file referenced in manifest: ${rel}`);
  }
  console.log('✓ Manifest & all referenced extension files verified');

  // 2. URL parser tests
  assert.deepStrictEqual(
    PylonMapper.parsePylonUrl('https://app.getpylon.com/library/loCnOC37w/view/y56tbrMavQ'),
    { projectUid: 'loCnOC37w', designUid: 'y56tbrMavQ' }
  );
  assert.deepStrictEqual(
    PylonMapper.parsePylonUrl('https://app.getpylon.com/map/edit/loCnOC37w/y56tbrMavQ'),
    { projectUid: 'loCnOC37w', designUid: 'y56tbrMavQ' }
  );
  assert.deepStrictEqual(
    PylonMapper.parsePylonUrl('https://app.getpylon.com/library/loCnOC37w'),
    { projectUid: 'loCnOC37w', designUid: null }
  );
  assert.strictEqual(PylonMapper.parsePylonUrl('https://app.getpylon.com/library'), null);
  assert.strictEqual(PylonMapper.parsePylonUrl('https://google.com/library/abc'), null);
  console.log('✓ Pylon URL parser tests passed');

  // 3. Full mapping test matching real inspected Pylon project structure
  const mockProject = {
    uid: 'loCnOC37w',
    reference_number: 'IMR-0000-4228',
    customer_name: 'Thi Thu Hong Pham',
    customer_phone: '0452532130',
    customer_email: 'juliepham0111@gmail.com',
    site_address: '291 Polding St',
    site_city: 'Fairfield West',
    site_region_code: 'AU-NSW',
    site_zip: '2165',
    owner: { full_name: 'Alex Pham' },
    primary_design_uid: 'y56tbrMavQ',
    additional_properties: {
      builtin: {
        number_of_storeys: 1,
        building_classification: 'residential',
        roof_type: 'tile',
        power_phases: 'one',
      },
      locale: {
        aus: {
          energy_distributor: 'Endeavour Energy',
          energy_retailer: 'Origin',
          nmi_number: '43100981840',
        },
      },
    },
    designs: [
      {
        uid: 'y56tbrMavQ',
        summary: {
          size: 11.4,
          storage_size: 38.22,
          total_price: 1778000,
        },
        panel_info: [{ sku: 'panel-sku-1', count: 24, power: 475 }],
        settings: {
          installation_date: null,
          notes: 'Battery away from MSB',
          inverters: [{ sku: 'inv-sku-1', quantity: 1 }],
          storages: [{ sku: 'bat-sku-1', quantity: 1, enabled: true }],
          financing: { enabled: false },
          load_profile: { has_controlled_load: false },
          quote: {
            multipliers: {
              panel_total_quantity: 24,
              pv_total_kw: 11.4,
              inverter_total_quantity: 1,
              power_phases: 1,
            },
            line_items: [
              {
                automation: 'layout.panels',
                automation_id: 'panel-sku-1',
                description: 'Jinko Solar Tiger Neo III JKM475N-48QL6-DB (475W)',
                quantity: 24,
                price: 15000,
              },
              {
                automation: null,
                hidden: false,
                description: 'Blackout Protection\nReplace 9 x RCBO Type A Circuits $900',
                quantity: 1,
                price: 190000,
              },
            ],
          },
        },
      },
    ],
  };

  const mockDatasheets = {
    panels: {
      'panel-sku-1': {
        brand: 'Jinko Solar',
        line: 'Tiger Neo III',
        code: 'JKM475N-48QL6-DB',
        stc_pmax: 475,
      },
    },
    inverters: {
      'inv-sku-1': {
        short_name: 'FoxESS',
        series: 'Power Cube',
        model_number: 'PQ1-10.0',
        phases: 1,
        apparent_ac_power: 10000,
      },
    },
    batteries: {
      'bat-sku-1': {
        brand: 'FoxESS',
        model: 'EQ5500-L7',
        nominal_capacity: 38.22,
      },
    },
  };

  const design = PylonMapper.selectDesign(mockProject, 'y56tbrMavQ');
  const form = PylonMapper.mapPylonToForm(mockProject, design, mockDatasheets, {
    installationTeam: 'HT Electrical',
  });

  assert.strictEqual(form.referenceNumber, 'IMR-0000-4228');
  assert.strictEqual(form.bridgeSelect, '');
  assert.strictEqual(form.systemType, 'Solar + Battery');
  assert.strictEqual(form.installationTeam, 'HT Electrical');
  assert.strictEqual(form.saleBy, 'Alex Pham');
  assert.strictEqual(form.homeOwnerName, 'Thi Thu Hong Pham');
  assert.strictEqual(form.phoneNumber, '0452532130');
  assert.strictEqual(form.email, 'juliepham0111@gmail.com');
  assert.strictEqual(form.houseType, 'Single Storey');
  assert.strictEqual(form.propertyType, 'Residential');
  assert.strictEqual(form.roofType, 'Tiles');
  assert.strictEqual(form.installationAddress, '291 Polding St, Fairfield West NSW 2165');
  assert.strictEqual(form.electricityDistributor, 'Endeavour Energy');
  assert.strictEqual(form.electricityRetailer, 'Origin');
  assert.strictEqual(form.nmi, '43100981840');
  assert.strictEqual(form.existingPhases, '1');
  assert.strictEqual(form.proposedPhases, 'Single Phase');
  assert.strictEqual(form.offPeakHotWater, 'N');
  assert.strictEqual(form.switchboardUpgrade, 'Y');
  assert.strictEqual(form.totalPanels, '24');
  assert.strictEqual(form.systemSize, '11.4');
  assert.strictEqual(form.panelModel1, 'Jinko Solar Tiger Neo III JKM475N-48QL6-DB 475W');
  assert.strictEqual(form.totalInverters, '1');
  assert.strictEqual(form.batteryStorage, 'FoxESS EQ5500-L7 (38.22kWh)');
  assert.strictEqual(form.inverterBrand1, 'FoxESS');
  assert.strictEqual(form.inverterModel1, 'Power Cube PQ1-10.0 (10kW)');
  assert.strictEqual(form.totalPrice, '$17,780');
  assert.strictEqual(form.finance, 'N');
  assert.ok(form.extraByAlex.includes('Battery away from MSB'));
  assert.ok(form.extraByAlex.includes('Blackout Protection'));
  assert.strictEqual(PylonMapper.buildPdfFilename(form, 'refined'), 'SSS-Form_Thi-Thu-Hong-Pham_11.4kW.pdf');
  assert.strictEqual(PylonMapper.buildPdfFilename(form, 'classic'), 'SSS-Form_Thi-Thu-Hong-Pham_11.4kW_Classic.pdf');
  console.log('✓ PylonMapper field mapping assertions passed');

  // Verify Solar-only and Battery-only systemType auto-detection
  const solarOnlyDesign = {
    ...design,
    summary: { ...design.summary, storage_size: 0 },
    settings: { ...design.settings, storages: [] },
  };
  assert.strictEqual(
    PylonMapper.mapPylonToForm(mockProject, solarOnlyDesign, mockDatasheets).systemType,
    'Solar'
  );
  const batteryOnlyDesign = {
    ...design,
    summary: { ...design.summary, size: 0, storage_size: 38.22 },
    panel_info: [],
    settings: {
      ...design.settings,
      quote: { ...design.settings.quote, multipliers: { ...design.settings.quote.multipliers, panel_total_quantity: 0, pv_total_kw: 0 } },
    },
  };
  assert.strictEqual(
    PylonMapper.mapPylonToForm(mockProject, batteryOnlyDesign, mockDatasheets).systemType,
    'Battery'
  );

  // 3b. Saved project data merge tests (project-level vs design-level persistence)
  const savedRecord = {
    projectEdits: {
      bridgeSelect: 'Yes',
      dateOfBirth: '15/06/1982',
      driverLicenceNo: '24568910',
      landTitleType: 'Torrens',
      smartMeter: 'Y',
    },
    designEdits: {
      y56tbrMavQ: { systemType: 'Solar + Battery', stockOrdered: 'Y', extraByAlex: 'Custom saved note' },
      otherDesign: { systemType: 'Solar', stockOrdered: 'N', extraByAlex: 'Other design note' },
    },
  };
  const { merged, restoredKeys } = PylonMapper.mergeSavedProjectData(form, savedRecord, 'y56tbrMavQ');
  assert.strictEqual(merged.bridgeSelect, 'Yes');
  assert.strictEqual(merged.systemType, 'Solar + Battery');
  assert.strictEqual(merged.dateOfBirth, '15/06/1982');
  assert.strictEqual(merged.driverLicenceNo, '24568910');
  assert.strictEqual(merged.landTitleType, 'Torrens');
  assert.strictEqual(merged.smartMeter, 'Y');
  assert.strictEqual(merged.stockOrdered, 'Y');
  assert.strictEqual(merged.extraByAlex, 'Custom saved note');
  assert.strictEqual(merged.referenceNumber, 'IMR-0000-4228');
  assert.ok(restoredKeys.includes('bridgeSelect') && restoredKeys.includes('dateOfBirth') && restoredKeys.includes('stockOrdered'));

  // Switching to another design keeps projectEdits (bridgeSelect, DOB, licence, etc.) but swaps designEdits
  const switched = PylonMapper.mergeSavedProjectData(form, savedRecord, 'otherDesign').merged;
  assert.strictEqual(switched.bridgeSelect, 'Yes');
  assert.strictEqual(switched.systemType, 'Solar');
  assert.strictEqual(switched.dateOfBirth, '15/06/1982');
  assert.strictEqual(switched.stockOrdered, 'N');
  assert.strictEqual(switched.extraByAlex, 'Other design note');
  console.log('✓ Per-project save/restore merge tests passed');

  // 4. End-to-end PDF generation for BOTH Classic and Refined modes (with Unicode safety)
  const templateBytes = fs.readFileSync(path.join(rootDir, 'assets', 'solar-services-form.pdf'));
  const unicodeForm = {
    ...form,
    bridgeSelect: 'Yes',
    systemType: 'Solar + Battery',
    clientName: 'Nguyễn Thị Thu Hồng – “VIP”',
  };

  const classicBytes = await PdfFiller.fillSolarServicesPdf(templateBytes, unicodeForm, PDFLib, {
    style: 'classic',
  });
  assert.ok(classicBytes.length > 50000, 'Classic PDF bytes too small');
  const reloadedClassic = await PDFLib.PDFDocument.load(classicBytes);
  assert.strictEqual(reloadedClassic.getPageCount(), 1);

  const logoBytes = fs.readFileSync(path.join(rootDir, 'assets', 'sss-logo.png'));
  const refinedBytes = await PdfFiller.fillSolarServicesPdf(templateBytes, unicodeForm, PDFLib, {
    style: 'refined',
    logoBytes,
  });
  assert.ok(refinedBytes.length > 15000, 'Refined PDF with embedded logo bytes too small');
  const reloadedRefined = await PDFLib.PDFDocument.load(refinedBytes);
  assert.strictEqual(reloadedRefined.getPageCount(), 1);

  // Also test Refined PDF with minimal/blank fields & "Other" options
  const sparseRefinedBytes = await PdfFiller.generateRefinedPdf(
    {
      roofType: 'Other',
      roofTypeOther: 'Slate',
      electricityDistributor: 'Other',
      electricityDistributorOther: 'Essential Energy',
    },
    PDFLib
  );
  assert.ok(sparseRefinedBytes.length > 2500, 'Sparse Refined PDF bytes too small');
  console.log('✓ End-to-end Classic & Refined PDF generation & Unicode safety passed');
}

runTests().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
