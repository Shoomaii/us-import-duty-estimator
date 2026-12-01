import test from 'node:test';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import {
  MPF_SCHEDULES,
  allocateCentsProRata,
  analyzeBatchCsv,
  calculateShipment,
  getCbpSchedule,
  normalizeCountry,
  normalizeShippingMode,
} from '../src/duty_engine.mjs';

test('Entry-date versioning selects FY2026 vs FY2027 official CBP MPF schedule at Oct 1, 2026 boundary', () => {
  const fy26 = getCbpSchedule('2026-09-30');
  assert.equal(fy26.fiscalYear, 'FY2026');
  assert.equal(fy26.mpfFormalMin, 32.71);
  assert.equal(fy26.mpfFormalMax, 634.62);
  assert.equal(fy26.mpfInformalFee, 2.62);

  const fy27 = getCbpSchedule('2026-10-01');
  assert.equal(fy27.fiscalYear, 'FY2027');
  assert.equal(fy27.mpfFormalMin, 34.58);
  assert.equal(fy27.mpfFormalMax, 670.86);
  assert.equal(fy27.mpfInformalFee, 2.77);

  assert.throws(() => getCbpSchedule('2026-02-30'));
  assert.throws(() => getCbpSchedule('2026-13-01'));
});

test('China ocean formal shipment stacks MFN + Section 301 + FY2027 MPF + HMF accurately', () => {
  const res = calculateShipment({
    entryDate: '2026-11-25',
    presetId: 'cotton-tee',
    origin: 'CN',
    shippingMode: 'ocean',
    unitCost: 10,
    quantity: 1000,       // $10,000 customs value -> raw MPF $34.64 > $34.58 FY2027 floor
    freight: 800,
    insurance: 50,
    brokerFee: 150,
    extraTariffRate: 10,
    targetMarginPct: 60,
    currentRetailPrice: 25,
  });

  assert.equal(res.fiscalYear, 'FY2027');
  assert.equal(res.customsValue, 10000);
  assert.equal(res.entryType, 'formal');
  assert.equal(res.breakdown.mfnDuty, 1650);
  assert.equal(res.breakdown.sec301Duty, 750);
  assert.equal(res.breakdown.extraDuty, 1000);
  assert.equal(res.breakdown.mpfFee, 34.64);
  assert.equal(res.breakdown.hmfFee, 12.50);
  assert.equal(res.breakdown.totalDutiesAndFees, 3447.14);
  assert.equal(res.totalLandedCost, 14447.14);
  assert.equal(res.landedCostPerUnit, 14.45);
  assert.equal(res.recommendedDdpPrice, 36.12);
});

test('CBP MPF respects FY2027 floor ($34.58), cap ($670.86), and informal ($2.77), plus FY2026 historical boundary', () => {
  const lowFy27 = calculateShipment({
    entryDate: '2026-10-01',
    presetId: 'cotton-tee',
    origin: 'VN',
    shippingMode: 'air',
    unitCost: 30,
    quantity: 100, // $3,000 -> clamped to $34.58
  });
  assert.equal(lowFy27.breakdown.mpfFee, MPF_SCHEDULES.FY2027.mpfFormalMin);
  assert.equal(lowFy27.breakdown.hmfFee, 0);

  const highFy27 = calculateShipment({
    entryDate: '2026-10-01',
    presetId: 'cotton-tee',
    origin: 'VN',
    shippingMode: 'ocean',
    unitCost: 100,
    quantity: 3000, // $300,000 -> clamped to $670.86
  });
  assert.equal(highFy27.breakdown.mpfFee, MPF_SCHEDULES.FY2027.mpfFormalMax);

  const infFy27 = calculateShipment({
    entryDate: '2026-10-01',
    presetId: 'skincare',
    origin: 'KR',
    shippingMode: 'courier',
    unitCost: 10,
    quantity: 100,
  });
  assert.equal(infFy27.entryType, 'informal');
  assert.equal(infFy27.breakdown.mpfFee, MPF_SCHEDULES.FY2027.mpfInformalFee);

  const lowFy26 = calculateShipment({
    entryDate: '2026-09-30',
    presetId: 'cotton-tee',
    origin: 'VN',
    shippingMode: 'air',
    unitCost: 30,
    quantity: 100,
  });
  assert.equal(lowFy26.breakdown.mpfFee, MPF_SCHEDULES.FY2026.mpfFormalMin);
});

test('Hong Kong origin is preserved independently and NOT assessed China Section 301 (Codex High finding)', () => {
  assert.equal(normalizeCountry('HK'), 'HK');
  assert.equal(normalizeCountry('Hong Kong'), 'HK');

  const hkCables = calculateShipment({
    entryDate: '2026-11-25',
    presetId: 'usb-cables', // 2.6% MFN, 25% China Sec 301
    origin: 'HK',
    shippingMode: 'air',
    unitCost: 10,
    quantity: 100, // $1,000
  });
  assert.equal(hkCables.origin, 'HK');
  assert.equal(hkCables.rates.sec301, 0);
  assert.equal(hkCables.breakdown.sec301Duty, 0);
  assert.equal(hkCables.breakdown.mfnDuty, 26);
  assert.equal(hkCables.entryType, 'informal');
  assert.equal(hkCables.breakdown.mpfFee, 2.77);

  const cnCables = calculateShipment({
    entryDate: '2026-11-25',
    presetId: 'usb-cables',
    origin: 'CN',
    shippingMode: 'air',
    unitCost: 10,
    quantity: 100,
  });
  assert.equal(cnCables.breakdown.sec301Duty, 250);
  assert.equal(cnCables.entryType, 'formal');
});

test('Unknown HTS or unconfirmed 6-digit prefix fallback blocks export without manual MFN rate (Codex High finding)', () => {
  // Unrecognized HTS with no manual rate must fail
  const unknownCsv = 'SKU,Product,Origin,HTS,Unit Cost,Qty\nVN-1,Mystery Widget,VN,9999.88.77,10,100\n';
  const rUnknown = analyzeBatchCsv(unknownCsv, { isPro: true });
  assert.equal(rUnknown.errors.length, 1);
  assert.equal(rUnknown.exportBlocked, true);
  assert.equal(rUnknown.exportCsv, null);

  // Supplying explicit Base Rate allows export cleanly
  const manualCsv = 'SKU,Product,Origin,HTS,Unit Cost,Qty,Base Rate\nVN-1,Mystery Widget,VN,9999.88.77,10,100,4.5%\n';
  const rManual = analyzeBatchCsv(manualCsv, { isPro: true });
  assert.equal(rManual.errors.length, 0);
  assert.equal(rManual.exportBlocked, false);
  assert.equal(rManual.rows[0].breakdown.mfnDuty, 45);

  // 6-digit prefix-only match (6109.10.99 != 6109.10.00) must block unless explicitly confirmed or manual rate given
  const prefixCsv = 'SKU,Product,Origin,HTS,Unit Cost,Qty\nVN-2,Other Tee,VN,6109.10.99,10,100\n';
  const rPrefix = analyzeBatchCsv(prefixCsv, { isPro: true });
  assert.equal(rPrefix.errors.length, 1);
  assert.match(rPrefix.errors[0].message, /6-digit heading/);
  assert.equal(rPrefix.exportBlocked, true);
});

test('400-SKU consolidated entry allocates integer cents non-negatively and reconciles exactly (Codex Medium finding)', () => {
  const header = 'SKU,Product,Origin,HTS,Unit Cost,Qty,Mode';
  const lines = [header];
  for (let i = 1; i <= 400; i += 1) {
    lines.push(`SHIRT-${i},Cotton Tee ${i},VN,6109.10.00,1.00,1,air`);
  }
  // 400 x $1 = $400 non-Sec-301 consolidated entry -> informal $2.77 (277 cents across 400 equal rows!)
  const res = analyzeBatchCsv(lines.join('\n'), { isPro: true, entryBasis: 'consolidated', entryDate: '2026-11-25' });
  assert.equal(res.errors.length, 0);
  assert.equal(res.rows.length, 400);
  assert.equal(res.exportBlocked, false);
  for (const r of res.rows) {
    assert.ok(r.breakdown.mpfFee >= 0, `Negative MPF found: ${r.breakdown.mpfFee}`);
  }
  const sumMpfCents = res.rows.reduce((s, r) => s + Math.round(r.breakdown.mpfFee * 100), 0);
  assert.equal(sumMpfCents, 277);

  // Also test formal entry floor ($34.58 = 3458 cents across 400 rows of $10 = $4,000)
  const alloc = allocateCentsProRata(34.58, new Array(400).fill(10));
  assert.equal(alloc.every((v) => v >= 0), true);
  assert.equal(alloc.reduce((s, v) => s + Math.round(v * 100), 0), 3458);
});

test('USMCA preference, Sec 232 stacking, thousands commas, mode aliases, and CSV formula guard', () => {
  const usmca = calculateShipment({
    presetId: 'leather-bags', origin: 'MX', shippingMode: 'truck', unitCost: 50, quantity: 200, usmcaQualifying: true,
  });
  assert.equal(usmca.breakdown.mfnDuty, 0);
  assert.equal(usmca.breakdown.mpfFee, 0);

  const bolts = calculateShipment({
    entryDate: '2026-11-25', presetId: 'steel-bolts', origin: 'CN', shippingMode: 'ocean', unitCost: 5, quantity: 200,
  });
  assert.equal(bolts.breakdown.sec301Duty, 250);
  assert.equal(bolts.breakdown.sec232Duty, 250);
  assert.equal(bolts.breakdown.mpfFee, 34.58);

  assert.equal(normalizeShippingMode('Sea'), 'ocean');
  assert.equal(normalizeShippingMode('DHL'), 'courier');
  assert.equal(normalizeShippingMode('teleport'), '');

  const batchCsv = [
    'SKU,Product,Origin,HTS,Unit Cost,Qty,Freight,Mode,Retail Price,USMCA',
    '"=SUM(A1)","Heavy Tee",CN,6109.10.00,"$1,000.00","2",100,Sea,"$2,500.00",no',
    'S2,Bag,MX,4202.21.90,25.00,100,200,truck,110.00,yes',
  ].join('\n');
  const res = analyzeBatchCsv(batchCsv, { isPro: true, entryDate: '2026-11-25' });
  assert.equal(res.errors.length, 0);
  assert.ok(res.exportCsv.includes("'=SUM(A1)"));
  assert.equal(res.rows[0].shippingMode, 'ocean');
  assert.equal(res.rows[1].breakdown.mpfFee, 0);
});

test('Fuzz & 5k-SKU scale invariants: 200 randomized batches produce 0 NaNs, non-negative MPF, and exact FY2027 cap', () => {
  let rng = 20261126;
  const rand = () => ((rng = (rng * 1664525 + 1013904223) >>> 0) / 4294967296);
  const codes = ['CN', 'HK', 'VN', 'MX', 'CA', 'DE', 'KR', 'IN'];
  const htsList = ['6109.10.00', '8544.42.90', '9617.00.10', '7318.15.80', '3304.99.50', '4202.21.90'];
  const modes = ['ocean', 'air', 'courier', 'truck', 'Sea', 'DHL'];

  for (let c = 0; c < 200; c++) {
    const n = 1 + Math.floor(rand() * 40);
    const lines = ['SKU,Product,Origin,HTS,Unit Cost,Qty,Freight,Mode,Retail Price,USMCA'];
    for (let i = 0; i < n; i++) {
      lines.push(`S${i},Item ${i},${codes[Math.floor(rand() * codes.length)]},${htsList[Math.floor(rand() * htsList.length)]},${(0.5 + rand() * 200).toFixed(2)},${1 + Math.floor(rand() * 200)},${(rand() * 200).toFixed(2)},${modes[Math.floor(rand() * modes.length)]},${(20 + rand() * 300).toFixed(2)},${rand() < 0.25 ? 'yes' : 'no'}`);
    }
    const r = analyzeBatchCsv(lines.join('\n'), {
      isPro: true,
      entryBasis: rand() < 0.5 ? 'consolidated' : 'separate',
      entryDate: rand() < 0.5 ? '2026-11-25' : '2026-08-01',
      defaultBrokerFee: Math.round(rand() * 200),
    });
    assert.equal(r.errors.length, 0);
    for (const row of r.rows) {
      assert.ok(Number.isFinite(row.totalLandedCost) && row.totalLandedCost >= 0);
      assert.ok(Number.isFinite(row.breakdown.mpfFee) && row.breakdown.mpfFee >= 0);
    }
  }

  const bigLines = ['SKU,Product,Origin,HTS,Unit Cost,Qty,Freight,Mode,Retail Price,USMCA'];
  for (let i = 0; i < 5000; i++) {
    bigLines.push(`B-${i},Item ${i},VN,6109.10.00,10.00,10,5,ocean,35.00,no`);
  }
  const big = analyzeBatchCsv(bigLines.join('\n'), { isPro: true, entryBasis: 'consolidated', entryDate: '2026-11-25' });
  assert.equal(big.errors.length, 0);
  const totalMpfCents = big.rows.reduce((s, r) => s + Math.round(r.breakdown.mpfFee * 100), 0);
  assert.equal(totalMpfCents, 67086); // Exact FY2027 formal cap $670.86
});

test('Malformed and symbol-only CSV rates/money block export instead of collapsing to 0 (Codex 2026-11-30 finding)', () => {
  const header = 'SKU,Origin,HTS,Unit Cost,Qty,Base Rate';
  const makeCsv = (rate) => `${header}\nA,VN,0000.00.0000,100,10,${rate}\n`;

  // 1. Blank Base Rate on unknown HTS -> blocked
  const blank = analyzeBatchCsv(makeCsv(''), { isPro: true, defaultExtraTariffRate: 0 });
  assert.equal(blank.exportBlocked, true);
  assert.equal(blank.exportCsv, null);
  assert.equal(blank.runbookMd, null);
  assert.equal(blank.errors.length, 1);

  // 2. Lone '%' and other malformed tokens -> blocked (must NOT coerce to 0%)
  for (const badRate of ['%', ' % ', '%%', '$', '$%', '$7.5', '7.5%%', '.', '-', 'oops', '1e2', '0x10', '"1,2%"']) {
    const res = analyzeBatchCsv(makeCsv(badRate), { isPro: true, defaultExtraTariffRate: 0 });
    assert.equal(res.exportBlocked, true, `Expected exportBlocked=true for Base Rate ${badRate}`);
    assert.equal(res.exportCsv, null, `Expected exportCsv=null for Base Rate ${badRate}`);
    assert.equal(res.runbookMd, null, `Expected runbookMd=null for Base Rate ${badRate}`);
    assert.equal(res.rows.length, 0, `Expected 0 valid rows for Base Rate ${badRate}`);
    assert.match(res.errors[0].message, /Invalid Base MFN Rate/);
  }

  // 3. Explicit 0 and 0% -> accepted ($0 MFN duty)
  for (const zeroRate of ['0', '0%', '0.0%']) {
    const res = analyzeBatchCsv(makeCsv(zeroRate), { isPro: true, defaultExtraTariffRate: 0 });
    assert.equal(res.errors.length, 0, `Expected 0 errors for Base Rate "${zeroRate}"`);
    assert.equal(res.exportBlocked, false);
    assert.equal(res.rows.length, 1);
    assert.equal(res.rows[0].breakdown.mfnDuty, 0);
    assert.ok(res.exportCsv && res.runbookMd);
  }

  // 4. Valid 7.5% -> accepted ($75 MFN duty on $1,000 FOB)
  const validPct = analyzeBatchCsv(makeCsv('7.5%'), { isPro: true, defaultExtraTariffRate: 0 });
  assert.equal(validPct.errors.length, 0);
  assert.equal(validPct.exportBlocked, false);
  assert.equal(validPct.rows.length, 1);
  assert.equal(validPct.rows[0].breakdown.mfnDuty, 75);

  // 5. Symbol-only / cross-unit tokens in Unit Cost, Qty, Freight, Retail Price -> blocked
  const badMoneyCases = [
    ['Unit Cost "$"', 'SKU,Origin,HTS,Unit Cost,Qty,Base Rate\nA,VN,0000.00.0000,$,10,5%\n', /Invalid Unit Cost/],
    ['Unit Cost "5%"', 'SKU,Origin,HTS,Unit Cost,Qty,Base Rate\nA,VN,0000.00.0000,5%,10,5%\n', /Invalid Unit Cost/],
    ['Qty "$10"', 'SKU,Origin,HTS,Unit Cost,Qty,Base Rate\nA,VN,0000.00.0000,100,$10,5%\n', /Invalid Quantity/],
    ['Freight "$"', 'SKU,Origin,HTS,Unit Cost,Qty,Freight,Base Rate\nA,VN,0000.00.0000,100,10,$,5%\n', /Invalid Freight/],
    ['Retail Price "$"', 'SKU,Origin,HTS,Unit Cost,Qty,Retail Price,Base Rate\nA,VN,0000.00.0000,100,10,$,5%\n', /Invalid Retail Price/],
  ];
  for (const [label, csv, pattern] of badMoneyCases) {
    const res = analyzeBatchCsv(csv, { isPro: true });
    assert.equal(res.exportBlocked, true, `Expected exportBlocked=true for ${label}`);
    assert.match(res.errors[0].message, pattern);
  }
});

test('Built Offline Pro HTML blocks CSV and Runbook downloads on malformed "%" Base Rate and exports valid rates', () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const proHtmlPath = path.join(root, 'release', 'us-import-duty-estimator-pro.html');
  if (!fs.existsSync(proHtmlPath)) {
    execFileSync(process.execPath, [path.join(root, 'scripts', 'build.mjs')], { cwd: root });
  }
  assert.ok(fs.existsSync(proHtmlPath), 'Expected built Offline Pro HTML');
  const html = fs.readFileSync(proHtmlPath, 'utf8');
  const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(scriptMatch, 'Expected inline <script> in built Pro HTML');

  const elements = new Map();
  const makeEl = (id, initial = {}) => {
    const listeners = new Map();
    const classes = new Set();
    const el = {
      id,
      value: initial.value ?? '',
      checked: Boolean(initial.checked),
      disabled: Boolean(initial.disabled),
      textContent: '',
      innerHTML: '',
      dataset: initial.dataset || {},
      classList: {
        add: (c) => classes.add(c),
        remove: (c) => classes.delete(c),
        toggle: (c, force) => (force ? classes.add(c) : classes.delete(c)),
        contains: (c) => classes.has(c),
      },
      addEventListener: (type, fn) => {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      dispatch: (type, ev = {}) => {
        for (const fn of listeners.get(type) || []) fn(ev);
      },
      click: () => {
        if (el.disabled) return;
        for (const fn of listeners.get('click') || []) fn({});
      },
    };
    elements.set(id, el);
    return el;
  };

  for (const [id, val] of [
    ['presetSelect', 'cotton-tees'], ['originSelect', 'CN'], ['entryDate', '2026-11-25'],
    ['modeSelect', 'ocean'], ['unitCost', '8.50'], ['quantity', '500'], ['freight', '650'],
    ['insurance', '45'], ['brokerFee', '125'], ['mfnRate', '16.5'], ['sec301Rate', '7.5'],
    ['sec232Rate', '0'], ['extraRate', '10'], ['targetMargin', '60'], ['currentRetail', '28.00'],
    ['batchEntryDate', '2026-11-25'], ['batchEntryBasis', 'consolidated'], ['batchExtraRate', '0'],
    ['batchMargin', '60'], ['batchMode', 'ocean'], ['batchBroker', '0'], ['batchCsvText', ''],
  ]) {
    makeEl(id, { value: val });
  }
  for (const id of [
    'usmcaCheck', 'originNote', 'kpiUnitLanded', 'kpiDutyPerUnit', 'kpiRecPrice',
    'kpiCurrentMargin', 'kpiTotalTax', 'kpiEffRate', 'kpiTotalLanded', 'kpiEntryType',
    'breakdownLines', 'singleWarnings', 'panelSingle', 'panelBatch', 'batchAlerts',
    'batchSummary', 'batchTableWrap', 'batchTableBody', 'batchPager', 'batchPagerInfo',
    'btnMoreSkus', 'btnLoadSampleCsv', 'btnAnalyzeBatch', 'btnClearBatch', 'csvFileInput',
  ]) {
    makeEl(id);
  }
  const btnDlCsv = makeEl('btnDlCsv', { disabled: true });
  const btnDlRunbook = makeEl('btnDlRunbook', { disabled: true });

  const downloads = [];
  const blobContents = new Map();
  let blobSeq = 0;

  class FakeBlob {
    constructor(parts, opts = {}) {
      this.content = parts.join('');
      this.type = opts.type || '';
    }
  }

  const sandbox = {
    document: {
      getElementById: (id) => elements.get(id) || makeEl(id),
      querySelectorAll: () => [],
      createElement: () => {
        const a = { href: '', download: '', click: () => downloads.push({ download: a.download, content: blobContents.get(a.href) }) };
        return a;
      },
    },
    Blob: FakeBlob,
    URL: {
      createObjectURL: (blob) => {
        const u = `blob:test-${++blobSeq}`;
        blobContents.set(u, blob.content);
        return u;
      },
      revokeObjectURL: () => {},
    },
    FileReader: class {},
    setTimeout: (fn) => fn(),
  };

  vm.runInNewContext(scriptMatch[1], sandbox);

  const csvInput = elements.get('batchCsvText');
  const analyzeBtn = elements.get('btnAnalyzeBatch');

  // Lone '%' -> exports remain disabled & zero downloads
  csvInput.value = 'SKU,Origin,HTS,Unit Cost,Qty,Base Rate\nA,VN,0000.00.0000,100,10,%\n';
  analyzeBtn.click();
  assert.equal(btnDlCsv.disabled, true);
  assert.equal(btnDlRunbook.disabled, true);
  btnDlCsv.click();
  btnDlRunbook.click();
  assert.equal(downloads.length, 0);

  // Explicit 0 -> exports enabled with $0 MFN duty
  csvInput.value = 'SKU,Origin,HTS,Unit Cost,Qty,Base Rate\nA,VN,0000.00.0000,100,10,0\n';
  analyzeBtn.click();
  assert.equal(btnDlCsv.disabled, false);
  assert.equal(btnDlRunbook.disabled, false);

  // Valid 7.5% -> exports enabled and CSV contains 75.00 duty
  csvInput.value = 'SKU,Origin,HTS,Unit Cost,Qty,Base Rate\nA,VN,0000.00.0000,100,10,7.5%\n';
  analyzeBtn.click();
  assert.equal(btnDlCsv.disabled, false);
  assert.equal(btnDlRunbook.disabled, false);
  btnDlCsv.click();
  btnDlRunbook.click();
  assert.equal(downloads.length, 2);
  assert.equal(downloads[0].download, 'us-landed-cost-breakdown.csv');
  assert.match(downloads[0].content, /,75\.00,/);
  assert.equal(downloads[1].download, 'ddp-pricing-runbook.md');
});

test('Bugbot regressions: 6-digit prefix Sec 301/232, consolidated $0-SKU & mixed USMCA MPF, blank inputs, Broker Fee CSV, Markdown escape, RFC 4180 quotes, Free-build isolation', () => {
  // 1. 6-digit HTS + manual Base Rate preserves China Sec 301 & Sec 232 instead of silently zeroing
  const prefixBatch = analyzeBatchCsv(
    'SKU,Product,Origin,HTS,Unit Cost,Qty,Freight,Mode,Base Rate\nBOLT-1,Steel Bolts,CN,7318.15,5.00,100,50,ocean,0%\nCBL-1,USB Cable,CN,8544.42,2.00,500,50,air,2.6%\n',
    { isPro: true, defaultExtraTariffRate: 0 }
  );
  assert.equal(prefixBatch.errors.length, 0);
  assert.equal(prefixBatch.rows[0].rates.sec301, 25);
  assert.equal(prefixBatch.rows[0].rates.sec232, 25);
  assert.equal(prefixBatch.rows[0].entryType, 'formal');
  assert.equal(prefixBatch.rows[1].rates.sec301, 25);
  assert.equal(prefixBatch.rows[1].entryType, 'formal');

  // Explicit Sec 301 / Sec 232 CSV columns can override defaults cleanly
  const overrideBatch = analyzeBatchCsv(
    'SKU,Product,Origin,HTS,Unit Cost,Qty,Base Rate,Sec 301,Sec 232\nBOLT-1,Steel Bolts,CN,7318.15,5.00,100,0%,0%,0%\n',
    { isPro: true, defaultExtraTariffRate: 0 }
  );
  assert.equal(overrideBatch.errors.length, 0);
  assert.equal(overrideBatch.rows[0].rates.sec301, 0);
  assert.equal(overrideBatch.rows[0].rates.sec232, 0);

  // 2. Consolidated MPF gives $0.00 SKU zero weight when paid SKUs exist
  const zeroSample = analyzeBatchCsv(
    'SKU,Origin,HTS,Unit Cost,Qty,Mode\nFREE-SAMPLE,VN,6109.10.00,0.00,1,air\nPAID-MINI,VN,6109.10.00,0.10,1,air\n',
    { isPro: true, entryBasis: 'consolidated', entryDate: '2026-11-25' }
  );
  assert.equal(zeroSample.errors.length, 0);
  assert.equal(zeroSample.rows[0].breakdown.mpfFee, 0);
  assert.equal(zeroSample.rows[1].breakdown.mpfFee, 2.77);

  // 3. Mixed USMCA ($3k) + non-USMCA ($1k) consolidated entry uses aggregate $4k value -> formal entry ($34.58)
  const mixed = analyzeBatchCsv(
    'SKU,Origin,HTS,Unit Cost,Qty,Mode,USMCA\nMX-BAG,MX,4202.21.90,30,100,truck,yes\nVN-TEE,VN,6109.10.00,10,100,air,no\n',
    { isPro: true, entryBasis: 'consolidated', entryDate: '2026-11-25' }
  );
  assert.equal(mixed.errors.length, 0);
  assert.equal(mixed.rows[0].entryType, 'formal');
  assert.equal(mixed.rows[0].breakdown.mpfFee, 0);
  assert.equal(mixed.rows[1].entryType, 'formal');
  assert.equal(mixed.rows[1].breakdown.mpfFee, 34.58);

  // 4. Blank unitCost and blank defaultTargetMarginPct are rejected instead of coercing to 0
  assert.throws(() => calculateShipment({ unitCost: '', quantity: 10, origin: 'CN', presetId: 'cotton-tees' }), /Unit cost/);
  const blankMargin = analyzeBatchCsv('SKU,Origin,HTS,Unit Cost,Qty\nA,VN,6109.10.00,10,10\n', { isPro: true, defaultTargetMarginPct: '' });
  assert.equal(blankMargin.exportBlocked, true);
  assert.match(blankMargin.errors[0].message, /Target DDP Margin/);

  // 5. Broker Fee reconciles in exportCsv + summary, and Markdown injection is escaped in runbookMd
  const mdBroker = analyzeBatchCsv(
    'SKU,Product,Origin,HTS,Unit Cost,Qty,Freight,Mode,Retail Price\nTEE-1,"Shirt**\\n[Click](javascript:alert(1))",CN,6109.10.00,10,100,50,ocean,12\n',
    { isPro: true, defaultBrokerFee: 200 }
  );
  assert.equal(mdBroker.errors.length, 0);
  assert.equal(mdBroker.summary.totalBrokerFee, 200);
  assert.ok(mdBroker.exportCsv.includes('Broker Fee ($)'));
  assert.ok(mdBroker.exportCsv.includes(',200.00,'));
  assert.ok(!mdBroker.runbookMd.includes('[Click](javascript:alert(1))'));

  // 6. RFC 4180: leading space before quote succeeds; garbage after closing quote & ragged extra columns fail
  const leadSpace = analyzeBatchCsv('SKU,Product,Origin,HTS,Unit Cost,Qty\nS1, "Shirt, Blue",VN,6109.10.00,10,100\n', { isPro: true });
  assert.equal(leadSpace.errors.length, 0);
  assert.equal(leadSpace.rows[0].title, 'Shirt, Blue');
  const afterJunk = analyzeBatchCsv('SKU,Product,Origin,HTS,Unit Cost,Qty\nS1,"Shirt"junk,VN,6109.10.00,10,100\n', { isPro: true });
  assert.equal(afterJunk.exportBlocked, true);
  const ragged = analyzeBatchCsv('SKU,Product,Origin,HTS,Unit Cost,Qty\nS1,Shirt,Extra,VN,6109.10.00,10,100\n', { isPro: true });
  assert.equal(ragged.exportBlocked, true);

  // 7. Free public/index.html isolates engine inside IIFE and cannot be unlocked from global scope
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const freeHtml = fs.readFileSync(path.join(root, 'public', 'index.html'), 'utf8');
  const freeScript = freeHtml.match(/<script>([\s\S]*?)<\/script>/)[1];
  assert.ok(!freeScript.includes('btnDlCsv'));
  assert.ok(freeScript.includes('const exportBlocked = true;'));
});
