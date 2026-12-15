const SUPABASE_CONFIG = window.SUPABASE_CONFIG || {};
const supabaseClient = window.supabase && SUPABASE_CONFIG.url && SUPABASE_CONFIG.publishableKey
  ? window.supabase.createClient(SUPABASE_CONFIG.url, SUPABASE_CONFIG.publishableKey)
  : null;
const AUTH_EMAIL_DOMAIN = 'perf.zhengshangyou.com';
const AUTH_ROLES = ['内容一部', '内容二部', '内容三部', '编剧部'];

function usernameToEmail(username) {
  const value = String(username || '').trim().toLowerCase();
  if (value.includes('@')) return value;
  if (value === 'zhengshangyou') return 'owner@perf.zhengshangyou.com';
  return `${value}@${AUTH_EMAIL_DOMAIN}`;
}

const navItems = [
  ['company', '公司收益', '¥'],
  ['projects', '剧目收入', '▣'],
  ['production', '制作绩效', '✦'],
  ['writers', '编剧绩效', '✎'],
  ['mentoring', '制作带教', '♙'],
  ['leaders', '组长绩效', '♧'],
  ['copyright', '版权比例', '⚖'],
  ['imports', '导入与核对', '⇪']
];

const pageMeta = {
  company: ['公司收益', '数据导入后将在此展示年度收益、万播统计和分月趋势'],
  projects: ['剧目收入', '数据导入后将在此展示剧目可分成收入与信息明细'],
  production: ['制作绩效', '数据导入后将在此展示制作个人绩效和项目分账'],
  writers: ['编剧绩效', '数据导入后将在此展示编剧个人绩效和项目分账'],
  mentoring: ['制作带教', '数据导入后将在此管理带教关系和每月扣款分配'],
  leaders: ['组长绩效', '数据导入后将在此单独汇总组长个人绩效与组长绩效'],
  copyright: ['版权比例', '数据导入后将在此处理版权分成和特殊比例调整'],
  imports: ['导入与核对', '上传固定数据源，后续接入解析、入库与异常核对']
};

const state = {
  user: null,
  page: 'company',
  uploadFiles: [],
  importHistory: [],
  importRunning: false,
  importMessage: '',
  authMode: 'login',
  dataCache: new Map(),
  renderToken: 0,
  selectedMonth: '2026-10',
  copyrightDraft: null,
  projectRateDraft: null,
  tableSort: (() => { try { return JSON.parse(localStorage.getItem('perf-table-sort')) || {}; } catch { return {}; } })(),
  filterState: (() => { try { return JSON.parse(localStorage.getItem('perf-filter-state')) || {}; } catch { return {}; } })(),
  tablePage: (() => { try { return JSON.parse(localStorage.getItem('perf-table-page')) || {}; } catch { return {}; } })()
};

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[char]));
const canRead = page => state.user?.active === true && state.user.allowed_pages.includes(page);
const canWrite = flag => state.user?.active === true && !state.user.read_only && state.user[flag] === true;
const isAdmin = () => state.user?.role === 'admin' && canWrite('can_import');

let toastTimer;
function toast(message) {
  const element = $('#toast');
  element.textContent = message;
  element.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => element.classList.add('hidden'), 2400);
}

function visibleNav() {
  return navItems.filter(([key]) => canRead(key) && (key !== 'imports' || isAdmin()));
}

function renderApp() {
  $('#loginView').classList.add('hidden');
  $('#appView').classList.remove('hidden');
  $('#userName').textContent = state.user.name;
  $('#userRole').textContent = state.user.read_only ? '只读权限' : (state.user.can_edit_copyright ? '全部权限' : '管理权限');
  const nav = visibleNav();
  if (!nav.some(([key]) => key === state.page)) state.page = nav[0]?.[0] || 'projects';
  $('#nav').innerHTML = nav.map(([key, label, icon]) => `
    <button class="nav-item ${state.page === key ? 'active' : ''}" data-page="${key}" type="button">
      <span class="nav-icon">${icon}</span><span>${label}</span>
    </button>`).join('');
  $$('.nav-item').forEach(button => {
    button.onclick = () => { state.page = button.dataset.page; renderApp(); };
  });
  renderPage();
}

async function renderPage() {
  if (!visibleNav().some(([key]) => key === state.page)) return;
  const [title, subtitle] = pageMeta[state.page];
  $('#pageTitle').textContent = title;
  $('#pageSubtitle').textContent = subtitle;
  const content = $('#content');
  const token = ++state.renderToken;
  try {
    if (state.page === 'company') await renderCompanyData(content, token);
    else if (state.page === 'projects') await renderProjectsData(content, token);
    else if (state.page === 'production') await renderPerformanceData(content, 'production', token);
    else if (state.page === 'writers') await renderPerformanceData(content, 'writers', token);
    else if (state.page === 'mentoring') await renderMentoringData(content, token);
    else if (state.page === 'leaders') await renderLeadersData(content, token);
    else if (state.page === 'copyright') await renderCopyrightData(content, token);
    else if (state.page === 'imports') renderImports(content);
    else renderPlaceholder(content, state.page);
  } catch (error) {
    if (token !== state.renderToken) return;
    console.error(error);
    content.innerHTML = `<section class="panel"><div class="empty"><div><div class="empty-icon">!</div><h4>数据读取失败</h4><p>${escapeHtml(error?.message || '未知错误')}</p></div></div></section>`;
  }
}

function renderCompany(root) {
  root.innerHTML = `
    <section class="hero">
      <div>
        <span class="eyebrow-tag">框架已就绪 · 暂无业务数据</span>
        <h3>公司收益总览</h3>
        <p>系统已建立公司收益、剧目收入、制作绩效、编剧绩效、制作带教、组长绩效和版权调整等页面。导入数据后将自动填充。</p>
      </div>
      <div class="hero-actions">
        <button class="primary" type="button" data-go-imports>导入业务数据</button>
      </div>
    </section>
    <div class="kpi-grid">
      <div class="kpi"><span class="kpi-label">公司总收益</span><b class="kpi-value">—</b><small class="kpi-hint">等待账单数据</small></div>
      <div class="kpi"><span class="kpi-label">内容一部</span><b class="kpi-value">—</b><small class="kpi-hint">等待部门数据</small></div>
      <div class="kpi"><span class="kpi-label">内容二部</span><b class="kpi-value">—</b><small class="kpi-hint">等待部门数据</small></div>
      <div class="kpi"><span class="kpi-label">内容三部</span><b class="kpi-value">—</b><small class="kpi-hint">等待部门数据</small></div>
    </div>
    <section class="panel">
      <div class="panel-head"><div><h3>整体 / 类型万播统计</h3><p>数据导入后展示账单、播放量与万播收益</p></div></div>
      <div class="empty">
        <div>
          <div class="empty-icon">¥</div>
          <h4>暂无可展示的数据</h4>
          <p>先上传剧目信息、账单、播放量和花名册，系统再生成汇总。</p>
          <button class="ghost" type="button" data-go-imports>前往导入与核对</button>
        </div>
      </div>
    </section>
    <div class="two-col">
      <section class="panel"><div class="panel-head"><div><h3>部门分月趋势</h3><p>导入后按月份自动生成</p></div></div><div class="panel-body skeleton"><div class="skeleton-row"></div><div class="skeleton-row"></div><div class="skeleton-row"></div></div></section>
      <section class="panel"><div class="panel-head"><div><h3>数据准备状态</h3><p>当前为正式数据模式</p></div></div><div class="panel-body"><div class="rule-grid"><div class="rule-card"><b>业务数据</b><p>已接入</p></div><div class="rule-card"><b>绩效计算</b><p>已启用</p></div><div class="rule-card"><b>异常核对</b><p>暂无记录</p></div></div></div></section>
    </div>`;
  $$('[data-go-imports]').forEach(button => button.onclick = () => { state.page = 'imports'; renderApp(); });
}

function placeholderCopy(key) {
  const copies = {
    projects: ['等待剧目数据', '上传剧目信息、播放量和收益账单后，这里会展示每个剧目的收入明细。', '▣'],
    production: ['等待制作绩效数据', '上传剧目信息、多人合作表、花名册和账单后，这里会生成制作个人绩效。', '✦'],
    writers: ['等待编剧绩效数据', '上传剧目信息、编剧合作表、花名册和账单后，这里会生成编剧个人绩效。', '✎'],
    mentoring: ['等待带教登记表', '上传制作带教人员登记表后，这里会展示师徒关系和每月扣款分配。', '♙'],
    leaders: ['等待组长绩效数据', '剧目收入和个人绩效就绪后，这里会单独汇总组长绩效。', '♧'],
    copyright: ['等待版权分成数据', '上传版权结算信息和异常清单后，这里会展示需要处理的版权比例。', '⚖']
  };
  return copies[key] || ['暂无数据', '导入业务数据后开始使用。', '•'];
}

function renderPlaceholder(root, key) {
  const [title, description, icon] = placeholderCopy(key);
  root.innerHTML = `
    <section class="hero">
      <div>
        <span class="eyebrow-tag">数据管理系统</span>
        <h3>${pageMeta[key][0]}</h3>
        <p>${pageMeta[key][1]}。当前页面已建立，业务模块将在数据验收入库后逐步接入。</p>
      </div>
      <div class="hero-actions"><button class="primary" type="button" data-go-imports>导入数据</button></div>
    </section>
    <section class="panel">
      <div class="panel-head"><div><h3>${title}</h3><p>当前没有可计算或展示的记录</p></div></div>
      <div class="empty">
        <div>
          <div class="empty-icon">${icon}</div>
          <h4>${title}</h4>
          <p>${description}</p>
          <button class="ghost" type="button" data-go-imports>前往导入与核对</button>
        </div>
      </div>
    </section>`;
  $$('[data-go-imports]').forEach(button => button.onclick = () => { state.page = 'imports'; renderApp(); });
}


function classifySourceFile(name) {
  const value = String(name || '').toLowerCase();
  if (value.includes('花名册')) return '花名册';
  if (value.includes('带教')) return '制作带教登记';
  if (value.includes('非自然流量') || value.includes('非自然流')) return '非自然流账单';
  if (value.includes('自然流量') || value.includes('自然流')) return '自然流账单';
  if (value.includes('小渠道')) return '小渠道账单';
  if (value.includes('播放量') || value.includes('播放')) return '月度播放量';
  if (value.includes('剧目') || value.includes('排期') || value.includes('上传剧集')) return '剧目信息';
  if (value.includes('版权')) return '版权分成';
  if (value.includes('合作')) return '多人合作';
  return '待识别';
}

function cleanText(value) {
  return value === null || value === undefined ? '' : String(value).trim();
}

function toRatio(value) {
  if (value === '' || value === null || value === undefined) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const text = String(value).trim();
  const pct = text.match(/^(-?[\d.]+)\s*%$/);
  if (pct) return Number(pct[1]) / 100;
  const num = Number(text.replace(/,/g, ''));
  return Number.isFinite(num) ? num : null;
}
function excelSerialDate(value) {
  const d = new Date(Date.UTC(1899, 11, 30) + Math.round(value) * 86400000);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth()+1).padStart(2,'0')}-${String(d.getUTCDate()).padStart(2,'0')}`;
}
function cleanDate(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return excelSerialDate(value);
  if (!value) return null;
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString().slice(0, 10);
  }
  const text = cleanText(value);
  const isoMatch = text.match(/^(\d{4})[\/-](\d{1,2})[\/-](\d{1,2})/);
  if (isoMatch) return `${isoMatch[1]}-${isoMatch[2].padStart(2, '0')}-${isoMatch[3].padStart(2, '0')}`;
  const usMatch = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/);
  if (usMatch) {
    const year = usMatch[3].length === 2 ? `20${usMatch[3]}` : usMatch[3];
    return `${year}-${usMatch[1].padStart(2, '0')}-${usMatch[2].padStart(2, '0')}`;
  }
  return null;
}

function normalizeRosterDepartment(departmentRaw, groupRaw) {
  const department = cleanText(departmentRaw);
  const group = cleanText(groupRaw);
  const prefixes = [
    ['内容一部-', '内容一部'], ['一部-', '内容一部'],
    ['内容二部-', '内容二部'], ['二部-', '内容二部'],
    ['内容三部-', '内容三部'], ['三部-', '内容三部']
  ];
  const match = prefixes.find(([prefix]) => group.startsWith(prefix));
  return match ? match[1] : department;
}

function normalizeRosterSubgroup(department, groupRaw) {
  const group = cleanText(groupRaw);
  if (!group || ['内容一部', '内容二部', '内容三部', department].includes(group)) return '部门直属';
  for (const prefix of ['内容一部-', '一部-', '内容二部-', '二部-', '内容三部-', '三部-']) {
    if (group.startsWith(prefix)) return group.slice(prefix.length) || '部门直属';
  }
  return group;
}

function normalizePayrollMonth(monthLabel) {
  const match = cleanText(monthLabel).match(/(\d{1,2})月/);
  return match ? `2026-${match[1].padStart(2, '0')}-01` : null;
}

function parseRosterWorkbook(workbook, fileName) {
  const sheet = workbook.Sheets['花名册'] || workbook.Sheets[workbook.SheetNames[0]];
  if (!sheet) throw new Error('未找到“花名册”工作表');
  const rows = XLSX.utils.sheet_to_json(sheet, { defval: '', raw: false });
  const employees = [];
  const groups = new Map();
  const mentorRelationships = [];
  const deductions = [];
  const auditIssues = [];

  rows.forEach(row => {
    const employeeNo = cleanText(row['工号']);
    const name = cleanText(row['员工姓名']);
    if (!employeeNo || !name) return;
    const departmentRaw = cleanText(row['二级部门']);
    const groupRaw = cleanText(row['三级部门']);
    const department = normalizeRosterDepartment(departmentRaw, groupRaw);
    const subgroup = normalizeRosterSubgroup(department, groupRaw);
    const mentor = cleanText(row['带教']);
    const mentorNo = cleanText(row['带教工号']);
    const remainingQuota = row['剩余额度'] === '' ? null : Number(row['剩余额度']);

    groups.set(`${department}||${subgroup}`, {
      department,
      name: subgroup,
      is_direct: subgroup === '部门直属',
      active: true
    });

    employees.push({
      employee_no: employeeNo,
      name,
      status: cleanText(row['状态']) || '在职',
      department,
      subgroup,
      hire_date: cleanDate(row['入职时间']),
      leave_date: cleanDate(row['离职时间']),
      mentor_name: mentor || null,
      mentor_employee_no: mentorNo || null,
      remaining_quota: Number.isFinite(remainingQuota) ? remainingQuota : null,
      source_file: fileName,
      source_sheet: '花名册',
      raw_department: departmentRaw || null,
      raw_subgroup: groupRaw || null,
      updated_at: new Date().toISOString()
    });

    if (mentor) {
      mentorRelationships.push({
        mentee_employee_no: employeeNo,
        mentor_employee_no: mentorNo || `NAME:${mentor}`,
        department,
        subgroup,
        quota_total: 2500,
        source_file: fileName
      });
    }

    ['8月', '9月', '10月', '11月'].forEach(monthLabel => {
      const amount = Number(row[monthLabel]);
      if (!Number.isFinite(amount) || amount === 0) return;
      deductions.push({
        mentee_employee_no: employeeNo,
        mentor_employee_no: mentorNo || `NAME:${mentor}`,
        department,
        payroll_month: normalizePayrollMonth(monthLabel),
        amount: Math.min(2500, Math.max(0, amount)),
        confirmed: true,
        source_file: fileName,
        note: `${monthLabel}历史扣款`
      });
    });

    if (departmentRaw && department !== departmentRaw) {
      auditIssues.push({
        issue_type: '部门与小组前缀冲突',
        severity: 'warning',
        title: name,
        detail: `二级部门为“${departmentRaw}”，小组为“${groupRaw}”，系统按小组前缀归一化为“${department} / ${subgroup}”。`,
        department,
        employee_no: employeeNo,
        source_file: fileName,
        status: '待核对',
        raw_data: { departmentRaw, groupRaw }
      });
    }
  });

  const secondarySheet = workbook.Sheets['制作部带教记录'];
  if (secondarySheet) {
    const secondaryRows = XLSX.utils.sheet_to_json(secondarySheet, { header: 1, defval: '', raw: false })
      .filter(row => row.some(value => cleanText(value)));
    const rosterNames = new Set(employees.map(employee => employee.name));
    const secondaryCounts = new Map();
    secondaryRows.forEach(row => {
      const mentee = cleanText(row[0]);
      if (mentee) secondaryCounts.set(mentee, (secondaryCounts.get(mentee) || 0) + 1);
      if (mentee && !rosterNames.has(mentee)) {
        auditIssues.push({
          issue_type: '带教人员不在花名册',
          severity: 'warning',
          title: mentee,
          detail: `制作部带教记录中的“${mentee}”未在花名册找到。`,
          department: cleanText(row[1]) || null,
          employee_no: null,
          source_file: fileName,
          status: '待核对',
          raw_data: { mentor: cleanText(row[2]) }
        });
      }
    });
    const duplicateCount = [...secondaryCounts.values()].filter(count => count > 1).length;
    if (duplicateCount) {
      auditIssues.push({
        issue_type: '独立带教表重复记录',
        severity: 'info',
        title: '制作部带教记录',
        detail: `独立带教表中有 ${duplicateCount} 名徒弟出现重复记录，系统以花名册带教字段为准。`,
        source_file: fileName,
        status: '已忽略',
        raw_data: { duplicateCount }
      });
    }
  }

  const uniqueBy = (rowsToDedupe, keyFactory) => {
    const map = new Map();
    rowsToDedupe.forEach(row => map.set(keyFactory(row), row));
    return [...map.values()];
  };

  return {
    employees,
    groups: [...groups.values()],
    mentorRelationships: uniqueBy(mentorRelationships, row => `${row.mentee_employee_no}||${row.mentor_employee_no}`),
    deductions: uniqueBy(deductions, row => `${row.mentee_employee_no}||${row.payroll_month}`),
    auditIssues,
    counts: {
      employees: employees.length,
      groups: groups.size,
      mentoring: mentorRelationships.length,
      deductions: deductions.length,
      auditIssues: auditIssues.length
    }
  };
}

async function upsertInChunks(table, rows, onConflict, chunkSize = 150) {
  if (!rows.length) return;
  for (let index = 0; index < rows.length; index += chunkSize) {
    const chunk = rows.slice(index, index + chunkSize);
    const { error } = await supabaseClient.from(table).upsert(chunk, { onConflict });
    if (error) throw error;
  }
}

async function uploadSourceFile(file) {
  const extension = (file.name.split('.').pop() || 'xlsx').toLowerCase().replace(/[^a-z0-9]/g, '') || 'xlsx';
  const safeName = `source-${Date.now()}.${extension}`;
  const path = `roster/${new Date().toISOString().slice(0, 10)}/${safeName}`;
  const { error } = await supabaseClient.storage.from('raw-imports').upload(path, file, {
    upsert: false,
    contentType: file.type || 'application/octet-stream'
  });
  if (error) throw error;
  return path;
}

async function importRosterFile(file) {
  if (!isAdmin()) throw new Error('只有总管理员可以导入数据');
  if (!supabaseClient) throw new Error('Supabase 未连接');
  if (!window.XLSX) throw new Error('XLSX 解析库未加载');

  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array', cellDates: true });
  const parsed = parseRosterWorkbook(workbook, file.name);
  const storagePath = await uploadSourceFile(file);

  const { data: batch, error: batchError } = await supabaseClient
    .from('import_batches')
    .insert({
      source_name: file.name,
      source_type: '花名册',
      storage_path: storagePath,
      status: 'parsing',
      row_count: parsed.counts.employees,
      summary: parsed.counts,
      created_by: state.user.id
    })
    .select('id')
    .single();
  if (batchError) throw batchError;

  await upsertInChunks('groups', parsed.groups, 'department,name');
  await upsertInChunks('employees', parsed.employees, 'employee_no');
  await upsertInChunks('mentor_relationships', parsed.mentorRelationships, 'mentee_employee_no,mentor_employee_no');
  await upsertInChunks('mentor_deductions', parsed.deductions, 'mentee_employee_no,payroll_month');

  const { error: clearIssueError } = await supabaseClient
    .from('audit_issues')
    .delete()
    .eq('source_file', file.name);
  if (clearIssueError) throw clearIssueError;
  if (parsed.auditIssues.length) {
    const { error: issueError } = await supabaseClient.from('audit_issues').insert(parsed.auditIssues);
    if (issueError) throw issueError;
  }

  const { error: finishError } = await supabaseClient
    .from('import_batches')
    .update({
      status: 'completed',
      warning_count: parsed.auditIssues.length,
      summary: parsed.counts,
      completed_at: new Date().toISOString()
    })
    .eq('id', batch.id);
  if (finishError) throw finishError;

  return parsed.counts;
}

function cleanDateTime(value) {
  if (!value) return null;
  if (typeof value === 'number' && Number.isFinite(value)) return new Date(Date.UTC(1899, 11, 30) + Math.round(value) * 86400000).toISOString();
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString();
  const text = cleanText(value);
  if (!text || text.includes('未发')) return null;
  const normalized = text.replace(/\//g, '-');
  const parsed = new Date(normalized);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

async function filterIgnoredAuditIssues(issues) {
  if (!issues || !issues.length) return issues || [];
  const { data, error } = await supabaseClient.from('audit_issue_exceptions').select('issue_type,title');
  if (error) return issues;
  const ignore = new Set((data || []).map(item => `${item.issue_type}||${item.title}`));
  return issues.filter(item => !ignore.has(`${item.issue_type}||${item.title}`));
}
function normalizeTitleKey(value) { return String(value || '').replace(/\s+/g, '').trim(); }
async function buildProjectLookup(projects) {
  const map = new Map();
  (projects || []).forEach(item => { if (item.title) { map.set(item.title, item); map.set(normalizeTitleKey(item.title), item); } });
  try {
    const { data } = await supabaseClient.from('project_title_aliases').select('bill_title,project_title');
    (data || []).forEach(alias => {
      const target = (projects || []).find(item => item.title === alias.project_title);
      if (target) { map.set(alias.bill_title, target); map.set(normalizeTitleKey(alias.bill_title), target); }
    });
  } catch (e) { /* 表不存在时忽略 */ }
  return map;
}
function lookupProject(map, title) {
  if (!map) return null;
  return map.get(String(title || '').trim()) || map.get(normalizeTitleKey(title)) || null;
}
function parseProjectWorkbook(workbook, fileName) {
  const mainSheet = workbook.Sheets['剧目信息表'];
  if (!mainSheet) throw new Error('未找到“剧目信息表”工作表');
  const mainRows = XLSX.utils.sheet_to_json(mainSheet, { defval: '', raw: true });
  const projects = [];
  const projectTitles = new Set();
  const auditIssues = [];
  let collaborationCount = 0;

  mainRows.forEach(row => {
    const title = cleanText(row['剧名']);
    if (!title) return;
    const department = cleanText(row['制作部']);
    const subgroup = cleanText(row['下属小组']) || '部门直属';
    const productionName = cleanText(row['制作']);
    const productionNo = cleanText(row['制作工号']);
    const isCollaboration = productionNo === '多人合作' || productionName === '多人合作';
    const launchAt = cleanDateTime(row['上线时间']);
    const launchStatus = cleanText(row['上线时间']).includes('未发') ? 'unpublished' : 'normal';
    if (isCollaboration) collaborationCount += 1;
    const copyrightParty = cleanText(row['版权方']);
    if (!copyrightParty) {
      auditIssues.push({
        issue_type: '剧目版权方缺失', severity: 'warning', title,
        detail: '剧目信息表未填写版权方。', department, project_title: title,
        source_file: fileName, status: '待核对', raw_data: { row }
      });
    }
    projects.push({
      title,
      original_title: cleanText(row['原小说名']) || null,
      launch_at: launchAt,
      launch_month: launchAt ? `${launchAt.slice(0, 7)}-01` : null,
      launch_status: launchStatus,
      department,
      subgroup,
      production_leader_name: cleanText(row['制作组长']) || null,
      production_employee_no: productionNo || null,
      production_name: productionName || null,
      production_is_collaboration: isCollaboration,
      length_type: cleanText(row['长短篇']),
      orientation: cleanText(row['横/竖版']) || null,
      content_type: cleanText(row['内容类型']) || null,
      audience: cleanText(row['男女频']) || null,
      setting: cleanText(row['古装/现代']) || null,
      copyright_party: copyrightParty || null,
      source_file: fileName,
      source_sheet: '剧目信息表',
      raw_data: row,
      updated_at: new Date().toISOString()
    });
    projectTitles.add(title);
  });

  const writerAllocations = [];
  const writerSheets = [
    { name: '编剧部-短篇', lengthType: '短篇', ratioColumn: '编剧比例' },
    { name: '编剧部长篇', lengthType: '长篇', ratioColumn: '分成比例' }
  ];
  const allocatedTitles = new Set();

  writerSheets.forEach(sheetConfig => {
    const sheet = workbook.Sheets[sheetConfig.name];
    if (!sheet) return;
    const rows = XLSX.utils.sheet_to_json(sheet, { defval: '', raw: true });
    rows.forEach(row => {
      const title = cleanText(row['作品名称']);
      const writer = cleanText(row['编剧']);
      if (!title || !writer) return;
      const ratio = toRatio(row[sheetConfig.ratioColumn]);
      writerAllocations.push({
        _title: title,
        department: '编剧部',
        writer_group: cleanText(row['编剧小组']) || '部门直属',
        writer_leader_name: cleanText(row['编剧组长']) || null,
        writer_name: writer,
        writer_ratio: ratio === null ? 0 : ratio,
        mentor_name: cleanText(row['带教']) || null,
        mentor_ratio: toRatio(row['带教比例']),
        source_sheet: sheetConfig.name,
        source_file: fileName,
        raw_data: row,
        updated_at: new Date().toISOString()
      });
      allocatedTitles.add(title);
      if (!projectTitles.has(title)) {
        auditIssues.push({
          issue_type: '编剧表剧目不在主表', severity: 'warning', title,
          detail: `编剧表“${sheetConfig.name}”中的剧目未在剧目主表找到。`,
          project_title: title, source_file: fileName, status: '待核对', raw_data: row
        });
      }
    });
  });

  projects.forEach(project => {
    if (!allocatedTitles.has(project.title)) {
      auditIssues.push({
        issue_type: '剧目缺少编剧分配', severity: 'warning', title: project.title,
        detail: `剧目主表标记为${project.length_type}，但对应编剧表没有编剧分配记录。`,
        department: project.department, project_title: project.title,
        source_file: fileName, status: '待核对', raw_data: { lengthType: project.length_type }
      });
    }
  });

  return {
    projects,
    writerAllocations,
    auditIssues,
    counts: {
      projects: projects.length,
      shortWriterRows: writerAllocations.filter(row => row.lengthType !== '长篇' && row.source_sheet === '编剧部-短篇').length,
      longWriterRows: writerAllocations.filter(row => row.source_sheet === '编剧部长篇').length,
      writerAllocations: writerAllocations.length,
      collaborationProjects: collaborationCount,
      auditIssues: auditIssues.length
    }
  };
}

async function importProjectInfoFile(file) {
  if (!isAdmin()) throw new Error('只有总管理员可以导入数据');
  if (!supabaseClient) throw new Error('Supabase 未连接');
  if (!window.XLSX) throw new Error('XLSX 解析库未加载');

  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array', cellDates: true });
  const parsed = parseProjectWorkbook(workbook, file.name);
  const { data: employees, error: employeeError } = await supabaseClient
    .from('employees')
    .select('employee_no, name, department');
  if (employeeError) throw employeeError;
  const employeeNames = new Set((employees || []).map(item => item.name));
  parsed.projects.forEach(project => {
    if (!project.production_is_collaboration && project.production_name && !employeeNames.has(project.production_name)) {
      parsed.auditIssues.push({
        issue_type: '制作人员不在花名册', severity: 'warning', title: project.title,
        detail: `制作人员“${project.production_name}”未在花名册找到。`,
        department: project.department, project_title: project.title,
        source_file: file.name, status: '待核对', raw_data: { productionName: project.production_name }
      });
    }
  });
  parsed.writerAllocations.forEach(allocation => {
    if (!employeeNames.has(allocation.writer_name)) {
      parsed.auditIssues.push({
        issue_type: '编剧不在花名册', severity: 'warning', title: allocation._title,
        detail: `编剧“${allocation.writer_name}”未在花名册找到。`,
        project_title: allocation._title, source_file: file.name,
        status: '待核对', raw_data: { writerName: allocation.writer_name }
      });
    }
  });

  parsed.auditIssues = await filterIgnoredAuditIssues(parsed.auditIssues);
  const storagePath = await uploadSourceFile(file);
  const { data: batch, error: batchError } = await supabaseClient
    .from('import_batches')
    .insert({
      source_name: file.name,
      source_type: '剧目信息',
      storage_path: storagePath,
      status: 'parsing',
      row_count: parsed.projects.length,
      summary: parsed.counts,
      created_by: state.user.id
    })
    .select('id')
    .single();
  if (batchError) throw batchError;

  const projectIdByTitle = new Map();
  for (let index = 0; index < parsed.projects.length; index += 150) {
    const chunk = parsed.projects.slice(index, index + 150);
    const { data, error } = await supabaseClient
      .from('projects')
      .upsert(chunk, { onConflict: 'title' })
      .select('id, title');
    if (error) throw error;
    (data || []).forEach(item => projectIdByTitle.set(item.title, item.id));
  }
  clearDataCache('projects');

  await supabaseClient
    .from('project_writer_allocations')
    .delete()
    .eq('source_file', file.name);
  const allocationRows = parsed.writerAllocations
    .map(row => ({ ...row, project_id: projectIdByTitle.get(row._title) }))
    .filter(row => row.project_id)
    .map(({ _title, ...row }) => row);
  await upsertInChunks(
    'project_writer_allocations',
    allocationRows,
    'project_id,writer_name,source_sheet'
  );

  await supabaseClient.from('audit_issues').delete().eq('source_file', file.name);
  if (parsed.auditIssues.length) {
    const { error } = await supabaseClient.from('audit_issues').insert(parsed.auditIssues);
    if (error) throw error;
  }

  const { error: finishError } = await supabaseClient
    .from('import_batches')
    .update({
      status: 'completed',
      warning_count: parsed.auditIssues.length,
      summary: parsed.counts,
      completed_at: new Date().toISOString()
    })
    .eq('id', batch.id);
  if (finishError) throw finishError;

  return {
    ...parsed.counts,
    auditIssues: parsed.auditIssues.length
  };
}

function normalizeBillMonth(value) {
  const text = cleanText(value);
  const match = text.match(/^(\d{4})[-/](\d{1,2})/);
  return match ? `${match[1]}-${match[2].padStart(2,'0')}-01` : null;
}
function billNumber(value) {
  const number = Number(String(value ?? '').replace(/,/g,'').trim());
  return Number.isFinite(number) ? number : 0;
}
async function readRowsFromFile(file) {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array', cellDates: true });
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  return XLSX.utils.sheet_to_json(sheet, { defval: '', raw: false });
}
async function importMonthlyBillFile(file, type) {
  if (!isAdmin()) throw new Error('只有总管理员可以导入账单');
  const rows = await readRowsFromFile(file);
  const first = rows.find(row => billNumber(row['当月收入']) !== 0) || rows[0];
  const billMonth = normalizeFlexibleMonth(first?.['结算月份']) || normalizeFlexibleMonth(file.name);
  if (!billMonth) throw new Error('未识别账单账期');
  const projects = await fetchAllRows('projects', 'id,title,department,content_type,length_type,audience,setting,orientation,copyright_party', { pageSize: 1000 });
  const projectMap = await buildProjectLookup(projects);
  const isPlaceholder = value => { const t = cleanText(value); return !t || ['—','–','-','/','无','未匹配','null'].includes(t); };
  const pickValue = (value, fallback) => isPlaceholder(value) ? (cleanText(fallback) || null) : cleanText(value);
  const common = row => {
    const project = lookupProject(projectMap, cleanText(row['作品名称']));
    return {
      project_id: project?.id || null,
      department: pickValue(row['制作组'], project?.department),
      title: cleanText(row['作品名称']),
      work_id: cleanText(row['作品 ID']) || null,
      organization: cleanText(row['机构']) || null,
      bill_month: billMonth,
      publish_account: cleanText(row['发布账号']) || null,
      copyright_party: pickValue(row['版权方'], project?.copyright_party),
      content_type: pickValue(row['内容类型'], project?.content_type),
      length_type: pickValue(row['长短篇'], project?.length_type),
      audience: pickValue(row['男女频'], project?.audience),
      setting: pickValue(row['古装/现代'], project?.setting),
      orientation: pickValue(row['横竖版'], project?.orientation),
      account_allocation_type: cleanText(row['账号分配类型']) || null,
      total_income: billNumber(row['当月收入']),
      douyin_income: billNumber(row['抖音端收入']),
      hongguo_income: billNumber(row['红果收入']),
      douyin_rpm: billNumber(row['抖音万播']),
      hongguo_rpm: billNumber(row['红果万播']),
      douyin_plays: Math.round(billNumber(row['抖音播放'])),
      hongguo_plays: Math.round(billNumber(row['红果播放'])),
      platform_adjustment: billNumber(row['平台调整']),
      refund: billNumber(row['退款']),
      source_file: file.name,
      source_row_number: rows.indexOf(row) + 2,
      raw_data: Object.fromEntries(Object.entries(row).map(([key,value]) => [key, cleanText(value)]))
    };
  };
  const records = rows.map(common).filter(row => row.title && row.total_income !== 0);
  const table = type === 'natural' ? 'natural_flow_bills' : 'non_natural_flow_bills';
  const { error: deleteError } = await supabaseClient.from(table).delete().eq('bill_month', billMonth);
  if (deleteError) throw deleteError;
  const payload = records.map(row => type === 'natural' ? {
    ...row,
    fanqie_free: billNumber(rows.find(item => cleanText(item['作品名称']) === row.title)?.['番茄免费']),
    fanqie_paid: billNumber(rows.find(item => cleanText(item['作品名称']) === row.title)?.['番茄付费']),
    fanqie_overseas: billNumber(rows.find(item => cleanText(item['作品名称']) === row.title)?.['番茄海外']),
    douyin_native_free: billNumber(rows.find(item => cleanText(item['作品名称']) === row.title)?.['抖音原生免费']),
    douyin_native_paid: billNumber(rows.find(item => cleanText(item['作品名称']) === row.title)?.['抖音原生付费']),
    managed_revenue: billNumber(rows.find(item => cleanText(item['作品名称']) === row.title)?.['全域托管']),
    distribution_revenue: billNumber(rows.find(item => cleanText(item['作品名称']) === row.title)?.['分销平台']),
    acquisition_revenue: billNumber(rows.find(item => cleanText(item['作品名称']) === row.title)?.['拉新收入']),
    incentive_revenue: billNumber(rows.find(item => cleanText(item['作品名称']) === row.title)?.['专项激励'])
  } : {
    ...row,
    delivery_free: billNumber(rows.find(item => cleanText(item['作品名称']) === row.title)?.['投放免费']),
    mounted_free: billNumber(rows.find(item => cleanText(item['作品名称']) === row.title)?.['挂载免费']),
    delivery_paid: billNumber(rows.find(item => cleanText(item['作品名称']) === row.title)?.['投放付费']),
    mounted_paid: billNumber(rows.find(item => cleanText(item['作品名称']) === row.title)?.['挂载付费'])
  });
  await upsertInChunks(table, payload, 'source_file,source_row_number');
  const { error: batchError } = await supabaseClient.from('import_batches').insert({
    source_name: file.name, source_type: type === 'natural' ? '自然流账单' : '非自然流账单',
    status: 'completed', row_count: payload.length,
    summary: { month: billMonth, rows: payload.length, totalIncome: total(payload, row => row.total_income) },
    created_by: state.user.id, completed_at: new Date().toISOString()
  });
  if (batchError) throw batchError;
  const { error: recalcError } = await supabaseClient.rpc('recalculate_monthly_performance', { p_month: billMonth });
  if (recalcError) throw recalcError;
  clearDataCache(table);
  clearDataCache('monthly_performance_results');
  return { month: billMonth, rows: payload.length };
}

function normalizeFlexibleMonth(value) {
  if (typeof value === 'number') {
    const date = new Date(Date.UTC(1899, 11, 30) + Math.round(value) * 86400000);
    return `${date.getUTCFullYear()}-${String(date.getUTCMonth()+1).padStart(2,'0')}-01`;
  }
  const text = cleanText(value);
  const cn = text.match(/(\d{4})年(\d{1,2})月/);
  if (cn) return `${cn[1]}-${cn[2].padStart(2,'0')}-01`;
  const iso = text.match(/^(\d{4})[-/](\d{1,2})/);
  if (iso) return `${iso[1]}-${iso[2].padStart(2,'0')}-01`;
  const slash = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})/);
  if (slash) {
    const year = slash[3].length === 2 ? `20${slash[3]}` : slash[3];
    const first = Number(slash[1]);
    const month = first >= 1 && first <= 12 ? first : Number(slash[2]);
    return `${year}-${String(month).padStart(2,'0')}-01`;
  }
  const cnShort = text.match(/(\d{1,2})月/);
  if (cnShort) return `2026-${cnShort[1].padStart(2,'0')}-01`;
  return null;
}
async function importSmallChannelFile(file) {
  const rows = await readRowsFromFile(file);
  const projects = await fetchAllRows('projects', 'id,title,department', { pageSize: 1000 });
  const projectMap = await buildProjectLookup(projects);
  const records = rows.map((row, index) => {
    const title = cleanText(row['抖音上线剧名']);
    const billMonth = normalizeFlexibleMonth(row['账期']);
    if (!title || !billMonth) return null;
    const project = lookupProject(projectMap, title);
    return {
      project_id: project?.id || null,
      department: project?.department || null,
      douyin_title: title,
      original_channel_title: cleanText(row['剧名']) || null,
      payroll_month: billMonth,
      channel: cleanText(row['渠道']),
      settlement_amount: billNumber(row['结算金额']),
      tax_amount: billNumber(row['税后金额']),
      source_file: file.name,
      source_sheet: 'Sheet1',
      source_row_number: index + 2,
      raw_data: Object.fromEntries(Object.entries(row).map(([key,value]) => [key, cleanText(value)]))
    };
  }).filter(Boolean);
  const months = [...new Set(records.map(row => row.payroll_month))];
  for (const month of months) {
    const { error } = await supabaseClient.from('small_channel_bills').delete().eq('payroll_month', month);
    if (error) throw error;
  }
  await upsertInChunks('small_channel_bills', records, 'source_file,source_row_number');
  const { error: batchError } = await supabaseClient.from('import_batches').insert({
    source_name: file.name, source_type: '小渠道账单', status: 'completed', row_count: records.length,
    summary: { months, rows: records.length, totalTax: total(records, row => row.tax_amount) },
    created_by: state.user.id, completed_at: new Date().toISOString()
  });
  if (batchError) throw batchError;
  for (const month of months) {
    const { error } = await supabaseClient.rpc('recalculate_monthly_performance', { p_month: month });
    if (error) throw error;
  }
  clearDataCache('small_channel_bills');
  clearDataCache('monthly_performance_results');
  return { months, rows: records.length };
}

function parseCopyrightSettlement(value) {
  const raw = cleanText(value);
  if (!raw) return null;
  if (raw.includes('未超保底')) {
    const match = raw.match(/-?\d+(?:\.\d+)?/);
    return { raw_text: raw, reported_amount: match ? billNumber(match[0]) : 0, deduction_amount: 0, settlement_status: '未超保底' };
  }
  if (/冻结|赔付|待定/.test(raw)) return { raw_text: raw, reported_amount: 0, deduction_amount: 0, settlement_status: raw };
  if (['/','—','-'].includes(raw)) return { raw_text: raw, reported_amount: 0, deduction_amount: 0, settlement_status: '无' };
  const amount = billNumber(raw);
  return { raw_text: raw, reported_amount: amount, deduction_amount: amount, settlement_status: 'normal' };
}
async function importCopyrightFile(file) {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array', cellDates: true });
  const projects = await fetchAllRows('projects', 'id,title,department', { pageSize: 1000 });
  const projectMap = await buildProjectLookup(projects);
  const contracts = [];
  const settlements = [];
  const auditRows = [];
  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    const rows = XLSX.utils.sheet_to_json(sheet, { defval: '', raw: true });
    rows.forEach((row, index) => {
      const projectTitle = cleanText(row['对应短剧名称']) || cleanText(row['小说名']);
      if (!projectTitle) return;
      const project = lookupProject(projectMap, projectTitle);
      const sourceRow = index + 2;
      contracts.push({
        project_id: project?.id || null,
        source_sheet: sheetName,
        source_row_number: sourceRow,
        platform: cleanText(row['平台']) || (sheetName === '黑岩' ? '黑岩' : project?.department || null),
        contract_form: cleanText(row['合同形式']) || null,
        contract_signed_date: cleanDate(row['合同签订日期']),
        contract_type: cleanText(row['合同类型']) || null,
        settlement_method: cleanText(row['结算方式']) || null,
        one_time_license_fee: billNumber(row['一次性授权费']),
        royalty_rate: toRatio(row['分成比例']),
        department: cleanText(row['分组']) || project?.department || null,
        novel_title: cleanText(row['小说名']) || null,
        project_title: projectTitle,
        authorized_party: cleanText(row['被授权方（乙方）']) || null,
        authorization_period: cleanText(row['授权期限']) || null,
        launch_at: cleanDate(row['上架时间']),
        reflow_channel: cleanText(row['回流渠道']) || null,
        source_file: file.name,
        raw_data: row,
        external_douyin_percentage: 1,
        manual_locked: false
      });
      Object.keys(row).forEach(header => {
        const match = header.match(/^(\d{1,2})月收益分成$/);
        if (!match) return;
        const settlement = parseCopyrightSettlement(row[header]);
        if (!settlement) return;
        settlements.push({
          _sheet: sheetName,
          _row: sourceRow,
          payroll_month: `2026-${match[1].padStart(2,'0')}-01`,
          ...settlement
        });
      });
      if (!project) auditRows.push({
        issue_type: '版权项目未匹配剧目主表', severity: 'warning', title: projectTitle,
        detail: '版权项目名称未在剧目主表找到。', department: cleanText(row['分组']) || null,
        project_title: projectTitle, source_file: file.name, status: '待核对', raw_data: row
      });
    });
  }
  await supabaseClient.from('copyright_contracts').delete().eq('source_file', file.name);
  const contractIdMap = new Map();
  for (let index = 0; index < contracts.length; index += 150) {
    const chunk = contracts.slice(index, index + 150);
    const { data, error } = await supabaseClient.from('copyright_contracts')
      .upsert(chunk, { onConflict: 'source_file,source_sheet,source_row_number' })
      .select('id,source_sheet,source_row_number');
    if (error) throw error;
    (data || []).forEach(item => contractIdMap.set(`${item.source_sheet}||${item.source_row_number}`, item.id));
  }
  const settlementRows = settlements.map(item => ({
    ...item,
    contract_id: contractIdMap.get(`${item._sheet}||${item._row}`),
    source_file: file.name,
    source_sheet: item._sheet,
    source_row_number: item._row
  })).filter(item => item.contract_id).map(({ _sheet, _row, ...item }) => item);
  await supabaseClient.from('copyright_monthly_settlements').delete().eq('source_file', file.name);
  await upsertInChunks('copyright_monthly_settlements', settlementRows, 'contract_id,payroll_month');
  const keptAuditRows = await filterIgnoredAuditIssues(auditRows);
  auditRows.length = 0;
  auditRows.push(...keptAuditRows);
  await supabaseClient.from('audit_issues').delete().eq('source_file', file.name);
  if (auditRows.length) {
    const { error } = await supabaseClient.from('audit_issues').insert(auditRows);
    if (error) throw error;
  }
  const months = [...new Set(settlementRows.map(item => item.payroll_month))];
  for (const month of months) {
    const { error } = await supabaseClient.rpc('recalculate_monthly_performance', { p_month: month });
    if (error) throw error;
  }
  clearDataCache('copyright_contracts');
  clearDataCache('copyright_monthly_settlements');
  clearDataCache('monthly_performance_results');
  return { contracts: contracts.length, settlements: settlementRows.length, months };
}

async function runSelectedImports() {
  if (state.importRunning) return;
  const order = { '花名册': 1, '剧目信息': 2, '自然流账单': 3, '非自然流账单': 4, '小渠道账单': 5, '版权分成': 6 };
  const supported = state.uploadFiles.filter(file => order[classifySourceFile(file.name)]).sort((a,b) => order[classifySourceFile(a.name)] - order[classifySourceFile(b.name)]);
  if (!supported.length) return toast('请选择花名册.xlsx或剧目信息表.xlsx');
  state.importRunning = true;
  state.importMessage = '正在解析并写入 Supabase…';
  renderFileList();
  const messages = [];
  try {
    for (const item of supported) {
      const type = classifySourceFile(item.name);
      if (type === '花名册') {
        const counts = await importRosterFile(item.file);
        messages.push(`花名册：${counts.employees} 人，${counts.groups} 个小组，${counts.mentoring} 条带教，${counts.deductions} 条历史扣款，${counts.auditIssues} 条核对项`);
      }
      if (type === '剧目信息') {
        const counts = await importProjectInfoFile(item.file);
        messages.push(`剧目信息：${counts.projects} 个剧目，${counts.writerAllocations} 条编剧分配，${counts.collaborationProjects} 个多人合作待补录，${counts.auditIssues} 条核对项`);
      }
      if (type === '自然流账单') {
        const result = await importMonthlyBillFile(item.file, 'natural');
        messages.push(`自然流账单：${result.month.slice(0,7)}，${result.rows} 条`);
      }
      if (type === '非自然流账单') {
        const result = await importMonthlyBillFile(item.file, 'non_natural');
        messages.push(`非自然流账单：${result.month.slice(0,7)}，${result.rows} 条`);
      }
      if (type === '小渠道账单') {
        const result = await importSmallChannelFile(item.file);
        messages.push(`小渠道账单：${result.months.join('、')}，${result.rows} 条`);
      }
      if (type === '版权分成') {
        const result = await importCopyrightFile(item.file);
        messages.push(`版权结算：${result.contracts} 份合同，${result.settlements} 条月度结算`);
      }
    }
    state.importMessage = `导入完成：${messages.join('；')}。`;
    toast('数据已成功导入 Supabase');
    await loadImportHistory();
  } catch (error) {
    console.error(error);
    state.importMessage = `导入失败：${error?.message || '未知错误'}`;
    toast(state.importMessage);
  } finally {
    state.importRunning = false;
    renderFileList();
  }
}

async function loadImportHistory() {
  if (!supabaseClient || !state.user) return;
  const { data, error } = await supabaseClient
    .from('import_batches')
    .select('id, source_name, source_type, status, row_count, warning_count, created_at, completed_at')
    .order('created_at', { ascending: false })
    .limit(10);
  if (!error) {
    state.importHistory = data || [];
    renderImportHistory();
  }
}

function renderImportHistory() {
  const target = $('#sourceHistory');
  if (!target) return;
  if (!state.importHistory.length) {
    target.innerHTML = '<div class="source-row"><div><b>暂无已完成导入</b><p>等待上传第一份数据源</p></div><span class="source-stat">—</span><span class="source-stat secondary">—</span><span class="roster-tag">待导入</span></div>';
    return;
  }
  target.innerHTML = state.importHistory.map(item => `
    <div class="source-row">
      <div><b>${escapeHtml(item.source_name)}</b><p>${escapeHtml(item.source_type)} · ${new Date(item.created_at).toLocaleString('zh-CN')}</p></div>
      <span class="source-stat">${Number(item.row_count || 0)} 行</span>
      <span class="source-stat secondary">${Number(item.warning_count || 0)} 条核对</span>
      <span class="roster-tag ${item.status === 'completed' ? 'source-ready' : ''}">${item.status === 'completed' ? '已完成' : '处理中'}</span>
    </div>`).join('');
}

function renderImports(root) {
  root.innerHTML = `
    <section class="hero">
      <div>
        <span class="eyebrow-tag">Supabase 数据入口</span>
        <h3>导入固定数据源</h3>
        <p>上传原始文件后，系统会保存到私有 Storage，并将结构化数据写入 Supabase。当前已接通花名册导入。</p>
      </div>
    </section>
    <section class="panel">
      <div class="panel-head"><div><h3>多文件上传</h3><p>支持 xlsx / xls / csv，当前优先处理花名册.xlsx</p></div></div>
      <div class="panel-body">
        <div class="upload-zone" id="uploadZone">
          <div class="upload-copy">
            <h4>把待导入文件拖到这里</h4>
            <p>支持花名册、剧目信息、自然流、非自然流、小渠道和版权结算；文件解析后写入 Supabase 并自动重算。</p>
          </div>
          <div class="upload-actions">
            <label class="file-picker"><input id="sourceFiles" type="file" multiple accept=".xlsx,.xls,.csv"><span>选择文件</span></label>
            <button class="primary" id="runImport" type="button">解析并导入 Supabase</button>
          </div>
        </div>
        <div class="file-list" id="fileList"></div>
      </div>
    </section>
    <section class="panel">
      <div class="panel-head"><div><h3>最近导入批次</h3><p>读取 Supabase 中的真实导入记录</p></div></div>
      <div class="panel-body source-list" id="sourceHistory"></div>
    </section>
    <section class="panel">
      <div class="panel-head"><div><h3>数据准备规则</h3><p>当前生效的基础校验规则</p></div></div>
      <div class="panel-body rule-grid">
        <div class="rule-card"><b>组织归一化</b><p>只有内容部时小组记为“部门直属”；一部、二部、三部前缀统一映射到大部门。</p></div>
        <div class="rule-card"><b>带教关系</b><p>花名册同时承担带教登记，以花名册中的师傅与带教工号为准。</p></div>
        <div class="rule-card"><b>历史扣款</b><p>读取 8 月至 11 月扣款列，并写入历史扣款表。</p></div>
      </div>
    </section>`;
  bindUploads();
  renderFileList();
  renderImportHistory();
  loadImportHistory();
}

function bindUploads() {
  const input = $('#sourceFiles');
  const zone = $('#uploadZone');
  input.addEventListener('change', event => addFiles(event.target.files));
  ['dragenter', 'dragover'].forEach(type => zone.addEventListener(type, event => {
    event.preventDefault(); zone.classList.add('dragging');
  }));
  ['dragleave', 'drop'].forEach(type => zone.addEventListener(type, event => {
    event.preventDefault(); zone.classList.remove('dragging');
  }));
  zone.addEventListener('drop', event => addFiles(event.dataTransfer.files));
  $('#runImport').onclick = runSelectedImports;
}

function addFiles(files) {
  [...files].forEach(file => {
    if (!state.uploadFiles.some(item => item.file.name === file.name && item.file.size === file.size)) {
      state.uploadFiles.push({ file, name: file.name, size: file.size, type: classifySourceFile(file.name) });
    }
  });
  renderFileList();
  toast(`已登记 ${files.length} 个文件`);
}

function renderFileList() {
  const target = $('#fileList');
  if (!target) return;
  if (!state.uploadFiles.length) {
    target.innerHTML = '<div class="file-row"><b>尚未选择文件</b><span>—</span><span class="status">等待上传</span></div>';
    return;
  }
  target.innerHTML = state.uploadFiles.map(file => `
    <div class="file-row">
      <b title="${escapeHtml(file.name)}">${escapeHtml(file.name)}</b>
      <span class="size">${(file.size / 1024).toFixed(1)} KB</span>
      <span class="status">${escapeHtml(file.type)}</span>
    </div>`).join('') + (state.importMessage ? `<div class="import-message">${escapeHtml(state.importMessage)}</div>` : '');
}

async function resolveSupabaseUser(authUser) {
  if (!supabaseClient || !authUser?.id) return null;
  const { data, error } = await supabaseClient
    .from('app_profiles')
    .select('username, display_name, role, department, active, allowed_pages, can_import, can_edit_copyright, can_edit_incentives, can_edit_income_rate, can_edit_mentoring, read_only')
    .eq('id', authUser.id)
    .maybeSingle();
  if (error) throw error;
  // Authentication metadata is not an authorization source.
  if (!data?.active || !Array.isArray(data.allowed_pages) || !data.allowed_pages.length) return null;
  return { ...data, id: authUser.id, name: data.display_name || data.username, read_only: data.read_only !== false };
}

let authRevision = 0;
function clearAccountView() {
  ++state.renderToken;
  state.user = null;
  state.dataCache.clear();
  state.projectRateDraft = state.copyrightDraft = null;
  state.leaderMonth = state.mentorMonth = null;
  state.uploadFiles = [];
  state.importHistory = [];
  state.importMessage = '';
  $('#content').replaceChildren();
  $('#nav').replaceChildren();
  $('#detailModal')?.remove();
  $('#appView').classList.add('hidden');
}
function showLogin() {
  ++authRevision;
  clearAccountView();
  $('#loginView').classList.remove('hidden');
}

async function enterWithAuthUser(authUser) {
  const revision = ++authRevision;
  if (state.user?.id !== authUser?.id) clearAccountView();
  let user;
  try {
    user = await resolveSupabaseUser(authUser);
  } catch {
    if (revision !== authRevision) return;
    showLogin();
    return toast('读取账号权限失败，请重新登录');
  }
  if (revision !== authRevision) return;
  if (!user) {
    showLogin();
    return toast('账号未开通或已停用，请联系总管理员');
  }
  state.user = user;
  renderApp();
}

function bindAuthTabs() {
  $$('[data-auth-tab]').forEach(button => {
    button.onclick = () => {
      state.authMode = button.dataset.authTab;
      $$('[data-auth-tab]').forEach(item => item.classList.toggle('active', item === button));
      $('#registerFields').classList.toggle('hidden', state.authMode !== 'register');
      $('#authSubmit').textContent = state.authMode === 'register' ? '创建账号并进入' : '进入系统';
    };
  });
}


const DATA_MONTH = '2026-10-01';
const MONTH_OPTIONS = ['2026-06','2026-07','2026-08','2026-09','2026-10'];
function activeMonthKey() { return state.selectedMonth || '2026-10'; }
function activeMonthDate() { return `${activeMonthKey()}-01`; }

function formatMoney(value) {
  return `¥${(Number(value) || 0).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
function formatNumber(value, digits = 0) {
  return (Number(value) || 0).toLocaleString('zh-CN', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}
async function loadEmployeeStatusMap() {
  const employees = await fetchAllRows('employees', 'name,status', { pageSize: 1000 });
  return new Map(employees.map(item => [item.name, item.status]));
}
function employeeNameHtml(name, statusMap) {
  const status = statusMap?.get(name);
  return `${escapeHtml(name)}${status === '离职' ? ' <span class="data-tag gray">离职</span>' : ''}`;
}

function formatMonthCn(value) {
  const text = String(value || '').slice(0, 7);
  const [year, month] = text.split('-');
  return year && month ? `${year}年${Number(month)}月` : text;
}
function formatPct(value, digits = 2) {
  return `${((Number(value) || 0) * 100).toFixed(digits)}%`;
}
function loadingPanel(text = '正在读取 Supabase 数据…') {
  return `<section class="panel"><div class="empty"><div><div class="empty-icon">↻</div><h4>${text}</h4><p>请稍候</p></div></div></section>`;
}
function clearDataCache(prefix = '') {
  // A recalculation replaces both the payout details and the finance snapshot.
  if (prefix === 'monthly_performance_results') clearDataCache('project_month_finance');
  for (const key of [...state.dataCache.keys()]) {
    if (!prefix || key.startsWith(prefix)) state.dataCache.delete(key);
  }
}
async function fetchAllRows(table, select = '*', options = {}) {
  if (!supabaseClient) throw new Error('Supabase 未连接');
  const cacheKey = `${table}|${state.user?.id}|${select}|${JSON.stringify(options)}`;
  if (state.dataCache.has(cacheKey)) return state.dataCache.get(cacheKey);
  const promise = (async () => {
    const pageSize = Math.min(Number(options.pageSize) || 1000, 1000);
    const rows = [];
    for (let start = 0; ; start += pageSize) {
      let query = supabaseClient.from(table).select(select).range(start, start + pageSize - 1);
      if (options.eq) for (const [key, value] of Object.entries(options.eq)) query = query.eq(key, value);
      if (options.neq) for (const [key, value] of Object.entries(options.neq)) query = query.neq(key, value);
      if (options.gte) for (const [key, value] of Object.entries(options.gte)) query = query.gte(key, value);
      if (options.lt) for (const [key, value] of Object.entries(options.lt)) query = query.lt(key, value);
      if (options.order) query = query.order(options.order, { ascending: options.ascending ?? false });
      const { data, error } = await query;
      if (error) throw error;
      rows.push(...(data || []));
      if (!data || data.length < pageSize) break;
    }
    return rows;
  })();
  state.dataCache.set(cacheKey, promise);
  try { return await promise; }
  catch (error) { if (state.dataCache.get(cacheKey) === promise) state.dataCache.delete(cacheKey); throw error; }
}
function total(rows, selector) {
  return rows.reduce((sum, row) => sum + (Number(selector(row)) || 0), 0);
}
function groupBy(rows, keyFn) {
  const map = new Map();
  rows.forEach(row => {
    const key = keyFn(row);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(row);
  });
  return map;
}
function filterValues(row, key) {
  const raw = row?.[key];
  const values = Array.isArray(raw) ? raw : [raw];
  return values
    .map(value => value === null || value === undefined || value === '' ? '' : String(value))
    .map(value => key.includes('month') && /^\d{4}-\d{2}/.test(value) ? value.slice(0, 7) : value)
    .filter(Boolean);
}
function filterValue(row, key) {
  return filterValues(row, key)[0] || '';
}
function detectFilterFields(rows) {
  if (!rows.length) return [];
  const fields = [{ key: 'q', label: '搜索', type: 'search', placeholder: '搜索当前表格' }];
  const definitions = [
    ['bill_month', '账期'], ['payroll_month', '账期'], ['launch_month', '上线月份'],
    ['department', '部门'], ['subgroup', '下属小组'], ['content_type', '内容类型'],
    ['length_type', '长短篇'], ['setting', '古装/现代'], ['orientation', '横竖版'],
    ['audience', '男女频'], ['copyright_party', '版权方'], ['channel', '渠道'],
    ['category', '类型'], ['status', '状态'], ['settlement_status', '结转状态'],
    ['issue_type', '异常类型'], ['platform', '版权方'], ['employee_name', '员工']
  ];
  const found = new Set();
  definitions.forEach(([key, label]) => {
    if (found.has(key)) return;
    if (rows.some(row => filterValues(row, key).length)) {
      fields.push({ key, label, type: 'select' });
      found.add(key);
    }
  });
  return fields;
}
function filterBarHtml(rows, fields, tableId = '') {
  const saved = state.filterState[tableId] || {};
  return `<div class="data-filter-bar">${fields.map(field => {
    if (field.type === 'search') return `<label class="data-filter search"><span>⌕</span><input data-filter-q type="search" placeholder="${escapeHtml(field.placeholder || '搜索')}" value="${escapeHtml(saved.q || '')}"></label>`;
    const values = [...new Set(rows.flatMap(row => filterValues(row, field.key)).filter(Boolean))]
      .sort((a, b) => String(a).localeCompare(String(b), 'zh-CN'));
    return `<label class="data-filter"><span class="data-filter-dot"></span><span class="data-filter-label">${escapeHtml(field.label)}</span><select data-filter-key="${escapeHtml(field.key)}"><option value="">全部</option>${values.map(value => `<option value="${escapeHtml(value)}" ${saved[field.key]===value?'selected':''}>${escapeHtml(value)}</option>`).join('')}</select></label>`;
  }).join('')}<button class="data-filter-reset" type="button" data-filter-reset>↻ 重置</button></div>`;
}
function baseTable(columns, rows, options = {}) {
  if (!options.filters) options.filters = detectFilterFields(rows);
  const tableId = options.tableId || `table-${columns.map(c=>c.key).join('-')}`;
  const sortState = state.tableSort[tableId] || null;
  const head = columns.map(column => `<th class="sortable ${column.className||''}" data-sort-key="${escapeHtml(column.key)}">${escapeHtml(column.label)}<span class="sort-indicator">${sortState?.key===column.key?(sortState.dir==='asc'?' ↑':' ↓'):''}</span></th>`).join('');
  const body = rows.length
    ? rows.map((row, index) => `<tr class="filterable-row" data-row="${encodeURIComponent(JSON.stringify(row))}">${columns.map(column => `<td class="${column.align === 'left' ? 'text-left' : ''} ${column.className||''}">${column.render ? column.render(row, index) : escapeHtml(row[column.key] ?? '')}</td>`).join('')}</tr>`).join('')
    : `<tr><td colspan="${columns.length}" class="data-empty">暂无数据</td></tr>`;
  return `<div class="filtered-table" data-table-id="${escapeHtml(tableId)}">${filterBarHtml(rows, options.filters, tableId)}<div class="table-wrap data-table-wrap"><table class="data-table"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div><div class="table-foot"><span>显示 <b class="visible-count">${rows.length}</b> / ${rows.length} 条</span><div class="table-pager"><label>每页<select class="page-size">${[10,20,30,50].map(n=>`<option value="${n}" ${n===20?'selected':''}>${n}条</option>`).join('')}</select></label><button type="button" class="page-prev">上一页</button><span class="page-info">1 / 1</span><button type="button" class="page-next">下一页</button></div></div></div>`;
}
function companyRpmRows(rows) {
  const build = (label, subset) => {
    const dyIncome = total(subset, r => r.douyin_income);
    const hgIncome = total(subset, r => r.hongguo_income);
    const dyPlays = total(subset, r => r.douyin_plays);
    const hgPlays = total(subset, r => r.hongguo_plays);
    return {
      scope: label,
      count: new Set(subset.map(r => r.project_id).filter(Boolean)).size || subset.length,
      income: total(subset, r => r.total_income),
      dyIncome, hgIncome, dyPlays, hgPlays,
      dyRpm: dyPlays ? dyIncome / dyPlays * 10000 : 0,
      hgRpm: hgPlays ? hgIncome / hgPlays * 10000 : 0
    };
  };
  return [
    build('整体', rows),
    build('内容一部', rows.filter(r => r.department === '内容一部')),
    build('内容二部', rows.filter(r => r.department === '内容二部')),
    build('内容三部', rows.filter(r => r.department === '内容三部'))
  ];
}
function companyRpmTableHtml(rows) {
  return `<div class="filtered-table company-rpm-table" data-table-id="companyRpm">${filterBarHtml(rows, [
    {key:'bill_month',label:'账期',type:'select'}, {key:'length_type',label:'长短篇',type:'select'},
    {key:'content_type',label:'内容类型',type:'select'}, {key:'setting',label:'古装/现代',type:'select'},
    {key:'orientation',label:'横竖版',type:'select'}, {key:'department',label:'分管部门',type:'select'}, {key:'subgroup',label:'下属小组',type:'select'}
  ], 'companyRpm')}<div class="table-wrap data-table-wrap"><table class="data-table"><thead><tr>
    <th>范围</th><th>剧目数</th><th>总收益</th><th>抖音收入</th><th>抖音播放</th><th>抖音万播</th><th>红果收入</th><th>红果播放</th><th>红果万播</th>
  </tr></thead><tbody></tbody></table></div><div class="table-foot"><span>显示 <b class="visible-count">4</b> / 4 条</span></div></div>`;
}
function bindCompanyRpmTable(root, rows) {
  const panel = root.querySelector('.company-rpm-table');
  const tbody = panel.querySelector('tbody');
  const draw = () => {
    const q = panel.querySelector('[data-filter-q]')?.value.trim().toLowerCase() || '';
    const selects = [...panel.querySelectorAll('[data-filter-key]')].map(select => [select.dataset.filterKey, select.value]);
    const filtered = rows.filter(row => {
      if (q && !JSON.stringify(row).toLowerCase().includes(q)) return false;
      return selects.every(([key,value]) => !value || filterValues(row,key).includes(value));
    });
    tbody.innerHTML = companyRpmRows(filtered).map(r => `<tr><td><b>${escapeHtml(r.scope)}</b></td><td>${formatNumber(r.count)}</td><td>${formatMoney(r.income)}</td><td>${formatMoney(r.dyIncome)}</td><td>${formatNumber(r.dyPlays)}</td><td>${r.dyRpm.toFixed(2)}</td><td>${formatMoney(r.hgIncome)}</td><td>${formatNumber(r.hgPlays)}</td><td>${r.hgRpm.toFixed(2)}</td></tr>`).join('');
  };
  const persist = () => {
    state.filterState.companyRpm = state.filterState.companyRpm || {};
    panel.querySelectorAll('[data-filter-key]').forEach(select => { state.filterState.companyRpm[select.dataset.filterKey] = select.value; });
    try { localStorage.setItem('perf-filter-state', JSON.stringify(state.filterState)); } catch {}
    draw();
  };
  panel.querySelectorAll('[data-filter-key]').forEach(control => control.addEventListener('change', persist));
  panel.querySelector('[data-filter-reset]')?.addEventListener('click', () => {
    state.filterState.companyRpm = {};
    try { localStorage.setItem('perf-filter-state', JSON.stringify(state.filterState)); } catch {}
    panel.querySelectorAll('[data-filter-key]').forEach(select => { select.value = ''; });
    draw();
  });
  draw();
}

function openDetailModal(title, html) {
  let modal = document.getElementById('detailModal');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'detailModal';
    modal.className = 'detail-modal';
    modal.innerHTML = '<div class="detail-modal-card"><div class="detail-modal-head"><h3></h3><button type="button" data-modal-close>×</button></div><div class="detail-modal-body"></div></div>';
    document.body.appendChild(modal);
    modal.addEventListener('click', event => {
      if (event.target === modal || event.target.closest('[data-modal-close]')) modal.classList.add('hidden');
    });
  }
  modal.querySelector('.detail-modal-head h3').textContent = title;
  modal.querySelector('.detail-modal-body').innerHTML = html;
  modal.classList.remove('hidden');
}
function detailTable(rows, columns) {
  const head = columns.map(column => `<th>${escapeHtml(column.label)}</th>`).join('');
  const body = rows.length ? rows.map(row => `<tr>${columns.map(column => `<td>${column.render ? column.render(row) : escapeHtml(row[column.key] ?? '')}</td>`).join('')}</tr>`).join('') : `<tr><td colspan="${columns.length}" class="data-empty">暂无明细</td></tr>`;
  return `<div class="table-wrap detail-table-wrap"><table class="data-table"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
}
function projectDetailColumns() {
  return [
    {key:'project_title',label:'项目',render:r=>escapeHtml(r.project_title||'制作带教调整')},
    {key:'category',label:'绩效类型',render:r=>`<span class="data-tag purple">${escapeHtml(r.category)}</span>`},
    {key:'project_income',label:'剧目收入',render:r=>formatMoney(r.detail?.projectIncome ?? r.detail?.performanceIncome ?? 0)},
    {key:'amount',label:'个人分得',render:r=>formatMoney(r.amount)},
    {key:'douyin_plays',label:'抖音当月播放',render:r=>formatNumber(r.detail?.douyinPlays ?? 0)},
    {key:'hongguo_plays',label:'红果当月播放',render:r=>formatNumber(r.detail?.hongguoPlays ?? 0)}
  ];
}

function sortFilteredRows(panel, key, direction) {
  const tbody = panel.querySelector('tbody');
  if (!tbody) return;
  const ordered = [...tbody.querySelectorAll('.filterable-row')].sort((a, b) => {
    const av = JSON.parse(decodeURIComponent(a.dataset.row))[key];
    const bv = JSON.parse(decodeURIComponent(b.dataset.row))[key];
    const an = Number(av), bn = Number(bv);
    const result = Number.isFinite(an) && Number.isFinite(bn) && av !== '' && bv !== ''
      ? an - bn
      : String(av ?? '').localeCompare(String(bv ?? ''), 'zh-CN');
    return direction === 'asc' ? result : -result;
  });
  ordered.forEach(row => tbody.appendChild(row));
}
function bindDataFilters(root) {
  root.querySelectorAll('.filtered-table').forEach(panel => {
    const rows = [...panel.querySelectorAll('.filterable-row')].map(tr => {
      try { return { element: tr, row: JSON.parse(decodeURIComponent(tr.dataset.row)) }; } catch { return { element: tr, row: {} }; }
    });
    const apply = () => {
      const sortState = state.tableSort[tableId];
      if (sortState) {
        const isNum = value => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value));
        rows.sort((a, b) => {
          const av = a.row ? a.row[sortState.key] : undefined;
          const bv = b.row ? b.row[sortState.key] : undefined;
          const result = isNum(av) && isNum(bv) ? Number(av) - Number(bv) : String(av ?? '').localeCompare(String(bv ?? ''), 'zh-CN');
          return sortState.dir === 'asc' ? result : -result;
        });
        const tbody = panel.querySelector('tbody');
        if (tbody) rows.forEach(item => tbody.appendChild(item.element));
      }
      const q = panel.querySelector('[data-filter-q]')?.value.trim().toLowerCase() || '';
      const selects = [...panel.querySelectorAll('[data-filter-key]')].map(select => [select.dataset.filterKey, select.value]);
      const matched = rows.filter(({ row }) => {
        if (q && !JSON.stringify(row).toLowerCase().includes(q)) return false;
        return selects.every(([key,value]) => !value || filterValues(row,key).includes(value));
      });
      panel._matchedRows = matched.map(item => item.row);
      const pageState = state.tablePage[tableId] || { page:1, size:20 };
      const size = [10,20,30,50].includes(Number(pageState.size)) ? Number(pageState.size) : 20;
      const totalPages = Math.max(1, Math.ceil(matched.length / size));
      const page = Math.min(Math.max(1, Number(pageState.page) || 1), totalPages);
      state.tablePage[tableId] = { page, size };
      const start = (page-1)*size, end = start+size;
      const matchedSet = new Set(matched.map(item => item.element));
      matched.forEach(({element}, index) => element.classList.toggle('hidden', index < start || index >= end));
      rows.forEach(item => { if (!matchedSet.has(item.element)) item.element.classList.add('hidden'); });
      const count = panel.querySelector('.visible-count');
      if (count) count.textContent = matched.length;
      const info = panel.querySelector('.page-info');
      if (info) info.textContent = `${page} / ${totalPages}`;
      const sizeSelect = panel.querySelector('.page-size');
      if (sizeSelect) sizeSelect.value = String(size);
      const prev=panel.querySelector('.page-prev'), next=panel.querySelector('.page-next');
      if(prev) prev.disabled=page<=1;
      if(next) next.disabled=page>=totalPages;
    };
    const tableId = panel.dataset.tableId;
    const applyCurrentSort = () => {
      const sortState = state.tableSort[tableId];
      apply();
      panel.querySelectorAll('th[data-sort-key]').forEach(th => {
        th.querySelector('.sort-indicator').textContent = sortState?.key === th.dataset.sortKey
          ? (sortState.dir === 'asc' ? ' ↑' : ' ↓') : '';
      });
    };
    panel.querySelectorAll('th[data-sort-key]').forEach(th => th.addEventListener('click', () => {
      const key = th.dataset.sortKey;
      const previous = state.tableSort[tableId];
      const direction = previous?.key === key && previous.dir === 'asc' ? 'desc' : 'asc';
      state.tableSort[tableId] = { key, dir: direction };
      localStorage.setItem('perf-table-sort', JSON.stringify(state.tableSort));
      applyCurrentSort();
    }));
    applyCurrentSort();
    const persistAndApply = event => {
      state.filterState[tableId] = state.filterState[tableId] || {};
      state.filterState[tableId][event.target.dataset.filterKey || 'q'] = event.target.value;
      state.tablePage[tableId] = { ...(state.tablePage[tableId]||{}), page:1, size:(state.tablePage[tableId]?.size||20) };
      localStorage.setItem('perf-filter-state', JSON.stringify(state.filterState));
      localStorage.setItem('perf-table-page', JSON.stringify(state.tablePage));
      apply();
    };
    panel.querySelectorAll('[data-filter-q], [data-filter-key]').forEach(control => control.addEventListener('input', persistAndApply));
    panel.querySelectorAll('[data-filter-key]').forEach(control => control.addEventListener('change', persistAndApply));
    panel.querySelector('.page-size')?.addEventListener('change', event => {
      state.tablePage[tableId] = { page:1, size:Number(event.target.value)||20 };
      localStorage.setItem('perf-table-page', JSON.stringify(state.tablePage));
      apply();
    });
    panel.querySelector('.page-prev')?.addEventListener('click', () => {
      state.tablePage[tableId] = { ...(state.tablePage[tableId]||{size:20}), page:Math.max(1,(state.tablePage[tableId]?.page||1)-1) };
      localStorage.setItem('perf-table-page', JSON.stringify(state.tablePage));
      apply();
    });
    panel.querySelector('.page-next')?.addEventListener('click', () => {
      state.tablePage[tableId] = { ...(state.tablePage[tableId]||{size:20}), page:(state.tablePage[tableId]?.page||1)+1 };
      localStorage.setItem('perf-table-page', JSON.stringify(state.tablePage));
      apply();
    });
    panel.querySelector('[data-filter-reset]')?.addEventListener('click', () => {
      state.filterState[tableId] = {};
      localStorage.setItem('perf-filter-state', JSON.stringify(state.filterState));
      panel.querySelectorAll('[data-filter-q]').forEach(input => { input.value = ''; });
      panel.querySelectorAll('[data-filter-key]').forEach(select => { select.value = ''; });
      apply();
    });
  });
}
function dataStatusTag(value) {
  const kind = value === '在职' || value === 'normal' || value === 'completed' ? 'sky'
    : value === '离职' || value === '已忽略' ? 'gray'
    : value === '未超保底' ? 'gold' : 'purple';
  return `<span class="data-tag ${kind}">${escapeHtml(value ?? '—')}</span>`;
}

function projectRateDraftKey(row) { return `${row.project_id}||${row.bill_month}`; }
function projectRateEditor(row) {
  if (!canWrite('can_edit_income_rate')) return `${formatPct(row.income_rate,1)} <span class="muted">只读</span>`;
  if (state.projectRateDraft !== projectRateDraftKey(row)) return `${formatPct(row.income_rate,1)}${row.income_rate_locked?' <i class="lock-mark">已锁定</i>':''}`;
  return `<div class="rate-edit-wrap"><input class="copyright-input" data-project-rate type="number" min="0" max="100" step="0.1" value="${(Number(row.income_rate??.5)*100).toFixed(1)}"><span>%</span></div>`;
}
function projectRateAction(row) {
  if (!canWrite('can_edit_income_rate')) return '<span class="muted">只读</span>';
  const key=projectRateDraftKey(row);
  if(state.projectRateDraft===key)return `<div class="row-actions"><button class="ghost" data-project-rate-cancel>取消</button><button class="primary" data-project-rate-save="${row.project_id}" data-project-month="${row.bill_month}">确定</button></div>`;
  return `<button class="ghost" data-project-rate-edit="${row.project_id}" data-project-month="${row.bill_month}">修改</button>`;
}

const PERF_PRODUCTION_CATEGORIES = ['制作个人','制作带教扣款','制作带教收入','制作组长'];
const PERF_WRITER_CATEGORIES = ['编剧个人','编剧带教','编剧组长'];
const CHART_COLORS = ['#7c5cbf','#4a90d9','#e8a33d','#2fa8a0','#9aa4b4'];
function formatMoneyShort(value) {
  const n = Number(value || 0);
  if (Math.abs(n) >= 100000000) return `${(n/100000000).toFixed(2)}亿`;
  if (Math.abs(n) >= 10000) return `${(n/10000).toFixed(1)}万`;
  return formatMoney(n);
}
function donutChart(items, options = {}) {
  const list = (items || []).filter(item => Number(item.value) > 0);
  const total = list.reduce((sum, item) => sum + Number(item.value), 0);
  const R = 52, C = 2 * Math.PI * R;
  let offset = 0;
  const segs = list.map((item, index) => {
    const len = total ? (Number(item.value) / total) * C : 0;
    const seg = `<circle r="${R}" cx="70" cy="70" fill="none" stroke="${item.color || CHART_COLORS[index % CHART_COLORS.length]}" stroke-width="20" stroke-dasharray="${len.toFixed(2)} ${(C - len).toFixed(2)}" stroke-dashoffset="${(-offset).toFixed(2)}" transform="rotate(-90 70 70)"></circle>`;
    offset += len;
    return seg;
  }).join('');
  const legend = list.map((item, index) => `<li><span class="pie-dot" style="background:${item.color || CHART_COLORS[index % CHART_COLORS.length]}"></span><span class="pie-name">${escapeHtml(item.label)}</span><b>${formatMoney(item.value)}</b><em>${total ? (Number(item.value)/total*100).toFixed(1) : '0.0'}%</em></li>`).join('');
  return `<div class="pie-wrap"><svg viewBox="0 0 140 140" class="pie-svg">${segs}<text x="70" y="66" text-anchor="middle" class="pie-center-label">${escapeHtml(options.centerLabel || '合计')}</text><text x="70" y="85" text-anchor="middle" class="pie-center-value">${formatMoneyShort(total)}</text></svg><ul class="pie-legend">${legend || '<li class="muted">暂无数据</li>'}</ul></div>`;
}
function companyChartData(ctx, month) {
  const inMonth = value => !month || String(value || '').slice(0,7) === month;
  const revenue = ctx.revenue.filter(item => inMonth(item.m)).reduce((sum, item) => sum + item.v, 0);
  const copyright = ctx.finance.filter(item => inMonth(item.payroll_month)).reduce((sum, item) => sum + Number(item.copyright_deduction || 0), 0);
  const prodPay = ctx.perf.filter(item => inMonth(item.payroll_month) && PERF_PRODUCTION_CATEGORIES.includes(item.category)).reduce((sum, item) => sum + Number(item.amount || 0), 0);
  const writerPay = ctx.perf.filter(item => inMonth(item.payroll_month) && PERF_WRITER_CATEGORIES.includes(item.category)).reduce((sum, item) => sum + Number(item.amount || 0), 0);
  const isWriter = dept => String(dept || '').includes('编剧');
  const prodIncentive = ctx.incentives.filter(item => inMonth(item.payroll_month) && !isWriter(item.department)).reduce((sum, item) => sum + Number(item.amount || 0), 0);
  const writerIncentive = ctx.incentives.filter(item => inMonth(item.payroll_month) && isWriter(item.department)).reduce((sum, item) => sum + Number(item.amount || 0), 0);
  const productionTotal = prodPay + prodIncentive;
  const writerTotal = writerPay + writerIncentive;
  const profit = revenue - copyright - productionTotal - writerTotal;
  const deptIncome = {};
  ctx.finance.filter(item => inMonth(item.payroll_month)).forEach(item => {
    const project = ctx.projectMap.get(item.project_id);
    const dept = project?.department || '未归属';
    deptIncome[dept] = (deptIncome[dept] || 0) + Number(item.performance_income || 0);
  });
  return { revenue, copyright, productionTotal, writerTotal, profit, deptIncome };
}
function companyChartsHtml(month, ctx) {
  const data = companyChartData(ctx, month);
  const profitSlice = Math.max(0, data.profit);
  const monthLabel = month ? formatMonthCn(month) : '全年累计';
  return `<div class="panel-head"><div><h3>收益与绩效分布</h3><p>利润 = 公司总收益 − 版权方分得 − 制作绩效 − 编剧绩效（绩效含激励、带教、组长）</p></div>
    <label class="data-filter chart-month"><span class="data-filter-dot"></span><span class="data-filter-label">账期</span><select id="companyChartMonth"><option value="">全年累计</option>${ctx.months.map(m => `<option value="${m}" ${m===month?'selected':''}>${formatMonthCn(m)}</option>`).join('')}</select></label></div>
  <div class="chart-grid">
    <div class="chart-card">
      <h4>公司收益构成 <small>${monthLabel}</small></h4>
      ${donutChart([
        { label: '制作绩效合计', value: data.productionTotal, color: CHART_COLORS[0] },
        { label: '编剧绩效合计', value: data.writerTotal, color: CHART_COLORS[1] },
        { label: '公司留存利润', value: profitSlice, color: CHART_COLORS[2] }
      ], { centerLabel: '公司总收益' })}
      <p class="chart-note">总收益 ${formatMoney(data.revenue)}｜版权方分得 ${formatMoney(data.copyright)}${data.profit < 0 ? '｜⚠️ 利润为负' : ''}</p>
    </div>
    <div class="chart-card">
      <h4>三大部门剧目收入占比 <small>${monthLabel}</small></h4>
      ${donutChart(['内容一部','内容二部','内容三部'].map((dept, i) => ({ label: dept, value: data.deptIncome[dept] || 0, color: CHART_COLORS[i] })), { centerLabel: '剧目收入' })}
      <p class="chart-note">剧目收入 = 真实账单 − 版权方分得后再乘收入比例</p>
    </div>
  </div>`;
}
// Both income views use the same stored monthly amount. Deduction rounding and
// historical license thresholds are handled only by the payroll calculation.
async function loadProjectFinance() {
  const fields = 'project_id,payroll_month,performance_income,douyin_plays,hongguo_plays';
  const rows = await fetchAllRows('project_month_finance',
    canRead('company') ? `${fields},bill_income,copyright_deduction,income_rate` : fields,
    { neq: { bill_income: 0 }, order: 'id', ascending: true, pageSize: 1000 });
  return rows.filter(row => row.project_id);
}
function incomeAdjustmentRows(finance, projectMap, incomeRates, natural) {
  const key = (id, month) => `${id}||${String(month).slice(0, 7)}`;
  const lockMap = new Map(incomeRates.map(r => [key(r.project_id, r.payroll_month), r.manual_locked]));
  const rpmMap = new Map(natural.map(r => [key(r.project_id, r.bill_month), r]));
  return finance.filter(f => projectMap.has(f.project_id)).map(f => {
    const project = projectMap.get(f.project_id);
    const monthKey = key(f.project_id, f.payroll_month);
    const rpm = rpmMap.get(monthKey);
    return {
      project_id: f.project_id, bill_month: String(f.payroll_month).slice(0, 7),
      title: project.title, department: project.department, subgroup: project.subgroup || '部门直属',
      content_type: project.content_type, length_type: project.length_type,
      production_mode: project.production_is_collaboration ? '多人合作' : '单制作',
      production_leader_name: project.production_leader_name, production_name: project.production_name,
      bill_income: Number(f.bill_income), internal_bill_amount: Math.max(Number(f.bill_income) - Number(f.copyright_deduction), 0),
      douyin_rpm: rpm?.douyin_rpm, hongguo_rpm: rpm?.hongguo_rpm,
      income_rate: Number(f.income_rate), income_rate_locked: !!lockMap.get(monthKey),
      internal_income: Number(f.performance_income)
    };
  });
}

async function renderCompanyData(root, token = state.renderToken) {
  root.innerHTML = loadingPanel();
  const [natural, nonNatural, small, projects, incomeRates, chartPerf, chartIncentives, chartFinance] = await Promise.all([
    fetchAllRows('natural_flow_bills', '*', { pageSize: 1000 }),
    fetchAllRows('non_natural_flow_bills', '*', { pageSize: 1000 }),
    fetchAllRows('small_channel_bills', '*', { pageSize: 1000 }),
    fetchAllRows('projects', '*', { pageSize: 1000 }),
    fetchAllRows('project_monthly_income_rates', '*', { pageSize: 1000 }),
    fetchAllRows('monthly_performance_results', 'payroll_month,category,amount', { pageSize: 1000 }),
    fetchAllRows('monthly_incentives', 'payroll_month,amount,department', { pageSize: 1000 }),
    loadProjectFinance()
  ]);
  if (token !== state.renderToken) return;
  const totalRevenue = total(natural, r => r.total_income) + total(nonNatural, r => r.total_income) + total(small, r => r.tax_amount);
  const chartMonths = [...new Set([
    ...natural.map(r => String(r.bill_month || '').slice(0,7)),
    ...nonNatural.map(r => String(r.bill_month || '').slice(0,7)),
    ...small.map(r => String(r.payroll_month || '').slice(0,7)),
    ...chartPerf.map(r => String(r.payroll_month || '').slice(0,7))
  ].filter(Boolean))].sort().reverse();
  const deptRevenue = department => [...natural, ...nonNatural, ...small]
    .filter(r => r.department === department)
    .reduce((sum, r) => sum + Number(r.total_income ?? r.tax_amount ?? 0), 0);
  const projectMap = new Map(projects.map(p => [p.id,p]));
  const savedChartMonth = state.companyChartMonth !== undefined
    ? state.companyChartMonth
    : (() => { try { return localStorage.getItem('perf-company-chart-month') || ''; } catch { return ''; } })();
  const chartMonth = chartMonths.includes(savedChartMonth) ? savedChartMonth : '';
  state.companyChartMonth = chartMonth;
  const chartCtx = {
    months: chartMonths,
    projectMap,
    revenue: [
      ...natural.map(r => ({ m: r.bill_month, v: Number(r.total_income || 0) })),
      ...nonNatural.map(r => ({ m: r.bill_month, v: Number(r.total_income || 0) })),
      ...small.map(r => ({ m: r.payroll_month, v: Number(r.tax_amount || 0) }))
    ],
    perf: chartPerf,
    incentives: chartIncentives,
    finance: chartFinance
  };
  const subgroupOf = projectId => projectMap.get(projectId)?.subgroup || '部门直属';
  const billRows = [...natural, ...nonNatural].map(r => ({ ...r, subgroup: subgroupOf(r.project_id) }));
  const incomeRatioRows = incomeAdjustmentRows(chartFinance, projectMap, incomeRates, natural);
  const naturalRows = natural.map(r => ({ ...r, subgroup: subgroupOf(r.project_id) }));
  const nonNaturalRows = nonNatural.map(r => ({ ...r, subgroup: subgroupOf(r.project_id) }));
  const smallRows = small.map(r => ({ ...r, subgroup: subgroupOf(r.project_id) }));
  const summaryRows = companyRpmRows(billRows);
  const naturalColumns = [
    ['title','作品名称'],['organization','机构'],['bill_month','账期'],
    ['department','分管部门'],['subgroup','下属小组'],['copyright_party','版权方'],['content_type','内容类型'],['length_type','长短篇'],['audience','男女频'],
    ['setting','古装/现代'],['orientation','横竖版'],['total_income','当月收入'],
    ['douyin_income','抖音端收入'],['hongguo_income','红果收入'],['douyin_rpm','抖音万播'],['hongguo_rpm','红果万播'],
    ['douyin_plays','抖音播放'],['hongguo_plays','红果播放'],['fanqie_free','番茄免费'],['fanqie_paid','番茄付费'],
    ['fanqie_overseas','番茄海外'],['douyin_native_free','抖音原生免费'],['douyin_native_paid','抖音原生付费'],
    ['managed_revenue','全域托管'],['distribution_revenue','分销平台'],['acquisition_revenue','拉新收入'],
    ['incentive_revenue','专项激励'],['platform_adjustment','平台调整'],['refund','退款']
  ].map(([key, label]) => ({
    key, label, render: row => ['total_income','douyin_income','hongguo_income','fanqie_free','fanqie_paid','fanqie_overseas','douyin_native_free','douyin_native_paid','managed_revenue','distribution_revenue','acquisition_revenue','incentive_revenue','platform_adjustment','refund'].includes(key)
      ? formatMoney(row[key]) : ['douyin_rpm','hongguo_rpm'].includes(key) ? Number(row[key] || 0).toFixed(2) : ['douyin_plays','hongguo_plays'].includes(key) ? formatNumber(row[key]) : row[key]
  }));
  const nonNaturalColumns = [
    ['title','作品名称'],['organization','机构'],['bill_month','账期'],['department','分管部门'],['subgroup','下属小组'],
    ['copyright_party','版权方'],['content_type','内容类型'],['length_type','长短篇'],['audience','男女频'],['setting','古装/现代'],
    ['orientation','横竖版'],['total_income','当月收入'],['douyin_income','抖音端收入'],
    ['hongguo_income','红果收入'],['douyin_rpm','抖音万播'],['hongguo_rpm','红果万播'],['douyin_plays','抖音播放'],['hongguo_plays','红果播放'],
    ['delivery_free','投放免费'],['mounted_free','挂载免费'],['delivery_paid','投放付费'],['mounted_paid','挂载付费'],['platform_adjustment','平台调整'],['refund','退款']
  ].map(([key, label]) => ({ key, label, render: row => ['total_income','douyin_income','hongguo_income','delivery_free','mounted_free','delivery_paid','mounted_paid','platform_adjustment','refund'].includes(key) ? formatMoney(row[key]) : ['douyin_rpm','hongguo_rpm'].includes(key) ? Number(row[key] || 0).toFixed(2) : ['douyin_plays','hongguo_plays'].includes(key) ? formatNumber(row[key]) : row[key] }));
  root.innerHTML = `
    <section class="hero"><div><span class="eyebrow-tag">2026年 · 真实账单</span><h3>公司收益总览</h3><p>自然流、非自然流与小渠道收入已直接读取 Supabase；万播按汇总收入和汇总播放计算。</p></div></section>
    <div class="kpi-grid">
      <div class="kpi"><span class="kpi-label">公司总收益</span><b class="kpi-value">${formatMoney(totalRevenue)}</b><small class="kpi-hint">自然流+非自然流+小渠道税后</small></div>
      ${['内容一部','内容二部','内容三部'].map(dept => `<div class="kpi"><span class="kpi-label">${dept}</span><b class="kpi-value">${formatMoney(deptRevenue(dept))}</b><small class="kpi-hint">2026年累计</small></div>`).join('')}
    </div>
    <section class="panel" id="companyCharts">${companyChartsHtml(chartMonth, chartCtx)}</section>
    <section class="panel"><div class="panel-head"><div><h3>整体 / 部门万播统计</h3><p>固定显示整体和三个内容部，筛选后重新汇总</p></div></div>${companyRpmTableHtml(billRows)}</section>
    <section class="panel"><div class="panel-head"><div><h3>自然流量账单明细</h3><p>完整保留模板字段；逐剧万播使用模板原值</p></div></div>${baseTable(naturalColumns, naturalRows)}</section>
    <section class="panel"><div class="panel-head"><div><h3>非自然流量账单明细</h3><p>全部账期</p></div></div>${baseTable(nonNaturalColumns, nonNaturalRows)}</section>
    <section class="panel"><div class="panel-head"><div><h3>小渠道账单明细</h3><p>收入使用税后金额，剧目使用抖音上线剧名</p></div></div>${baseTable([
      {key:'douyin_title',label:'抖音上线剧名'},{key:'original_channel_title',label:'小渠道上线剧名'},{key:'payroll_month',label:'账期'},{key:'channel',label:'渠道'},
      {key:'settlement_amount',label:'结算金额',render:r=>formatMoney(r.settlement_amount)},{key:'tax_amount',label:'税后金额',render:r=>formatMoney(r.tax_amount)},
      {key:'department',label:'分管部门',render:r=>r.department||'未匹配'},{key:'subgroup',label:'下属小组'}
    ], smallRows)}</section>
    <section class="panel"><div class="panel-head"><div><h3>剧目收入比例调整</h3><p>按剧目和账期展示已计算的绩效收入，与剧目收入页一致</p></div></div>${baseTable([
      {key:'bill_month',label:'账期',render:r=>formatMonthCn(r.bill_month)},{key:'title',label:'剧名'},{key:'department',label:'分管部门'},{key:'subgroup',label:'下属小组'},{key:'content_type',label:'内容类型'},{key:'length_type',label:'长短篇'},
      {key:'production_mode',label:'制作方式'},{key:'production_leader_name',label:'制作组长'},{key:'production_name',label:'制作人员'},
      {key:'bill_income',label:'账单收入',render:r=>formatMoney(r.bill_income)},{key:'internal_bill_amount',label:'对内账单金额',render:r=>formatMoney(r.internal_bill_amount)},
      {key:'douyin_rpm',label:'抖音万播',render:r=>Number(r.douyin_rpm||0).toFixed(2)},{key:'hongguo_rpm',label:'红果万播',render:r=>Number(r.hongguo_rpm||0).toFixed(2)},
      {key:'income_rate',label:'剧目收入比例',render:r=>projectRateEditor(r)},{key:'internal_income',label:'对内剧目收入',render:r=>formatMoney(r.internal_income)},{key:'actions',label:'操作',render:r=>projectRateAction(r)}
    ], incomeRatioRows, {tableId:'projectIncomeRates',filters:[{key:'q',label:'搜索',type:'search',placeholder:'搜索剧名'},{key:'bill_month',label:'账期',type:'select'},{key:'department',label:'分管部门',type:'select'},{key:'subgroup',label:'下属小组',type:'select'},{key:'content_type',label:'内容类型',type:'select'},{key:'length_type',label:'长短篇',type:'select'}]})}</section>`;
  bindDataFilters(root);
  bindCompanyRpmTable(root, billRows);
  const bindCompanyCharts = () => {
    const panel = root.querySelector('#companyCharts');
    const select = panel && panel.querySelector('#companyChartMonth');
    if (!select) return;
    select.onchange = event => {
      state.companyChartMonth = event.target.value;
      try { localStorage.setItem('perf-company-chart-month', state.companyChartMonth); } catch {}
      panel.innerHTML = companyChartsHtml(state.companyChartMonth, chartCtx);
      bindCompanyCharts();
    };
  };
  bindCompanyCharts();
  if (!canWrite('can_edit_income_rate')) return;
  root.querySelectorAll('[data-project-rate-edit]').forEach(button=>button.onclick=()=>{state.projectRateDraft=`${button.dataset.projectRateEdit}||${button.dataset.projectMonth}`;renderCompanyData(root);});
  root.querySelectorAll('[data-project-rate-cancel]').forEach(button=>button.onclick=()=>{state.projectRateDraft=null;renderCompanyData(root);});
  root.querySelectorAll('[data-project-rate-save]').forEach(button=>button.onclick=async()=>{const input=root.querySelector('[data-project-rate]');const rate=(Number(input?.value)||0)/100;const{error}=await supabaseClient.rpc('update_project_income_rate_and_recalculate',{p_project_id:button.dataset.projectRateSave,p_month:`${button.dataset.projectMonth}-01`,p_income_rate:rate});if(error)return toast(error.message);clearDataCache('project_monthly_income_rates');clearDataCache('monthly_performance_results');state.projectRateDraft=null;toast('剧目收入比例已保存并重算');if (token === state.renderToken) await renderCompanyData(root);});
}

async function renderProjectsData(root, token = state.renderToken) {
  root.innerHTML = loadingPanel('正在读取剧目收入…');
  const [projects, finance, statusMap] = await Promise.all([
    fetchAllRows('projects', '*', { order: 'launch_at' }),
    loadProjectFinance(),
    loadEmployeeStatusMap()
  ]);
  if (token !== state.renderToken) return;
  const projectMap = new Map(projects.map(item => [item.id, item]));
  const rows = finance
    .filter(item => projectMap.has(item.project_id))
    .map(item => {
      const project = projectMap.get(item.project_id);
      return {
        title: project.title, original_title: project.original_title, launch_month: project.launch_month,
        department: project.department, subgroup: project.subgroup || '部门直属', length_type: project.length_type,
        content_type: project.content_type, setting: project.setting, orientation: project.orientation,
        audience: project.audience, copyright_party: project.copyright_party,
        production_is_collaboration: project.production_is_collaboration,
        production_leader_name: project.production_leader_name, production_name: project.production_name,
        bill_month: String(item.payroll_month).slice(0,7),
        performance_income: Number(item.performance_income || 0),
        dyp: Number(item.douyin_plays || 0),
        hgp: Number(item.hongguo_plays || 0)
      };
    });
  root.innerHTML = `<section class="hero"><div><span class="eyebrow-tag">共 ${rows.length} 条剧目月度收入</span><h3>剧目收入</h3><p>展示员工绩效口径的剧目收入，包含全部单制作与多人合作剧目。</p></div></section>
  <section class="panel">${baseTable([
    {key:'bill_month',label:'账期',render:r=>formatMonthCn(r.bill_month)},{key:'title',label:'剧名'},{key:'department',label:'分管部门'},{key:'subgroup',label:'下属小组'},{key:'length_type',label:'长短篇'},{key:'content_type',label:'内容类型'},
    {key:'production_is_collaboration',label:'制作方式',render:r=>`<span class="data-tag ${r.production_is_collaboration?'purple':'sky'}">${r.production_is_collaboration?'多人合作':'单制作'}</span>`},
    {key:'production_leader_name',label:'制作组长',render:r=>employeeNameHtml(r.production_leader_name,statusMap)},{key:'production_name',label:'制作人员',render:r=>employeeNameHtml(r.production_name,statusMap)},
    {key:'performance_income',label:'剧目收入',render:r=>formatMoney(r.performance_income)},
    {key:'dyp',label:'抖音播放',render:r=>formatNumber(r.dyp)},{key:'hgp',label:'红果播放',render:r=>formatNumber(r.hgp)}
  ], rows)}</section>`;
  bindDataFilters(root);
}
const performancePages = {
  '制作个人': 'production', '制作带教收入': 'production', '制作带教扣款': 'production', '制作组长': 'production',
  '编剧个人': 'writers', '编剧带教': 'writers', '编剧组长': 'writers'
};
const leaderBuckets = {
  personal: ['制作个人', '编剧个人'],
  mentor: ['制作带教收入', '制作带教扣款', '编剧带教'],
  leader: ['制作组长', '编剧组长']
};
const personKey = row => String(row.employee_no || `name:${row.employee_name}`);
const personMonthKey = row => `${personKey(row)}||${row.payroll_month}`;
async function loadMonthlyResults() {
  const rows = await fetchAllRows('monthly_performance_results',
    'payroll_month,category,employee_no,employee_name,department,project_title,amount,detail',
    { order: 'id', ascending: true, pageSize: 1000 });
  return rows.filter(row => canRead(performancePages[row.category]) &&
    (!leaderBuckets.leader.includes(row.category) || canRead('leaders')));
}
function visibleIncentives(rows) {
  return rows.filter(row => {
    if (row.department === '编剧部') return canRead('writers');
    if (['内容一部','内容二部','内容三部','制作部'].includes(row.department)) return canRead('production');
    return canRead('production') && canRead('writers');
  });
}
function categorySummary(rows, categories) {
  const map = new Map();
  rows.filter(row => categories.includes(row.category)).forEach(row => {
    const employeeNo = row.employee_no;
    const key = personMonthKey(row);
    if (!map.has(key)) map.set(key, { employee_no:employeeNo || null, employee_name:row.employee_name, department:row.department, payroll_month:row.payroll_month, total:0 });
    const item = map.get(key); item.total += Number(row.amount || 0); item.department = item.department || row.department; item.employee_no = item.employee_no || employeeNo || null;
  });
  return [...map.values()].sort((a,b)=>String(b.payroll_month).localeCompare(String(a.payroll_month))||b.total-a.total);
}

function buildIncentiveMap(incentives) {
  const map = new Map();
  visibleIncentives(incentives || []).forEach(row => {
    const amount = Number(row.amount || 0);
    if (row.employee_name) map.set(`${row.employee_name}||${row.payroll_month}`, amount);
    map.set(`${row.employee_no || row.employee_name}||${row.payroll_month}`, amount);
  });
  return map;
}
async function renderPerformanceData(root, kind, token = state.renderToken) {
  root.innerHTML = loadingPanel();
  const [allRows, statusMap, incentives, employeeGroups] = await Promise.all([loadMonthlyResults(), loadEmployeeStatusMap(), fetchAllRows('monthly_incentives', '*', { pageSize: 1000 }), fetchAllRows('employees', 'employee_no,name,subgroup', { pageSize: 1000 })]);
  if (token !== state.renderToken) return;
  const isProduction = kind === 'production';
  const subgroupByKey = new Map();
  (employeeGroups || []).forEach(e => { if (e.employee_no) subgroupByKey.set(String(e.employee_no), e.subgroup); if (e.name) subgroupByKey.set(e.name, e.subgroup); });
  const subgroupFor = r => subgroupByKey.get(String(r.employee_no || '')) || subgroupByKey.get(r.employee_name) || '部门直属';
  const leaderCategory = isProduction ? '制作组长' : '编剧组长';
  const leaderKeys = new Set(allRows.filter(row => row.category === leaderCategory).map(personMonthKey));
  const rows = allRows.filter(row => !leaderKeys.has(personMonthKey(row)));
  const categories = isProduction ? ['制作个人','制作带教扣款','制作带教收入'] : ['编剧个人','编剧带教'];
  const baseCategories = isProduction ? ['制作个人'] : ['编剧个人'];
  const mentorCategories = isProduction ? ['制作带教收入','制作带教扣款'] : ['编剧带教'];
  const incentiveMap = buildIncentiveMap(incentives);
  const rowKey = row => `${row.employee_no || row.employee_name}||${row.payroll_month}`;
  const baseSummary = categorySummary(rows, baseCategories);
  const mentorSummary = categorySummary(rows, mentorCategories);
  const mentorMap = new Map(mentorSummary.map(row => [rowKey(row), Number(row.total||0)]));
  const summaryMap = new Map();
  baseSummary.forEach(row => summaryMap.set(rowKey(row), {...row}));
  mentorSummary.forEach(row => { const k=rowKey(row); if (!summaryMap.has(k)) summaryMap.set(k, {...row, total:0}); });
  const summary = [...summaryMap.entries()].map(([k, row]) => {
    const performance_amount = Number(row.total||0);
    const mentor_amount = mentorMap.get(k) || 0;
    const incentive_amount = incentiveMap.get(k) || 0;
    return {...row, subgroup:subgroupFor(row), performance_amount, mentor_amount, incentive_amount, total: performance_amount + mentor_amount + incentive_amount};
  }).sort((a,b)=>String(b.payroll_month).localeCompare(String(a.payroll_month))||b.total-a.total);
  const incentiveCategories = isProduction ? ['制作个人','制作带教扣款','制作带教收入','制作组长'] : ['编剧个人','编剧带教','编剧组长'];
  const incentiveRows = categorySummary(allRows, incentiveCategories).map(row => ({...row,subgroup:subgroupFor(row),incentive_amount:incentiveMap.get(`${row.employee_no || row.employee_name}||${row.payroll_month}`)||0}));
  const detail = rows.filter(row => categories.includes(row.category)).sort((a,b)=>b.amount-a.amount);
  root.innerHTML = `<section class="hero"><div><span class="eyebrow-tag">全部账期 · 已计算</span><h3>${isProduction?'制作绩效':'编剧绩效'}</h3><p>数据来自 Supabase 月度绩效结果表。</p></div><div class="hero-actions"><button class="primary" data-export-performance>导出员工绩效汇总</button></div></section>

  <section class="panel"><div class="panel-head"><div><h3>员工绩效汇总</h3><p>${isProduction?'制作个人及制作带教':'编剧个人及编剧带教'}</p></div></div>${baseTable([
    {key:'payroll_month',label:'账期',render:r=>formatMonthCn(r.payroll_month)},{key:'employee_no',label:'工号',render:r=>escapeHtml(r.employee_no || '待核对')},{key:'employee_name',label:'姓名',render:r=>`<button class="link-button" data-employee-detail="${escapeHtml(r.employee_name)}" data-person-key="${escapeHtml(personKey(r))}" data-payroll-month="${escapeHtml(r.payroll_month)}">${employeeNameHtml(r.employee_name,statusMap)}</button>`},{key:'department',label:'分管部门'},{key:'subgroup',label:'下属小组'},{key:'performance_amount',label:'绩效分成',render:r=>formatMoney(r.performance_amount)},{key:'mentor_amount',label:'带教收入',render:r=>formatMoney(r.mentor_amount)},{key:'incentive_amount',label:'激励发放',render:r=>formatMoney(r.incentive_amount)},{key:'total',label:'总计',render:r=>formatMoney(r.total)}
  ], summary, {tableId:isProduction?'productionPeopleSummary':'writerPeopleSummary'})}</section>
  <section class="panel"><div class="panel-head"><div><h3>激励发放</h3><p>激励金额单独列示，计入当月绩效合计</p></div></div>${baseTable([
    {key:'payroll_month',label:'账期',render:r=>formatMonthCn(r.payroll_month)},{key:'employee_no',label:'工号',render:r=>escapeHtml(r.employee_no || '待核对')},{key:'employee_name',label:'姓名'},{key:'department',label:'分管部门'},{key:'subgroup',label:'下属小组'},
    {key:'incentive_amount',label:'激励金额',render:r=>canWrite('can_edit_incentives') ? `<input class="incentive-input" type="number" min="0" step="0.01" value="${Number(r.incentive_amount||0).toFixed(2)}" data-incentive-input="${escapeHtml(`${r.employee_no||r.employee_name}||${r.payroll_month}`)}">` : formatMoney(r.incentive_amount)},
    {key:'actions',label:'操作',render:r=>canWrite('can_edit_incentives') ? `<button class="ghost" data-incentive-save="${escapeHtml(`${r.employee_no||r.employee_name}||${r.payroll_month}`)}" data-employee-no="${escapeHtml(r.employee_no||'')}" data-employee-name="${escapeHtml(r.employee_name)}" data-department="${escapeHtml(r.department||'')}">保存</button>` : '<span class="muted">只读</span>'}
  ], incentiveRows, {tableId:isProduction?'productionIncentives':'writerIncentives'})}</section>
  <section class="panel"><div class="panel-head"><div><h3>项目绩效明细</h3><p>共 ${detail.length} 条</p></div></div>${baseTable([
    {key:'payroll_month',label:'账期',render:r=>formatMonthCn(r.payroll_month)},{key:'employee_name',label:'员工'},{key:'category',label:'类型',render:r=>`<span class="data-tag purple">${escapeHtml(r.category)}</span>`},
    {key:'project_title',label:'项目',render:r=>r.project_title||'制作带教调整'},{key:'amount',label:'金额',render:r=>formatMoney(r.amount)}
  ], detail)}</section>`;
  bindDataFilters(root);
  root.querySelector('[data-export-performance]').onclick = () => {
    const tableId = isProduction ? 'productionPeopleSummary' : 'writerPeopleSummary';
    const panel = root.querySelector(`[data-table-id="${tableId}"]`);
    const exportRows = panel._matchedRows || [...panel.querySelectorAll('.filterable-row:not(.hidden)')].map(tr => JSON.parse(decodeURIComponent(tr.dataset.row)));
    const rows = exportRows.map(item => ({
      '账期': formatMonthCn(item.payroll_month), '工号': item.employee_no || '', '姓名': item.employee_name || '', '部门': item.department || '', '绩效分成': item.performance_amount, '带教收入': item.mentor_amount, '激励发放': item.incentive_amount, '总计': item.total
    }));
    if (!rows.length) return toast('当前筛选没有可导出的数据');
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(rows), isProduction ? '制作绩效' : '编剧绩效');
    XLSX.writeFile(workbook, `${isProduction ? '制作绩效' : '编剧绩效'}汇总-当前筛选.xlsx`);
  };
  root.querySelectorAll('[data-incentive-save]').forEach(button => button.onclick = async () => {
    if (!canWrite('can_edit_incentives')) return;
    const key = button.dataset.incentiveSave;
    const input = root.querySelector(`[data-incentive-input="${CSS.escape(key)}"]`);
    if (!input) return;
    button.disabled = true;
    try {
      const { error } = await supabaseClient.rpc('save_monthly_incentive', {
        p_month:key.split('||').pop(), p_employee_key:key,
        p_employee_no:button.dataset.employeeNo||null, p_employee_name:button.dataset.employeeName,
        p_department:button.dataset.department||null, p_amount:Number(input.value)||0
      });
      if (error) throw error;
      clearDataCache('monthly_incentives');
      toast('激励金额已保存');
      if (token === state.renderToken) await renderPerformanceData(root, kind);
    } catch (error) { toast(error?.message||'保存失败'); button.disabled=false; }
  });
  root.querySelectorAll('[data-employee-detail]').forEach(button => button.onclick = () => {
    const employeeName = button.dataset.employeeDetail;
    const payrollMonth = button.dataset.payrollMonth;
    const employeeRows = detail.filter(row => personKey(row) === button.dataset.personKey && row.payroll_month === payrollMonth);
    openDetailModal(`${employeeName} · ${formatMonthCn(payrollMonth)}绩效明细`, detailTable(employeeRows, projectDetailColumns()));
  });
}


async function renderMentoringData(root, token = state.renderToken) {
  root.innerHTML = loadingPanel();
  const [results, allDeductions, relationships, employees] = await Promise.all([
    loadMonthlyResults(),
    fetchAllRows('mentor_deductions', '*', { pageSize: 1000 }),
    fetchAllRows('mentor_relationships', '*', { pageSize: 1000 }),
    fetchAllRows('employees', 'employee_no,name,department,subgroup,status', { pageSize: 1000 })
  ]);
  if (token !== state.renderToken) return;
  const availableMonths = [...new Set([
    ...allDeductions.map(item => String(item.payroll_month).slice(0,7)),
    ...results.map(item => String(item.payroll_month).slice(0,7)),
    activeMonthKey()
  ])].sort().reverse();
  const selectedMonth = state.mentorMonth && availableMonths.includes(state.mentorMonth) ? state.mentorMonth : (availableMonths[0] || activeMonthKey());
  state.mentorMonth = selectedMonth;
  const visibleRelationships = relationships.filter(item => item.active || item.closed_at);
  const employeeMap = new Map(employees.map(item => [item.employee_no, item]));
  const currentDeductionMap = new Map(allDeductions.filter(item => String(item.payroll_month).startsWith(selectedMonth)).map(item => [item.mentee_employee_no, item]));
  const personalMap = new Map();
  results.filter(row => String(row.payroll_month).startsWith(selectedMonth) && row.category === '制作个人').forEach(row => {
    const key = row.employee_no || row.employee_name;
    personalMap.set(key, (personalMap.get(key) || 0) + Number(row.amount || 0));
  });
  const rows = visibleRelationships.map(relationship => {
    const current = currentDeductionMap.get(relationship.mentee_employee_no);
    const totalPaid = allDeductions
      .filter(item => item.mentee_employee_no === relationship.mentee_employee_no && String(item.payroll_month).slice(0,7) <= selectedMonth)
      .reduce((sum, item) => sum + Number(item.amount || 0), 0);
    const currentAmount = Number(current?.amount || 0);
    const manuallyClosed = !!relationship.closed_at || relationship.active === false;
    const remaining = manuallyClosed ? 0 : Math.max(0, 2500 - totalPaid);
    return {
      ...relationship,
      current_record_id: current?.id || null,
      mentee_name: employeeMap.get(relationship.mentee_employee_no)?.name || relationship.mentee_employee_no,
      mentee_status: employeeMap.get(relationship.mentee_employee_no)?.status || '',
      subgroup: employeeMap.get(relationship.mentee_employee_no)?.subgroup || '部门直属',
      mentor_name: employeeMap.get(relationship.mentor_employee_no)?.name || relationship.mentor_employee_no,
      mentor_status: employeeMap.get(relationship.mentor_employee_no)?.status || '',
      current_amount: currentAmount,
      total_paid: totalPaid,
      history_paid: Math.max(0, totalPaid - currentAmount),
      remaining,
      personal_performance: personalMap.get(relationship.mentee_employee_no) || 0,
      mentorship_status: manuallyClosed || remaining <= 0 ? '已结束带教' : '未结束带教'
    };
  });
  const monthLabel = formatMonthCn(selectedMonth);
  root.innerHTML = `<section class="hero"><div><span class="eyebrow-tag">${monthLabel}</span><h3>制作带教绩效</h3><p>筛选账期后，本月分配就是针对该账期的调整。</p></div></section>
  <section class="panel"><div class="data-filter-bar"><label class="data-filter"><span class="data-filter-dot"></span><span class="data-filter-label">账期</span><select id="mentorMonth">${availableMonths.map(month=>`<option value="${month}" ${month===selectedMonth?'selected':''}>${formatMonthCn(month)}</option>`).join('')}</select></label></div>${baseTable([
    {key:'mentee_name',label:'徒弟',render:r=>`<button class="link-button" data-mentor-history="${escapeHtml(r.mentee_employee_no)}">${employeeNameHtml(r.mentee_name,new Map([[r.mentee_name,r.mentee_status]]))}</button>`},
    {key:'mentor_name',label:'师傅',render:r=>employeeNameHtml(r.mentor_name,new Map([[r.mentor_name,r.mentor_status]]))},{key:'department',label:'分管部门'},{key:'subgroup',label:'下属小组'},
    {key:'personal_performance',label:`徒弟${monthLabel}制作绩效`,render:r=>formatMoney(r.personal_performance)},
    {key:'current_amount',label:`${monthLabel}分配`,render:r=>(r.mentorship_status==='已结束带教'||!canWrite('can_edit_mentoring'))?formatMoney(r.current_amount):`<select class="mentor-edit-select" data-mentor-edit="${escapeHtml(r.mentee_employee_no)}">${[0,500,1000,1500,2000,2500].filter(value=>value<=Math.max(r.remaining+r.current_amount,r.current_amount)).map(value=>`<option value="${value}" ${Number(r.current_amount)===value?'selected':''}>${value}</option>`).join('')}</select>`},
    {key:'history_paid',label:'历史已扣',render:r=>formatMoney(r.history_paid)},
    {key:'remaining',label:'剩余可分配',render:r=>formatMoney(r.remaining)},
    {key:'mentorship_status',label:'状态',render:r=>`<span class="data-tag ${r.mentorship_status==='已结束带教'?'gray':'gold'}">${r.mentorship_status}</span>`}
  ], rows, { filters: [
    { key:'q', label:'搜索', type:'search', placeholder:'搜索徒弟或师傅' },
    { key:'department', label:'分管部门', type:'select' },
    { key:'subgroup', label:'下属小组', type:'select' },
    { key:'mentorship_status', label:'带教状态', type:'select' }
  ] })}</section>`;
  bindDataFilters(root);
  root.querySelector('#mentorMonth').onchange = event => { state.mentorMonth = event.target.value; try { localStorage.setItem('perf-mentor-month', state.mentorMonth); } catch {} renderMentoringData(root); };
  root.querySelectorAll('[data-mentor-history]').forEach(button => button.onclick = () => {
    const employeeNo = button.dataset.mentorHistory;
    const historyRows = allDeductions
      .filter(item => item.mentee_employee_no === employeeNo)
      .sort((a,b) => String(a.payroll_month).localeCompare(String(b.payroll_month)))
      .map(item => ({
        payroll_month: formatMonthCn(item.payroll_month),
        mentor_name: employeeMap.get(item.mentor_employee_no)?.name || item.mentor_employee_no,
        amount: Number(item.amount || 0),
        confirmed: item.confirmed ? '已确认' : '待确认'
      }));
    openDetailModal(`${button.textContent} · 带教扣款记录`, detailTable(historyRows, [
      {key:'payroll_month',label:'月份'},{key:'mentor_name',label:'师傅'},
      {key:'amount',label:'扣款金额',render:r=>formatMoney(r.amount)},{key:'confirmed',label:'状态',render:r=>dataStatusTag(r.confirmed)}
    ]));
  });
  root.querySelectorAll('[data-mentor-edit]').forEach(select => {
    select.onchange = async () => {
      if (!canWrite('can_edit_mentoring')) return;
      const menteeNo = select.dataset.mentorEdit;
      const amount = Number(select.value) || 0;
      select.disabled = true;
      try {
        const { error } = await supabaseClient.rpc('upsert_mentor_deduction_and_recalculate', {
          p_mentee_employee_no: menteeNo,
          p_amount: amount,
          p_month: `${selectedMonth}-01`
        });
        if (error) throw error;
        clearDataCache('mentor_deductions');
        clearDataCache('monthly_performance_results');
        toast(`${monthLabel}带教分配已保存，并已重新计算绩效`);
        if (token === state.renderToken) await renderMentoringData(root);
      } catch (error) {
        toast(error?.message || '保存失败');
        select.disabled = false;
      }
    };
  });
}

async function renderLeadersData(root, token = state.renderToken) {
  root.innerHTML = loadingPanel();
  const [allRows, statusMap, incentives, leaderGroups] = await Promise.all([
    loadMonthlyResults(),
    loadEmployeeStatusMap(),
    fetchAllRows('monthly_incentives', '*', { pageSize: 1000 }),
    fetchAllRows('employees', 'employee_no,name,subgroup', { pageSize: 1000 })
  ]);
  const leaderSubgroups = new Map(leaderGroups.map(e => [String(e.employee_no || `name:${e.name}`), e.subgroup]));
  if (token !== state.renderToken) return;
  const months = [...new Set(allRows.map(row => String(row.payroll_month).slice(0,7)))].sort().reverse();
  const selectedMonth = state.leaderMonth && months.includes(state.leaderMonth) ? state.leaderMonth : (months[0] || activeMonthKey());
  state.leaderMonth = selectedMonth;
  const rows = allRows.filter(row => String(row.payroll_month).startsWith(selectedMonth));
  const leaderKeys = new Set(rows.filter(r => leaderBuckets.leader.includes(r.category)).map(personKey));
  const leaderRows = rows.filter(r => leaderKeys.has(personKey(r)));
  const incentiveMap = buildIncentiveMap(incentives);
  const map = new Map();
  leaderRows.forEach(row => {
    const key = personKey(row);
    if (!map.has(key)) map.set(key, {
      employee_no: row.employee_no, employee_name: row.employee_name, department: row.department,
      subgroup: leaderSubgroups.get(key) || '部门直属', personal: 0, mentor: 0, leader: 0, total: 0,
      incentive: incentiveMap.get(`${row.employee_no || row.employee_name}||${row.payroll_month}`) || 0
    });
    const item = map.get(key);
    const bucket = Object.keys(leaderBuckets).find(k => leaderBuckets[k].includes(row.category));
    if (!bucket) return;
    item[bucket] += Number(row.amount || 0);
    item.total += Number(row.amount || 0);
    if (bucket === 'leader') item.department = row.department;
  });
  const summary=[...map.values()].sort((a,b)=>b.total-a.total);
  root.innerHTML = `<section class="hero"><div><span class="eyebrow-tag">${formatMonthCn(selectedMonth)}</span><h3>组长绩效汇总</h3><p>个人绩效、带教绩效、组长绩效与激励分列汇总，点击金额查看明细。</p></div><div class="hero-actions"><button class="primary" data-export-leaders>导出当前筛选</button></div></section>
  <section class="panel"><div class="data-filter-bar"><label class="data-filter"><span class="data-filter-dot"></span><span class="data-filter-label">账期</span><select id="leaderMonth">${months.map(month=>`<option value="${month}" ${month===selectedMonth?'selected':''}>${formatMonthCn(month)}</option>`).join('')}</select></label></div>${baseTable([
    {key:'employee_name',label:'组长',render:r=>employeeNameHtml(r.employee_name,statusMap)},{key:'department',label:'分管部门'},{key:'subgroup',label:'下属小组'},
    {key:'personal',label:'个人绩效',render:r=>`<button class="link-button" data-leader-personal="${escapeHtml(r.employee_name)}" data-person-key="${escapeHtml(personKey(r))}">${formatMoney(r.personal)}</button>`},
    {key:'mentor',label:'带教绩效',render:r=>`<button class="link-button" data-leader-mentor="${escapeHtml(r.employee_name)}" data-person-key="${escapeHtml(personKey(r))}">${formatMoney(r.mentor)}</button>`},
    {key:'leader',label:'组长绩效',render:r=>`<button class="link-button" data-leader-fee="${escapeHtml(r.employee_name)}" data-person-key="${escapeHtml(personKey(r))}">${formatMoney(r.leader)}</button>`},
    {key:'incentive',label:'激励发放',render:r=>formatMoney(r.incentive)},
    {key:'total',label:'合计',render:r=>formatMoney(r.total+r.incentive)}
  ], summary, {tableId:'leaderSummary', filters: [
    { key:'q', label:'搜索', type:'search', placeholder:'搜索组长' },
    { key:'department', label:'分管部门', type:'select' },
    { key:'subgroup', label:'下属小组', type:'select' }
  ] })}</section>`;
  bindDataFilters(root);
  root.querySelector('#leaderMonth').onchange = event => { state.leaderMonth = event.target.value; try { localStorage.setItem('perf-leader-month', state.leaderMonth); } catch {} renderLeadersData(root); };
  root.querySelector('[data-export-leaders]').onclick = () => {
    const panel = root.querySelector('[data-table-id="leaderSummary"]');
    const exportRows = panel?._matchedRows || summary;
    if (!exportRows.length) return toast('当前筛选没有可导出的数据');
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(exportRows.map(r => ({'组长':r.employee_name,'部门':r.department,'个人绩效':r.personal,'带教绩效':r.mentor,'组长绩效':r.leader,'激励发放':r.incentive,'合计':r.total+r.incentive}))), '组长绩效');
    XLSX.writeFile(workbook, '组长绩效汇总-当前筛选.xlsx');
  };
  root.querySelectorAll('[data-leader-mentor]').forEach(button => button.onclick = () => {
    const detailRows = leaderRows.filter(row => personKey(row) === button.dataset.personKey && leaderBuckets.mentor.includes(row.category));
    openDetailModal(`${button.dataset.leaderMentor} · 带教明细`, detailTable(detailRows, [
      {key:'payroll_month',label:'账期',render:r=>formatMonthCn(r.payroll_month)},
      {key:'category',label:'类型'},
      {key:'target',label:'剧目 / 带教对象',render:r=>escapeHtml(r.project_title || r.detail?.mentee || r.detail?.mentor || '—')},
      {key:'amount',label:'金额',render:r=>formatMoney(r.amount)}
    ]));
  });
  root.querySelectorAll('[data-leader-personal]').forEach(button => button.onclick = () => {
    const detailRows = leaderRows.filter(row => personKey(row) === button.dataset.personKey && leaderBuckets.personal.includes(row.category));
    openDetailModal(`${button.dataset.leaderPersonal} · 个人绩效明细`, detailTable(detailRows, projectDetailColumns()));
  });
  root.querySelectorAll('[data-leader-fee]').forEach(button => button.onclick = () => {
    const detailRows = leaderRows.filter(row => personKey(row) === button.dataset.personKey && leaderBuckets.leader.includes(row.category));
    openDetailModal(`${button.dataset.leaderFee} · 组长绩效明细`, detailTable(detailRows, projectDetailColumns()));
  });
}

function copyrightDraftKey(row) {
  return `${row.id}||${String(row.payroll_month || '').slice(0,7)}`;
}
function copyrightEditorCell(contract, field, type = 'number') {
  const editing = state.copyrightDraft === copyrightDraftKey(contract);
  const value = field === 'external_douyin_percentage'
    ? Number(contract[field] ?? 1) * 100
    : Number(contract[field] ?? 0) * (field === 'royalty_rate' ? 100 : 1);
  if (editing) {
    const step = field === 'one_time_license_fee' ? '0.01' : '0.1';
    return `<div class="rate-edit-wrap"><input class="copyright-input" data-copyright-field="${field}" type="number" min="0" step="${step}" value="${value.toFixed(2)}"><span>${field === 'one_time_license_fee' ? '元' : '%'}</span></div>`;
  }
  const text = field === 'one_time_license_fee' ? formatMoney(contract[field]) : formatPct(contract[field] ?? 0, 2);
  return `<span class="${contract.manual_locked ? 'locked-value' : ''}">${text}</span>${contract.manual_locked ? '<i class="lock-mark">已锁定</i>' : ''}`;
}
function copyrightActionCell(contract) {
  if (!canWrite('can_edit_copyright')) return '<span class="muted">只读</span>';
  const key = copyrightDraftKey(contract);
  if (state.copyrightDraft === key) return `<div class="row-actions"><button class="ghost" data-copyright-cancel>取消</button><button class="primary" data-copyright-save="${contract.id}" data-month="${String(contract.payroll_month||'').slice(0,7)}">确定</button></div>`;
  return `<button class="ghost" data-copyright-edit="${contract.id}" data-month="${String(contract.payroll_month||'').slice(0,7)}">修改</button>`;
}
const FAKE_BILL_HEADERS = ['作品信息','合同信息','番茄系免费收入','番茄系付费收入','番茄海外收入','抖音原生免费收入','抖音原生付费收入','抖音全域投放托管收入','分销平台收入','拉新收入','专项激励','独立活动','平台调整收入','抖音原生退款','当月总消费金额','备注'];
function invoiceSheet(header, rows) {
  const ws = XLSX.utils.aoa_to_sheet([header, ...rows]);
  ws['!cols'] = header.map(label => ({ wch: label === '作品信息' ? 34 : (label === '合同信息' || label === '备注' ? 14 : 18) }));
  return ws;
}
async function exportFakeBills(contracts, month = '2026-10') {
  const monthKey = String(month || '').slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(monthKey)) { toast('请先选择要导出的账期'); return; }
  const [yy, mm] = monthKey.split('-').map(Number);
  const startDate = `${monthKey}-01`;
  const nextDate = new Date(Date.UTC(yy, mm, 1)).toISOString().slice(0, 10);
  const natural = await fetchAllRows('natural_flow_bills', '*', { gte: { bill_month: startDate }, lt: { bill_month: nextDate }, pageSize: 1000 });
  const rateByProject = new Map(contracts.filter(item => item.project_id).map(item => [`${item.project_id}||${String(item.payroll_month || '').slice(0,7)}`, Number(item.external_douyin_percentage ?? 1)]));
  const num = value => Number(value || 0);
  const naturalRows = natural.map(row => {
    const rate = rateByProject.get(`${row.project_id}||${String(row.bill_month || '').slice(0,7)}`) ?? 1;
    const scaled = key => num(row[key]) * rate;
    return [
      row.title || '', row.copyright_party || '',
      scaled('fanqie_free'), scaled('fanqie_paid'), scaled('fanqie_overseas'),
      scaled('douyin_native_free'), scaled('douyin_native_paid'), scaled('managed_revenue'),
      scaled('distribution_revenue'), scaled('acquisition_revenue'), scaled('incentive_revenue'),
      0, scaled('platform_adjustment'), scaled('refund'), scaled('total_income'), ''
    ];
  });
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, invoiceSheet(FAKE_BILL_HEADERS, naturalRows), '自然流量');
  XLSX.utils.book_append_sheet(workbook, invoiceSheet(FAKE_BILL_HEADERS, []), '非自然流量');
  XLSX.writeFile(workbook, `${monthKey}-假账单.xlsx`);
  if (!naturalRows.length) toast(`${monthKey} 没有自然流账单数据，已导出表头模板`);
  else toast(`已导出 ${monthKey} 假账单：自然流 ${naturalRows.length} 条；非自然流量固定空白`);
}
async function renderCopyrightData(root, token = state.renderToken) {
  root.innerHTML = loadingPanel();
  const [contracts, settlements, audits, projects, natural, nonNatural, small, monthlyRates] = await Promise.all([
    fetchAllRows('copyright_contracts', '*', { pageSize: 1000 }),
    fetchAllRows('copyright_monthly_settlements', '*', { pageSize: 1000 }),
    fetchAllRows('audit_issues', '*', { eq: { source_file: '版权引入结算书单.xlsx' }, pageSize: 1000 }),
    fetchAllRows('projects', 'id,title,copyright_party,department,content_type', { pageSize: 1000 }),
    fetchAllRows('natural_flow_bills', 'project_id,bill_month,total_income,douyin_income,hongguo_income,douyin_plays,hongguo_plays,douyin_rpm,hongguo_rpm', { pageSize: 1000 }),
    fetchAllRows('non_natural_flow_bills', 'project_id,bill_month,total_income', { pageSize: 1000 }),
    fetchAllRows('small_channel_bills', 'project_id,payroll_month,tax_amount', { pageSize: 1000 }),
    fetchAllRows('copyright_monthly_rates', '*', { pageSize: 1000 })
  ]);
  if (token !== state.renderToken) return;
  const projectMap = new Map(projects.map(item => [item.id, item]));
  const rateMapKey = (projectId, month) => `${projectId || ''}||${String(month || '').slice(0,7)}`;
  const monthlyRateMap = new Map((monthlyRates || []).filter(item => item.project_id).map(item => [rateMapKey(item.project_id, item.payroll_month), item]));
  const monthKey = (projectId, month) => `${projectId || ''}||${String(month || '').slice(0,7)}`;
  const billMap = new Map();
  const addBill = (projectId, month, field, value) => {
    if (!projectId || !month) return;
    const key = monthKey(projectId, month);
    const item = billMap.get(key) || { natural:0, nonNatural:0, small:0, dyIncome:0, hgIncome:0, dyPlays:0, hgPlays:0, dyRpm:0, hgRpm:0 };
    item[field] += Number(value || 0);
    billMap.set(key, item);
  };
  natural.forEach(row => {
    const month=String(row.bill_month).slice(0,7);
    addBill(row.project_id,month,'natural',row.total_income);addBill(row.project_id,month,'dyIncome',row.douyin_income);addBill(row.project_id,month,'hgIncome',row.hongguo_income);
    addBill(row.project_id,month,'dyPlays',row.douyin_plays);addBill(row.project_id,month,'hgPlays',row.hongguo_plays);
    const item=billMap.get(monthKey(row.project_id,month)); if(item){item.dyRpm=row.douyin_rpm;item.hgRpm=row.hongguo_rpm;}
  });
  nonNatural.forEach(row => addBill(row.project_id,String(row.bill_month).slice(0,7),'nonNatural',row.total_income));
  small.forEach(row => addBill(row.project_id,String(row.payroll_month).slice(0,7),'small',row.tax_amount));
  const settlementMap = new Map();
  const contractMonths = new Map();
  settlements.forEach(item => {
    const month=String(item.payroll_month).slice(0,7);
    settlementMap.set(monthKey(item.project_id,month), (settlementMap.get(monthKey(item.project_id,month))||0)+Number(item.deduction_amount||0));
    if (!contractMonths.has(item.contract_id)) contractMonths.set(item.contract_id,new Set());
    contractMonths.get(item.contract_id).add(month);
  });
  const contractRows = [];
  contracts.forEach(contract => {
    const project=projectMap.get(contract.project_id);
    const months=new Set(contractMonths.get(contract.id)||[]);
    [...billMap.keys()].filter(key=>key.startsWith(`${contract.project_id||''}||`)).forEach(key=>months.add(key.split('||')[1]));
    const monthList=[...months].filter(Boolean).sort();
    if (!monthList.length) return;
    const emptyBill={natural:0,nonNatural:0,small:0,dyIncome:0,hgIncome:0,dyPlays:0,hgPlays:0,dyRpm:0,hgRpm:0};
    let cumOutside=0, cumPayable=0;
    const built=[];
    monthList.forEach(month => {
      const bill=billMap.get(monthKey(contract.project_id,month))||emptyBill;
      const override=monthlyRateMap.get(rateMapKey(contract.project_id,month))||{};
      const rate=Number(override.external_douyin_percentage??contract.external_douyin_percentage??1);
      const royalty=Number(override.royalty_rate??contract.royalty_rate??0);
      const fee=Number(override.one_time_license_fee??contract.one_time_license_fee??0);
      const outside=Number(bill.natural||0)*rate+Number(bill.nonNatural||0);
      const outsideBefore=cumOutside;
      cumOutside+=outside;
      const belowLicenseFee=fee>0&&cumOutside<=fee;
      const splitBase=Math.max(cumOutside-fee,0)-Math.max(outsideBefore-fee,0);
      const payable=splitBase*royalty;
      cumPayable+=payable;
      built.push({...contract,payroll_month:month,platform:contract.platform||project?.copyright_party||'—',subgroup:project?.subgroup,manual_locked:!!override.id||!!contract.manual_locked,external_douyin_percentage:rate,royalty_rate:royalty,one_time_license_fee:fee,real_income:bill.natural+bill.nonNatural+bill.small,fake_income:bill.natural*rate+bill.nonNatural,douyin_rpm:bill.dyRpm,hongguo_rpm:bill.hgRpm,outside_cumulative:cumOutside,copyright_payable:payable,payable_cumulative:cumPayable,below_license_fee:belowLicenseFee});
    });
    contractRows.push(...built.reverse());
  });
  root.innerHTML = `<section class="hero"><div><span class="eyebrow-tag">版权合同 ${contracts.length} 条</span><h3>版权比例与结算</h3><p>按账期查看真实收入、假账单收入和版权方分得；选择哪个月就显示哪个月。</p></div><div class="hero-actions"><button class="primary" id="exportFakeBills">导出当前账期假账单</button></div></section>
  <section class="panel"><div class="panel-head"><div><h3>版权比例手工调整</h3><p>点修改后输入，确定后锁定；小渠道收入不计入版权分成</p></div></div>${baseTable([
    {key:'payroll_month',label:'账期',render:r=>formatMonthCn(r.payroll_month)},{key:'project_title',label:'剧名'},{key:'platform',label:'版权方'},{key:'department',label:'分管部门'},{key:'subgroup',label:'下属小组'},
    {key:'real_income',label:'真实收入',render:r=>formatMoney(r.real_income)},{key:'douyin_rpm',label:'抖音万播',render:r=>Number(r.douyin_rpm||0).toFixed(2)},{key:'hongguo_rpm',label:'红果万播',render:r=>Number(r.hongguo_rpm||0).toFixed(2)},
    {key:'one_time_license_fee',label:'一次性授权费',render:r=>canWrite('can_edit_copyright')?copyrightEditorCell(r,'one_time_license_fee'):formatMoney(r.one_time_license_fee)},
    {key:'royalty_rate',label:'版权分成比例',render:r=>canWrite('can_edit_copyright')?copyrightEditorCell(r,'royalty_rate'):formatPct(r.royalty_rate??0,2)},
    {key:'external_douyin_percentage',label:'对外抖音账单%',className:'cell-copyright-rate',render:r=>canWrite('can_edit_copyright')?copyrightEditorCell(r,'external_douyin_percentage'):formatPct(r.external_douyin_percentage??1,2)},
    {key:'fake_income',label:'假账单收入',render:r=>formatMoney(r.fake_income)},{key:'copyright_payable',label:'版权方分得',className:'cell-copyright-rate',render:r=>`${formatMoney(r.copyright_payable)}${r.below_license_fee?'<span class="fee-hint">未超保底</span>':''}`},
    {key:'outside_cumulative',label:'累计对外收入',render:r=>formatMoney(r.outside_cumulative)},{key:'payable_cumulative',label:'累积版权方分得',render:r=>formatMoney(r.payable_cumulative)},
    {key:'actions',label:'操作',render:r=>copyrightActionCell(r)}
  ], contractRows, { tableId:'copyrightRates', filters:[{key:'q',label:'搜索',type:'search',placeholder:'搜索剧名或版权方'},{key:'payroll_month',label:'账期',type:'select'},{key:'department',label:'分管部门',type:'select'},{key:'subgroup',label:'下属小组',type:'select'},{key:'platform',label:'版权方',type:'select'}] })}</section>
  <section class="panel"><div class="panel-head"><div><h3>版权核对项</h3><p>当前 ${audits.length} 条</p></div></div>${baseTable([{key:'title',label:'对象'},{key:'issue_type',label:'类型'},{key:'detail',label:'说明'}],audits)}</section>`;
  bindDataFilters(root);
  const selectedExportMonth=()=>state.filterState.copyrightRates?.payroll_month||'2026-10';
  root.querySelector('#exportFakeBills').onclick=()=>exportFakeBills(contractRows,selectedExportMonth());
  if (!canWrite('can_edit_copyright')) return;
  root.querySelectorAll('[data-copyright-edit]').forEach(button=>button.onclick=()=>{state.copyrightDraft=`${button.dataset.copyrightEdit}||${button.dataset.month||''}`;renderCopyrightData(root);});
  root.querySelectorAll('[data-copyright-cancel]').forEach(button=>button.onclick=()=>{state.copyrightDraft=null;renderCopyrightData(root);});
  root.querySelectorAll('[data-copyright-save]').forEach(button=>button.onclick=async()=>{
    const id=button.dataset.copyrightSave,month=button.dataset.month||'2026-10';const updates={};
    root.querySelectorAll('[data-copyright-field]').forEach(input=>{const value=Number(input.value)||0;updates[input.dataset.copyrightField]=input.dataset.copyrightField==='one_time_license_fee'?value:value/100;});
    const {error}=await supabaseClient.rpc('update_copyright_contract_and_recalculate',{p_contract_id:id,p_one_time_fee:Number(updates.one_time_license_fee??0),p_royalty_rate:Number(updates.royalty_rate??0),p_external_percentage:Number(updates.external_douyin_percentage??1),p_month:`${month}-01`});
    if(error)return toast(error.message);clearDataCache('copyright_contracts');clearDataCache('copyright_monthly_rates');clearDataCache('copyright_monthly_settlements');clearDataCache('monthly_performance_results');state.copyrightDraft=null;toast(`${formatMonthCn(month)}版权比例已保存并重算`);if (token === state.renderToken) await renderCopyrightData(root);
  });
}

async function initAuth() {
  if (!supabaseClient) {
    showLogin();
    return toast('Supabase 配置未加载，请检查 supabase-config.js');
  }
  bindAuthTabs();
  const { data: { session } } = await supabaseClient.auth.getSession();
  if (session?.user) {
    await enterWithAuthUser(session.user);
  } else {
    showLogin();
  }

  supabaseClient.auth.onAuthStateChange((event, nextSession) => {
    if (event === 'SIGNED_OUT') {
      showLogin();
      return;
    }
    if (nextSession?.user && event !== 'INITIAL_SESSION' && state.user?.id !== nextSession.user.id) {
      if (state.user) clearAccountView();
      // Do not await a Supabase query inside the auth callback's lock.
      const revision = authRevision;
      setTimeout(() => {
        if (revision === authRevision && state.user?.id !== nextSession.user.id) enterWithAuthUser(nextSession.user);
      }, 0);
    }
  });

  $('#authForm').onsubmit = async event => {
    event.preventDefault();
    const username = $('#username').value.trim();
    const password = $('#password').value;
    if (!username || !password) return toast('请输入账号和密码');
    const submit = $('#authSubmit');
    const originalText = submit.textContent;
    submit.disabled = true;
    submit.textContent = state.authMode === 'login' ? '登录中…' : '创建中…';
    try {
      if (state.authMode === 'login') {
        const { data, error } = await supabaseClient.auth.signInWithPassword({
          email: usernameToEmail(username),
          password
        });
        if (error) throw error;
        await enterWithAuthUser(data.user);
        return;
      }

      const department = $('#registerDepartment').value;
      const displayName = $('#displayName').value.trim() || `${department}管理员`;
      const { data, error } = await supabaseClient.auth.signUp({
        email: usernameToEmail(username),
        password,
        options: { data: { username, display_name: displayName, role: 'department', department } }
      });
      if (error) throw error;
      if (data.session?.user) {
        await enterWithAuthUser(data.session.user);
      } else {
        toast('账号已创建，请先完成邮箱确认后再登录');
      }
    } catch (error) {
      toast(error?.message || '操作失败，请稍后重试');
    } finally {
      submit.disabled = false;
      submit.textContent = originalText;
    }
  };

  $('#logoutBtn').onclick = async () => {
    await supabaseClient.auth.signOut();
    showLogin();
  };
}

document.addEventListener('DOMContentLoaded', () => {
  initAuth();
});
