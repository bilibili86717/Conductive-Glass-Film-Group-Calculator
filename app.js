/* ========================================================================
 * 导电膜玻璃分组计算器 - 核心逻辑
 * ======================================================================== */

(function () {
  'use strict';

  // ========== 1. 常量配置 ==========
  const CONFIG = {
    AREA_CONVERSION: 1000000,   // mm² → m² 换算系数
    DEVIATION_WARN: 15,          // 阻值偏差告警阈值 (%)
    POWER_PER_M2_WARN: 900,      // 每平方米功率告警阈值 (W/m²)
    MAX_GROUP: 100,
    MIN_GROUP: 1,
    STORAGE_KEY: 'conductive_glass_calc_v1' // localStorage key
  };

  // ========== 2. 全局状态 ==========
  const state = {
    inputs: {},
    results: {},
    log: [],
    originalValues: {},
    hasInstallPrompt: false,
    installPromptEvent: null
  };

  // ========== 3. 工具函数 ==========
  const $ = (id) => document.getElementById(id);

  const getNum = (el) => {
    if (!el) return null;
    const v = parseFloat(el.value);
    return (!isNaN(v) && isFinite(v)) ? v : null;
  };

  const fmt = (v, d) => {
    if (v === null || v === undefined || isNaN(v) || !isFinite(v)) return '—';
    return Number(v).toFixed(d);
  };

  const now = () => {
    return new Date().toLocaleTimeString('zh-CN', { hour12: false });
  };

  // ========== 4. localStorage 持久化 ==========
  function saveToStorage() {
    const data = {
      projectName: $('projectName')?.value || '',
      voltage: $('voltage')?.value || '',
      power: $('power')?.value || '',
      powerPerM2: $('powerPerM2')?.value || '',
      busbarLayout: $('busbarLayout')?.value || 'length_gt_spacing',
      busbarLength: $('busbarLength')?.value || '',
      busbarSpacing: $('busbarSpacing')?.value || '',
      squareResistance: $('squareResistance')?.value || '',
      log: state.log.slice(-50) // 只保留最近50条
    };
    try {
      localStorage.setItem(CONFIG.STORAGE_KEY, JSON.stringify(data));
    } catch (e) {
      // 存储失败静默处理（如隐私模式）
    }
  }

  function loadFromStorage() {
    try {
      const raw = localStorage.getItem(CONFIG.STORAGE_KEY);
      if (!raw) return;
      const data = JSON.parse(raw);
      const fields = ['projectName', 'voltage', 'power', 'powerPerM2', 'busbarLayout', 'busbarLength', 'busbarSpacing', 'squareResistance'];
      fields.forEach(id => {
        const el = $(id);
        if (el && data[id] !== undefined) el.value = data[id];
      });
      if (data.log && Array.isArray(data.log)) {
        state.log = data.log;
        renderLog();
      }
    } catch (e) {
      // 解析失败静默处理
    }
  }

  function clearStorage() {
    try {
      localStorage.removeItem(CONFIG.STORAGE_KEY);
    } catch (e) { /* ignore */ }
  }

  // ========== 5. 输入解析 ==========
  function readInputs() {
    const inp = {
      projectName: ($('projectName')?.value || '').trim(),
      voltage: getNum($('voltage')),
      power: getNum($('power')),
      powerPerM2: getNum($('powerPerM2')),
      busbarLayout: $('busbarLayout')?.value || 'length_gt_spacing',
      busbarLength: getNum($('busbarLength')),
      busbarSpacing: getNum($('busbarSpacing')),
      squareResistance: getNum($('squareResistance'))
    };
    state.inputs = inp;
    return inp;
  }

  // ========== 6. 核心计算 ==========
  function calculate(manualGroupCount) {
    const inp = readInputs();

    const requiredOk =
      inp.voltage !== null && inp.voltage > 0 &&
      inp.busbarLength !== null && inp.busbarLength > 0 &&
      inp.busbarSpacing !== null && inp.busbarSpacing > 0 &&
      (inp.power !== null && inp.power > 0 || inp.powerPerM2 !== null && inp.powerPerM2 > 0) &&
      inp.squareResistance !== null && inp.squareResistance > 0;

    if (!requiredOk) {
      showWarning('请完整填写电压、长度、间距、方阻及功率（或每平方米功率）后再计算', 'info');
      clearResults();
      return null;
    }

    const { voltage, busbarLength, busbarSpacing, squareResistance, busbarLayout } = inp;

    // 加热面积
    const heatingArea = (busbarLength * busbarSpacing) / CONFIG.AREA_CONVERSION;

    // 功率与每平方米功率（双向计算）
    let power = inp.power;
    let powerPerM2 = inp.powerPerM2;
    if (power !== null && power > 0) {
      powerPerM2 = power / heatingArea;
    } else if (powerPerM2 !== null && powerPerM2 > 0) {
      power = powerPerM2 * heatingArea;
    }

    // 阻值
    const resistance = (voltage * voltage) / power;

    // 总面电阻（根据汇流条方式）
    let totalSurfaceResistance;
    if (busbarLayout === 'length_gt_spacing') {
      totalSurfaceResistance = busbarSpacing * squareResistance / busbarLength;
    } else {
      totalSurfaceResistance = busbarLength * squareResistance / busbarSpacing;
    }

    // 分组数
    let groupCount;
    if (manualGroupCount !== undefined && manualGroupCount > 0) {
      groupCount = Math.max(CONFIG.MIN_GROUP, Math.min(CONFIG.MAX_GROUP, Math.round(manualGroupCount)));
    } else {
      groupCount = Math.max(
        CONFIG.MIN_GROUP,
        Math.min(CONFIG.MAX_GROUP, Math.round(Math.sqrt(resistance / totalSurfaceResistance)))
      );
    }

    // 调整阻值与偏差
    const adjustedResistance = groupCount * groupCount * totalSurfaceResistance;
    const deviation = Math.abs(adjustedResistance - resistance) / resistance * 100;

    // 电流
    const current = voltage / resistance;

    // 汇流条参数
    const smallBusLength = busbarLength / groupCount;
    const smallBusCount = 2;
    let largeBusLength = null, largeBusCount = null;
    if (groupCount > 1) {
      largeBusLength = smallBusLength * 2;
      largeBusCount = groupCount - 1;
    }

    state.results = {
      heatingArea, power, powerPerM2, resistance,
      totalSurfaceResistance, groupCount, adjustedResistance,
      deviation, current, smallBusLength, smallBusCount,
      largeBusLength, largeBusCount
    };

    renderResults();
    renderWarnings(powerPerM2, deviation);
    saveToStorage();
    return state.results;
  }

  // ========== 7. 渲染结果（带闪烁动画） ==========
  function renderResults() {
    const r = state.results;
    const ids = [
      ['r-heating-area', r.heatingArea, 4],
      ['r-power-per-m2', r.powerPerM2, 2],
      ['r-resistance', r.resistance, 2],
      ['r-adjusted-resistance', r.adjustedResistance, 2],
      ['r-current', r.current, 2],
      ['r-total-surface-resistance', r.totalSurfaceResistance, 2],
      ['r-small-bus-length', r.smallBusLength, 1],
      ['r-small-bus-count', r.smallBusCount, 0],
      ['r-large-bus-length', r.largeBusLength, 1],
      ['r-large-bus-count', r.largeBusCount, 0]
    ];

    ids.forEach(([id, val, decimals]) => {
      const el = $(id);
      if (!el) return;
      el.textContent = val !== null ? fmt(val, decimals) : '—';
      // 添加更新闪烁
      el.classList.remove('result-updated');
      void el.offsetWidth; // 强制 reflow
      el.classList.add('result-updated');
    });

    // 阻值偏差
    const devEl = $('r-deviation');
    if (devEl) {
      devEl.textContent = r.deviation !== null ? fmt(r.deviation, 1) + '%' : '—%';
      devEl.classList.toggle('danger', r.deviation > CONFIG.DEVIATION_WARN);
      devEl.classList.remove('result-updated');
      void devEl.offsetWidth;
      devEl.classList.add('result-updated');
    }

    // 大组特殊处理
    $('r-large-bus-length').textContent = r.largeBusLength !== null ? fmt(r.largeBusLength, 1) : '无';
    $('r-large-bus-count').textContent = r.largeBusCount !== null ? r.largeBusCount : '无';

    // 分组数
    $('groupCountInput').value = r.groupCount;
  }

  function clearResults() {
    ['r-heating-area', 'r-power-per-m2', 'r-resistance', 'r-adjusted-resistance',
     'r-current', 'r-total-surface-resistance', 'r-deviation',
     'r-small-bus-length', 'r-small-bus-count', 'r-large-bus-length', 'r-large-bus-count'
    ].forEach(id => {
      const el = $(id);
      if (el) el.textContent = id === 'r-deviation' ? '—%' : '—';
    });
    $('r-deviation')?.classList.remove('danger');
    $('groupCountInput').value = '';
  }

  // ========== 8. 警告信息 ==========
  function renderWarnings(powerPerM2, deviation) {
    const box = $('warningBox');
    if (!box) return;
    const warnings = [];

    if (powerPerM2 > CONFIG.POWER_PER_M2_WARN) {
      warnings.push({
        text: `每平方米功率 ${fmt(powerPerM2, 2)} W/m² 超过 ${CONFIG.POWER_PER_M2_WARN} W/m²，建议加装温控器`,
        cls: 'warning'
      });
    }
    if (deviation > CONFIG.DEVIATION_WARN) {
      warnings.push({
        text: `阻值偏差 ${fmt(deviation, 1)}% 超过 ±${CONFIG.DEVIATION_WARN}%，建议调整分组数或汇流条参数`,
        cls: 'danger'
      });
    }

    if (warnings.length === 0) {
      box.classList.add('hidden');
      box.innerHTML = '';
    } else {
      box.classList.remove('hidden');
      box.className = `warning-box ${warnings[0].cls}`;
      // 抖动效果
      box.classList.remove('shake');
      void box.offsetWidth;
      box.classList.add('shake');
      box.innerHTML = warnings.map(w => `<div>⚠ ${w.text}</div>`).join('');
    }
  }

  function showWarning(msg, cls = 'danger') {
    const box = $('warningBox');
    if (!box) return;
    box.classList.remove('hidden', 'warning', 'danger', 'info');
    box.classList.add(`warning-box ${cls}`);
    box.classList.remove('shake');
    void box.offsetWidth;
    box.classList.add('shake');
    box.innerHTML = `<div>⚠ ${msg}</div>`;
  }

  // ========== 9. 调整记录 ==========
  function log(message) {
    state.log.push({ time: now(), msg: message });
    if (state.log.length > 100) state.log = state.log.slice(-100);
    renderLog();
    saveToStorage();
  }

  function renderLog() {
    const box = $('logBox');
    if (!box) return;
    if (state.log.length === 0) {
      box.innerHTML = '<p class="log-empty">暂无操作记录</p>';
      return;
    }
    box.innerHTML = state.log
      .slice(-30) // 最多显示最近30条
      .map(e => `<div class="log-entry"><span class="log-time">[${e.time}]</span><span class="log-action">${e.msg}</span></div>`)
      .join('');
    box.scrollTop = box.scrollHeight;
  }

  // ========== 10. 保存/恢复原始值 ==========
  function saveOriginal() {
    state.originalValues = {
      projectName: $('projectName')?.value || '',
      voltage: $('voltage')?.value || '',
      power: $('power')?.value || '',
      powerPerM2: $('powerPerM2')?.value || '',
      busbarLayout: $('busbarLayout')?.value || 'length_gt_spacing',
      busbarLength: $('busbarLength')?.value || '',
      busbarSpacing: $('busbarSpacing')?.value || '',
      squareResistance: $('squareResistance')?.value || ''
    };
  }

  function restoreOriginal() {
    if (Object.keys(state.originalValues).length === 0) {
      showWarning('没有可恢复的原始值', 'info');
      return;
    }
    Object.entries(state.originalValues).forEach(([id, val]) => {
      const el = $(id);
      if (el) el.value = val;
    });
    log('已恢复原始输入值');
    calculate();
  }

  // ========== 11. 参数调整功能 ==========
  function actionAdjustPower() {
    const v = getNum($('adjPower'));
    if (v === null || v <= 0) { showWarning('请输入有效的功率值', 'info'); return; }
    saveOriginal();
    $('power').value = v;
    $('adjPower').value = '';
    log(`调整功率为 ${v} W`);
    calculate();
  }

  function actionAdjustVoltage() {
    const v = getNum($('adjVoltage'));
    if (v === null || v <= 0) { showWarning('请输入有效的电压值', 'info'); return; }
    saveOriginal();
    $('voltage').value = v;
    $('adjVoltage').value = '';
    log(`调整电压为 ${v} V`);
    calculate();
  }

  function actionAdjustLength() {
    const v = getNum($('adjBusbarLength'));
    if (v === null || v <= 0) { showWarning('请输入有效的长度值', 'info'); return; }
    saveOriginal();
    $('busbarLength').value = v;
    $('adjBusbarLength').value = '';
    log(`调整汇流条长度为 ${v} mm`);
    calculate();
  }

  function actionAdjustSpacing() {
    const v = getNum($('adjBusbarSpacing'));
    if (v === null || v <= 0) { showWarning('请输入有效的间距值', 'info'); return; }
    saveOriginal();
    $('busbarSpacing').value = v;
    $('adjBusbarSpacing').value = '';
    log(`调整汇流条间距为 ${v} mm`);
    calculate();
  }

  function actionAdjustSquare() {
    const v = getNum($('adjSquareResistance'));
    if (v === null || v <= 0) { showWarning('请输入有效的方阻值', 'info'); return; }
    saveOriginal();
    $('squareResistance').value = v;
    $('adjSquareResistance').value = '';
    log(`调整方阻为 ${v} Ω/cm²`);
    calculate();
  }

  function actionAdjustPowerPerM2() {
    const v = getNum($('adjPowerPerM2'));
    const length = getNum($('busbarLength'));
    const spacing = getNum($('busbarSpacing'));
    if (v === null || v <= 0 || length === null || spacing === null) {
      showWarning('请先填写汇流条长度和间距，再输入有效的每平方米功率', 'info');
      return;
    }
    saveOriginal();
    const area = (length * spacing) / CONFIG.AREA_CONVERSION;
    const power = v * area;
    $('power').value = power.toFixed(2);
    $('adjPowerPerM2').value = '';
    log(`调整每平方米功率为 ${v} W/m² → 功率 ${power.toFixed(2)} W`);
    calculate();
  }

  function actionApplyGroup() {
    const v = getNum($('groupCountInput'));
    if (v === null || v < CONFIG.MIN_GROUP || v > CONFIG.MAX_GROUP) {
      showWarning(`分组数必须在 ${CONFIG.MIN_GROUP} 到 ${CONFIG.MAX_GROUP} 之间`, 'info');
      return;
    }
    saveOriginal();
    log(`手动设置分组数为 ${Math.round(v)}`);
    calculate(Math.round(v));
  }

  function actionGroupPlus() {
    const current = getNum($('groupCountInput')) || (state.results.groupCount || 1);
    const next = Math.min(CONFIG.MAX_GROUP, current + 1);
    $('groupCountInput').value = next;
    saveOriginal();
    log(`分组数 +1 → ${next}`);
    calculate(next);
  }

  function actionGroupMinus() {
    const current = getNum($('groupCountInput')) || (state.results.groupCount || 1);
    const next = Math.max(CONFIG.MIN_GROUP, current - 1);
    $('groupCountInput').value = next;
    saveOriginal();
    log(`分组数 −1 → ${next}`);
    calculate(next);
  }

  // ========== 12. 重置 ==========
  function actionReset() {
    ['projectName', 'voltage', 'power', 'powerPerM2', 'busbarLength', 'busbarSpacing', 'squareResistance',
     'adjPower', 'adjVoltage', 'adjBusbarLength', 'adjBusbarSpacing', 'adjSquareResistance', 'adjPowerPerM2',
     'groupCountInput'].forEach(id => { const el = $(id); if (el) el.value = ''; });
    const layout = $('busbarLayout');
    if (layout) layout.value = 'length_gt_spacing';
    state.log = [];
    state.results = {};
    state.originalValues = {};
    clearResults();
    renderLog();
    const box = $('warningBox');
    if (box) { box.classList.add('hidden'); box.innerHTML = ''; }
    clearStorage();
    log('已清空所有数据');
  }

  // ========== 13. 报告导出（修复 Word 中的 span 标签 bug） ==========
  function getReportData() {
    const inp = readInputs();
    const r = state.results;
    return {
      projectName: inp.projectName || '未命名项目',
      inputs: inp,
      results: r,
      timestamp: new Date().toLocaleString('zh-CN', { hour12: false }),
      dateStr: new Date().toISOString().slice(0, 10).replace(/-/g, '')
    };
  }

  async function saveFile(blob, defaultName, pickerTypes, successMsg, fallbackMsg) {
    try {
      if (window.showSaveFilePicker) {
        const handle = await window.showSaveFilePicker({
          suggestedName: defaultName,
          types: pickerTypes
        });
        const writable = await handle.createWritable();
        await writable.write(blob);
        await writable.close();
        alert(successMsg);
        log(`报告已保存：${defaultName}`);
        return;
      }
    } catch (err) {
      if (err && err.name === 'AbortError') return;
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = defaultName;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 300);
    alert(fallbackMsg);
    log(`报告已下载：${defaultName}`);
  }

  function exportToWord() {
    const d = getReportData();
    const r = d.results;
    if (!r || !r.heatingArea) {
      alert('请先完成计算再导出报告');
      return;
    }

    const layoutText = d.inputs.busbarLayout === 'length_gt_spacing' ? '长度大于间距' : '间距大于长度';
    const surfaceFormula = d.inputs.busbarLayout === 'length_gt_spacing'
      ? `${fmt(d.inputs.busbarSpacing, 1)} × ${fmt(d.inputs.squareResistance, 2)} / ${fmt(d.inputs.busbarLength, 1)}`
      : `${fmt(d.inputs.busbarLength, 1)} × ${fmt(d.inputs.squareResistance, 2)} / ${fmt(d.inputs.busbarSpacing, 1)}`;

    const warningSection = (r.powerPerM2 > CONFIG.POWER_PER_M2_WARN || r.deviation > CONFIG.DEVIATION_WARN)
      ? `<h2>五、警告信息</h2>
<div style="background:#fef2f2;border-left:4px solid #ef4444;padding:10px 14px;border-radius:4px;color:#991b1b;margin:8px 0;line-height:1.8">
${r.powerPerM2 > CONFIG.POWER_PER_M2_WARN ? `<div>⚠ 每平方米功率 ${fmt(r.powerPerM2, 2)} W/m² 超过 ${CONFIG.POWER_PER_M2_WARN} W/m²，建议加装温控器</div>` : ''}
${r.deviation > CONFIG.DEVIATION_WARN ? `<div>⚠ 阻值偏差 ${fmt(r.deviation, 1)}% 超过 ±${CONFIG.DEVIATION_WARN}%，建议调整分组数或汇流条参数</div>` : ''}
</div>`
      : '';

    const html = `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">
<head>
<meta charset="UTF-8">
<title>${d.projectName} - 导电膜玻璃分组计算报告</title>
<meta name=ProgId content=Word.Document>
<style>
body{font-family:"SimSun","宋体",serif;font-size:13px;line-height:1.7;color:#222}
.title{text-align:center;font-size:20px;font-weight:bold;margin-bottom:4px;color:#1d4ed8}
.meta{text-align:center;font-size:11px;color:#555;margin-bottom:16px}
h2{font-size:15px;border-bottom:2px solid #2563eb;padding-bottom:3px;margin-top:16px;margin-bottom:8px;color:#1d4ed8;font-weight:bold}
.param-row{display:grid;grid-template-columns:200px 1fr;padding:5px 10px;border-bottom:1px dashed #ccc}
.param-row:nth-child(odd){background:#f8fafc}
.param-label{color:#555}
.formula{font-family:"Consolas",monospace;background:#f1f5f9;padding:5px 10px;border-radius:3px;margin:5px 0;font-size:12px}
.conclusion-box{background:#ecfdf5;border-left:4px solid #10b981;padding:10px 14px;border-radius:4px;margin:8px 0;line-height:1.8}
.note{font-size:11px;color:#666;margin-top:18px;padding-top:8px;border-top:1px solid #ccc;text-align:center}
@page{margin:1.5cm 1.5cm}
</style>
</head>
<body>
<div class="title">${d.projectName} - 导电膜玻璃分组计算报告</div>
<div class="meta">报告生成时间：${d.timestamp}</div>

<h2>一、输入参数</h2>
<div class="param-row"><span class="param-label">项目名称</span><span>${d.projectName}</span></div>
<div class="param-row"><span class="param-label">客户输入电压 (V)</span><span>${fmt(d.inputs.voltage, 2)}</span></div>
<div class="param-row"><span class="param-label">客户要求功率 (W)</span><span>${fmt(d.inputs.power, 2)}</span></div>
<div class="param-row"><span class="param-label">汇流条方式</span><span>${layoutText}</span></div>
<div class="param-row"><span class="param-label">汇流条长度 (mm)</span><span>${fmt(d.inputs.busbarLength, 1)}</span></div>
<div class="param-row"><span class="param-label">汇流条间距 (mm)</span><span>${fmt(d.inputs.busbarSpacing, 1)}</span></div>
<div class="param-row"><span class="param-label">方阻 (Ω/cm²)</span><span>${fmt(d.inputs.squareResistance, 2)}</span></div>

<h2>二、计算过程</h2>
<p><b>1. 加热面积</b></p>
<div class="formula">加热面积 = 长度 × 间距 / 1,000,000 = ${fmt(d.inputs.busbarLength, 1)} × ${fmt(d.inputs.busbarSpacing, 1)} / 1,000,000 = ${fmt(r.heatingArea, 4)} m²</div>
<p><b>2. 每平方米功率</b></p>
<div class="formula">每平方米功率 = 功率 / 加热面积 = ${fmt(r.power, 2)} / ${fmt(r.heatingArea, 4)} = ${fmt(r.powerPerM2, 2)} W/m²</div>
<p><b>3. 阻值</b></p>
<div class="formula">阻值 = 电压² / 功率 = ${fmt(d.inputs.voltage, 2)}² / ${fmt(r.power, 2)} = ${fmt(r.resistance, 2)} Ω</div>
<p><b>4. 总面电阻</b>（汇流条方式：${layoutText}）</p>
<div class="formula">总面电阻 = ${surfaceFormula} = ${fmt(r.totalSurfaceResistance, 2)} Ω</div>
<p><b>5. 分组数</b></p>
<div class="formula">分组数 = √(阻值 / 总面电阻) = √(${fmt(r.resistance, 2)} / ${fmt(r.totalSurfaceResistance, 2)}) = ${r.groupCount}（四舍五入）</div>
<p><b>6. 调整阻值</b></p>
<div class="formula">调整阻值 = 分组数² × 总面电阻 = ${r.groupCount}² × ${fmt(r.totalSurfaceResistance, 2)} = ${fmt(r.adjustedResistance, 2)} Ω</div>
<p><b>7. 阻值偏差</b></p>
<div class="formula">阻值偏差 = |调整阻值 − 阻值| / 阻值 × 100% = ${fmt(r.deviation, 1)}%</div>
<p><b>8. 电流</b></p>
<div class="formula">电流 = 电压 / 阻值 = ${fmt(d.inputs.voltage, 2)} / ${fmt(r.resistance, 2)} = ${fmt(r.current, 2)} A</div>
<p><b>9. 汇流条参数</b></p>
<div class="formula">小组汇流条长度 = 总长 / 组数 = ${fmt(d.inputs.busbarLength, 1)} / ${r.groupCount} = ${fmt(r.smallBusLength, 1)} mm</div>
<div class="formula">小组汇流条数量 = 2</div>
<div class="formula">大组汇流条：${r.largeBusLength !== null
  ? `长度 = ${fmt(r.largeBusLength, 1)} mm，数量 = ${r.largeBusCount}`
  : '组数为 1，无大组汇流条'}</div>

<h2>三、计算结果汇总</h2>
<div class="param-row"><span class="param-label">加热面积 (m²)</span><span><b>${fmt(r.heatingArea, 4)}</b></span></div>
<div class="param-row"><span class="param-label">每平方米功率 (W/m²)</span><span><b>${fmt(r.powerPerM2, 2)}</b></span></div>
<div class="param-row"><span class="param-label">阻值 (Ω)</span><span><b>${fmt(r.resistance, 2)}</b></span></div>
<div class="param-row"><span class="param-label">调整阻值 (Ω)</span><span><b>${fmt(r.adjustedResistance, 2)}</b></span></div>
<div class="param-row"><span class="param-label">总面电阻 (Ω)</span><span><b>${fmt(r.totalSurfaceResistance, 2)}</b></span></div>
<div class="param-row"><span class="param-label">分组数</span><span><b>${r.groupCount}</b></span></div>
<div class="param-row"><span class="param-label">阻值偏差 (%)</span><span><b>${fmt(r.deviation, 1)}%</b></span></div>
<div class="param-row"><span class="param-label">电流 (A)</span><span><b>${fmt(r.current, 2)}</b></span></div>
<div class="param-row"><span class="param-label">小组汇流条长度 (mm)</span><span><b>${fmt(r.smallBusLength, 1)}</b></span></div>
<div class="param-row"><span class="param-label">小组汇流条数量</span><span><b>${r.smallBusCount}</b></span></div>
<div class="param-row"><span class="param-label">大组汇流条长度 (mm)</span><span><b>${r.largeBusLength !== null ? fmt(r.largeBusLength, 1) : '无'}</b></span></div>
<div class="param-row"><span class="param-label">大组汇流条数量</span><span><b>${r.largeBusCount !== null ? r.largeBusCount : '无'}</b></span></div>

<h2>四、结论与建议</h2>
<div class="conclusion-box">
  根据输入参数，建议分为 <b>${r.groupCount}</b> 组。<br>
  调整后阻值为 <b>${fmt(r.adjustedResistance, 2)} Ω</b>，与目标阻值偏差 <b>${fmt(r.deviation, 1)}%</b>。<br>
  ${r.deviation > CONFIG.DEVIATION_WARN ? '<span style="color:#ef4444">⚠ 偏差超过 ±15%，建议调整分组数或汇流条参数</span>' : '偏差在 ±15% 以内，参数合理。'}
</div>

${warningSection}

<div class="note">
  本计算结果仅供参考，实际应用请结合现场情况复核。
</div>
</body>
</html>`;

    const blob = new Blob(['\ufeff' + html], { type: 'application/msword;charset=utf-8' });
    saveFile(
      blob,
      `${d.projectName}_计算报告_${d.dateStr}.doc`,
      [{ description: 'Word 文档', accept: { 'application/msword': ['.doc'] } }],
      '报告已保存到您选择的目录',
      '报告已开始下载（请用 Microsoft Word / WPS 打开）'
    );
  }

  function exportToPDF() {
    const d = getReportData();
    const r = d.results;
    if (!r || !r.heatingArea) {
      alert('请先完成计算再导出报告');
      return;
    }

    const layoutText = d.inputs.busbarLayout === 'length_gt_spacing' ? '长度大于间距' : '间距大于长度';
    const surfaceFormula = d.inputs.busbarLayout === 'length_gt_spacing'
      ? `${fmt(d.inputs.busbarSpacing, 1)} × ${fmt(d.inputs.squareResistance, 2)} / ${fmt(d.inputs.busbarLength, 1)}`
      : `${fmt(d.inputs.busbarLength, 1)} × ${fmt(d.inputs.squareResistance, 2)} / ${fmt(d.inputs.busbarSpacing, 1)}`;

    const warningSection = (r.powerPerM2 > CONFIG.POWER_PER_M2_WARN || r.deviation > CONFIG.DEVIATION_WARN)
      ? `<h2>五、警告信息</h2>
<div style="background:#fef2f2;border-left:4px solid #ef4444;padding:10px 14px;border-radius:4px;margin:8px 0;line-height:1.8;color:#991b1b">
${r.powerPerM2 > CONFIG.POWER_PER_M2_WARN ? `<div>⚠ 每平方米功率 ${fmt(r.powerPerM2, 2)} W/m² 超过 ${CONFIG.POWER_PER_M2_WARN} W/m²，建议加装温控器</div>` : ''}
${r.deviation > CONFIG.DEVIATION_WARN ? `<div>⚠ 阻值偏差 ${fmt(r.deviation, 1)}% 超过 ±${CONFIG.DEVIATION_WARN}%，建议调整分组数或汇流条参数</div>` : ''}
</div>`
      : '';

    const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${d.projectName} - 导电膜玻璃分组计算报告</title>
<style>
html,body,div,p,h1,h2,h3{margin:0;padding:0;box-sizing:border-box}
body{font-family:"SimSun","宋体",serif;color:#222;line-height:1.7;font-size:13px;background:#fff;padding:20px 30px;max-width:800px;margin:0 auto}
.toolbar{position:sticky;top:0;display:flex;gap:12px;padding:12px 16px;background:#2563eb;color:#fff;border-radius:6px;margin-bottom:20px;z-index:100}
.toolbar button{border:none;padding:8px 16px;border-radius:6px;font-size:14px;font-weight:bold;cursor:pointer}
.toolbar .back{background:#1e3a8a;color:#fff}
.toolbar .primary{background:#10b981;color:#fff}
.title{text-align:center;font-size:22px;font-weight:bold;margin-bottom:4px;color:#1d4ed8}
.meta{text-align:center;font-size:12px;color:#555;margin-bottom:4px}
.signature{text-align:center;font-size:11px;color:#333;margin:8px 0 14px;letter-spacing:1px}
h2{font-size:15px;border-bottom:2px solid #2563eb;padding-bottom:3px;margin-top:16px;margin-bottom:8px;color:#1d4ed8;font-weight:bold}
.param-row{display:grid;grid-template-columns:200px 1fr;padding:5px 10px;border-bottom:1px dashed #ccc}
.param-row:nth-child(odd){background:#f8fafc}
.param-label{color:#555}
.formula{font-family:"Consolas",monospace;background:#f1f5f9;padding:5px 10px;border-radius:4px;margin:5px 0;font-size:12px;line-height:1.8}
.conclusion-box{background:#ecfdf5;border-left:4px solid #10b981;padding:10px 14px;border-radius:4px;margin:8px 0;line-height:1.8}
.note{font-size:11px;color:#666;margin-top:18px;padding-top:8px;border-top:1px solid #ccc;text-align:center}
@media print{.toolbar{display:none!important}body{padding:0}}
@page{margin:1.5cm 1.5cm;size:A4}
</style>
</head>
<body onkeydown="if(event.key==='Escape'){history.back();}">
<div class="toolbar">
  <button class="back" onclick="window.history.back()">← 返回计算器</button>
  <button class="primary" onclick="window.print()">🖨 打印 / 导出PDF</button>
</div>
<div class="title">${d.projectName} - 导电膜玻璃分组计算报告</div>
<div class="meta">报告生成时间：${d.timestamp}</div>
<div class="signature">导电膜玻璃分组计算器</div>

<h2>一、输入参数</h2>
<div class="param-row"><span class="param-label">项目名称</span><span>${d.projectName}</span></div>
<div class="param-row"><span class="param-label">客户输入电压 (V)</span><span>${fmt(d.inputs.voltage, 2)}</span></div>
<div class="param-row"><span class="param-label">客户要求功率 (W)</span><span>${fmt(d.inputs.power, 2)}</span></div>
<div class="param-row"><span class="param-label">汇流条方式</span><span>${layoutText}</span></div>
<div class="param-row"><span class="param-label">汇流条长度 (mm)</span><span>${fmt(d.inputs.busbarLength, 1)}</span></div>
<div class="param-row"><span class="param-label">汇流条间距 (mm)</span><span>${fmt(d.inputs.busbarSpacing, 1)}</span></div>
<div class="param-row"><span class="param-label">方阻 (Ω/cm²)</span><span>${fmt(d.inputs.squareResistance, 2)}</span></div>

<h2>二、计算过程</h2>
<p><b>1. 加热面积</b></p>
<div class="formula">加热面积 = 长度 × 间距 / 1,000,000 = ${fmt(d.inputs.busbarLength, 1)} × ${fmt(d.inputs.busbarSpacing, 1)} / 1,000,000 = ${fmt(r.heatingArea, 4)} m²</div>
<p><b>2. 每平方米功率</b></p>
<div class="formula">每平方米功率 = 功率 / 加热面积 = ${fmt(r.power, 2)} / ${fmt(r.heatingArea, 4)} = ${fmt(r.powerPerM2, 2)} W/m²</div>
<p><b>3. 阻值</b></p>
<div class="formula">阻值 = 电压² / 功率 = ${fmt(d.inputs.voltage, 2)}² / ${fmt(r.power, 2)} = ${fmt(r.resistance, 2)} Ω</div>
<p><b>4. 总面电阻</b>（汇流条方式：${layoutText}）</p>
<div class="formula">总面电阻 = ${surfaceFormula} = ${fmt(r.totalSurfaceResistance, 2)} Ω</div>
<p><b>5. 分组数</b></p>
<div class="formula">分组数 = √(阻值 / 总面电阻) = √(${fmt(r.resistance, 2)} / ${fmt(r.totalSurfaceResistance, 2)}) = ${r.groupCount}（四舍五入）</div>
<p><b>6. 调整阻值</b></p>
<div class="formula">调整阻值 = 分组数² × 总面电阻 = ${r.groupCount}² × ${fmt(r.totalSurfaceResistance, 2)} = ${fmt(r.adjustedResistance, 2)} Ω</div>
<p><b>7. 阻值偏差</b></p>
<div class="formula">阻值偏差 = |调整阻值 − 阻值| / 阻值 × 100% = ${fmt(r.deviation, 1)}%</div>
<p><b>8. 电流</b></p>
<div class="formula">电流 = 电压 / 阻值 = ${fmt(d.inputs.voltage, 2)} / ${fmt(r.resistance, 2)} = ${fmt(r.current, 2)} A</div>
<p><b>9. 汇流条参数</b></p>
<div class="formula">小组汇流条长度 = 总长 / 组数 = ${fmt(d.inputs.busbarLength, 1)} / ${r.groupCount} = ${fmt(r.smallBusLength, 1)} mm</div>
<div class="formula">小组汇流条数量 = 2</div>
<div class="formula">大组汇流条：${r.largeBusLength !== null
  ? `长度 = ${fmt(r.largeBusLength, 1)} mm，数量 = ${r.largeBusCount}`
  : '组数为 1，无大组汇流条'}</div>

<h2>三、计算结果汇总</h2>
<div class="param-row"><span class="param-label">加热面积 (m²)</span><span><b>${fmt(r.heatingArea, 4)}</b></span></div>
<div class="param-row"><span class="param-label">每平方米功率 (W/m²)</span><span><b>${fmt(r.powerPerM2, 2)}</b></span></div>
<div class="param-row"><span class="param-label">阻值 (Ω)</span><span><b>${fmt(r.resistance, 2)}</b></span></div>
<div class="param-row"><span class="param-label">调整阻值 (Ω)</span><span><b>${fmt(r.adjustedResistance, 2)}</b></span></div>
<div class="param-row"><span class="param-label">总面电阻 (Ω)</span><span><b>${fmt(r.totalSurfaceResistance, 2)}</b></span></div>
<div class="param-row"><span class="param-label">分组数</span><span><b>${r.groupCount}</b></span></div>
<div class="param-row"><span class="param-label">阻值偏差 (%)</span><span><b style="color:${r.deviation > CONFIG.DEVIATION_WARN ? '#ef4444' : '#1e293b'}">${fmt(r.deviation, 1)}%</b></span></div>
<div class="param-row"><span class="param-label">电流 (A)</span><span><b>${fmt(r.current, 2)}</b></span></div>
<div class="param-row"><span class="param-label">小组汇流条长度 (mm)</span><span><b>${fmt(r.smallBusLength, 1)}</b></span></div>
<div class="param-row"><span class="param-label">小组汇流条数量</span><span><b>${r.smallBusCount}</b></span></div>
<div class="param-row"><span class="param-label">大组汇流条长度 (mm)</span><span><b>${r.largeBusLength !== null ? fmt(r.largeBusLength, 1) : '无'}</b></span></div>
<div class="param-row"><span class="param-label">大组汇流条数量</span><span><b>${r.largeBusCount !== null ? r.largeBusCount : '无'}</b></span></div>

<h2>四、结论与建议</h2>
<div class="conclusion-box">
  根据输入参数，建议分为 <b>${r.groupCount}</b> 组。<br>
  调整后阻值为 <b>${fmt(r.adjustedResistance, 2)} Ω</b>，与目标阻值偏差 <b>${fmt(r.deviation, 1)}%</b>。<br>
  ${r.deviation > CONFIG.DEVIATION_WARN ? '<span style="color:#ef4444">⚠ 偏差超过 ±15%，建议调整分组数或汇流条参数</span>' : '偏差在 ±15% 以内，参数合理。'}
</div>

${warningSection}

<div class="note">
  本计算结果仅供参考，实际应用请结合现场情况复核。
</div>
</body>
</html>`;

    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    window.location.href = url;
  }

  // ========== 14. PWA 安装提示 ==========
  function setupPWAInstall() {
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      state.installPromptEvent = e;
      state.hasInstallPrompt = true;
      const banner = $('installBanner');
      if (banner) {
        banner.classList.remove('hidden');
      }
    });

    window.addEventListener('appinstalled', () => {
      const banner = $('installBanner');
      if (banner) banner.classList.add('hidden');
      state.hasInstallPrompt = false;
      state.installPromptEvent = null;
      log('PWA 应用安装成功');
    });

    $('btnInstall')?.addEventListener('click', async () => {
      if (!state.installPromptEvent) return;
      await state.installPromptEvent.prompt();
      state.installPromptEvent = null;
      state.hasInstallPrompt = false;
      const banner = $('installBanner');
      if (banner) banner.classList.add('hidden');
    });

    $('btnDismissInstall')?.addEventListener('click', () => {
      const banner = $('installBanner');
      if (banner) banner.classList.add('hidden');
      state.hasInstallPrompt = false;
    });
  }

  // ========== 15. 键盘快捷键 ==========
  function setupKeyboardShortcuts() {
    document.addEventListener('keydown', (e) => {
      // Ctrl/Cmd + Enter → 计算
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        calculate();
        e.preventDefault();
      }
      // Escape → 隐藏警告
      if (e.key === 'Escape') {
        const box = $('warningBox');
        if (box && !box.classList.contains('hidden')) {
          box.classList.add('hidden');
          box.innerHTML = '';
        }
      }
      // Ctrl/Cmd + R → 重置（带确认）
      if ((e.ctrlKey || e.metaKey) && e.key === 'r' && !e.shiftKey) {
        // 防止浏览器刷新
      }
    });
  }

  // ========== 16. 事件绑定 ==========
  function bindEvents() {
    // 主按钮
    $('btnCalculate')?.addEventListener('click', () => calculate());
    $('btnReset')?.addEventListener('click', () => {
      if (confirm('确定要清空所有输入和计算结果吗？')) actionReset();
    });
    $('btnRestore')?.addEventListener('click', restoreOriginal);
    $('btnClearLog')?.addEventListener('click', () => { state.log = []; renderLog(); saveToStorage(); });

    // 分组数 ± 按钮
    $('btnGroupPlus')?.addEventListener('click', actionGroupPlus);
    $('btnGroupMinus')?.addEventListener('click', actionGroupMinus);
    $('btnApplyGroup')?.addEventListener('click', actionApplyGroup);

    // 调整按钮
    document.querySelectorAll('[data-action]').forEach(btn => {
      btn.addEventListener('click', () => {
        const action = btn.getAttribute('data-action');
        const map = {
          'adjust-power': actionAdjustPower,
          'adjust-voltage': actionAdjustVoltage,
          'adjust-length': actionAdjustLength,
          'adjust-spacing': actionAdjustSpacing,
          'adjust-square': actionAdjustSquare,
          'adjust-power-per-m2': actionAdjustPowerPerM2
        };
        if (map[action]) map[action]();
      });
    });

    // 导出按钮
    $('btnExportWord')?.addEventListener('click', exportToWord);
    $('btnExportPDF')?.addEventListener('click', exportToPDF);

    // 回车键触发计算
    document.querySelectorAll('input[type="number"]').forEach(input => {
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          calculate();
        }
      });
    });

    // 输入时自动保存（防抖）
    let saveTimer;
    const inputFields = ['projectName', 'voltage', 'power', 'powerPerM2', 'busbarLayout', 'busbarLength', 'busbarSpacing', 'squareResistance'];
    inputFields.forEach(id => {
      const el = $(id);
      if (el) {
        el.addEventListener('input', () => {
          clearTimeout(saveTimer);
          saveTimer = setTimeout(saveToStorage, 800);
        });
      }
    });
  }

  // ========== 17. Service Worker 注册 ==========
  function registerSW() {
    if ('serviceWorker' in navigator) {
      window.addEventListener('load', () => {
        navigator.serviceWorker.register('./sw.js').catch(() => {
          // 离线环境下静默失败
        });
      });
    }
  }

  // ========== 18. 启动 ==========
  document.addEventListener('DOMContentLoaded', () => {
    bindEvents();
    setupPWAInstall();
    setupKeyboardShortcuts();
    registerSW();
    renderLog();
    loadFromStorage(); // 从 localStorage 恢复上次输入
  });
})();
