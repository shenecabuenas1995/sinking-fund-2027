import { api, DEMO } from './api.js';
import {
  fundSummary, loanStatus, contributionStatus, cyclePaydays, deadline, paydayOnOrBefore, paydayAfter,
  round2, nameKey, groupBy,
} from './engine.js';
import {
  h, money, money0, pct, fdate, fshort, todayISO, toast, modal, confirmDlg, field, input, select, badge,
  downloadFile, toCSV, genPassword, ICONS, icon,
} from './ui.js';

const app = document.getElementById('app');
const S = { session: null, data: null, sum: null, today: todayISO(), view: {} };

// ---------------------------------------------------------------------
// Boot / auth
// ---------------------------------------------------------------------
async function boot() {
  applyTheme();
  const join = location.hash.match(/^#\/join\/([A-Za-z0-9-]+)/);
  if (join) return renderJoin(join[1]);
  try {
    S.session = await api.session();
    if (!S.session) return (await api.needsAdmin().catch(() => false)) ? renderSetup() : renderLogin();
    if (S.session.profile.must_change_password) return renderSetOwnPassword();
    await refresh();
    if (!isAdmin() && !S.data.member) return renderNotLinked();
    window.addEventListener('hashchange', () => { document.querySelectorAll('dialog').forEach((d) => d.remove()); render(); });
    render();
  } catch (e) {
    app.replaceChildren(h('div', { class: 'loading' }, h('div', {}, h('p', {}, 'Could not load the fund.'), h('p', { class: 'muted small' }, e.message),
      h('button', { class: 'btn', onclick: () => location.reload() }, 'Try again'))));
  }
}
const isAdmin = () => S.session?.profile.role === 'admin';

async function refresh() {
  S.today = todayISO();
  if (isAdmin()) {
    S.data = await api.loadAdmin();
    S.sum = fundSummary(S.data, S.data.settings, S.today);
  } else {
    S.data = await api.loadMember();
  }
}
async function reload() { await refresh(); render(); }

function loginShell(title, sub, formKids) {
  const err = h('div', { class: 'err-text' });
  const form = h('form', { class: 'stack' }, h('div', {}, h('div', { class: 'eyebrow' }, 'Members area'), h('h2', { class: 'serif' }, title), h('p', { class: 'muted', style: { margin: '6px 0 0' } }, sub)), ...formKids, err);
  app.replaceChildren(
    ...(DEMO ? [h('div', { class: 'demo-banner' }, 'Design preview — sample data only. Sign in with admin / demo1234 or carla / demo1234.')] : []),
    h('div', { class: 'login' },
      h('div', { class: 'login-art' },
        h('div', { class: 'brand', style: { padding: 0 } }, h('div', { class: 'brand-mark', style: { background: 'rgba(255,255,255,.14)' } }, 'S'),
          h('div', {}, h('div', { class: 'brand-name' }, 'Sinking Fund'), h('div', { class: 'brand-sub', style: { color: 'inherit', opacity: .7 } }, 'Cycle 2027'))),
        h('div', {}, h('h1', {}, 'Your savings, clearly accounted for.'), h('p', {}, 'Contributions, loans and balances — recorded once, always up to date, and private to you.'))),
      h('div', { class: 'login-form' }, form)));
  return { form, err };
}

function renderLogin() {
  const u = input({ autocomplete: 'username', autocapitalize: 'none', spellcheck: false, required: true });
  const p = input({ type: 'password', autocomplete: 'current-password', required: true });
  const btn = h('button', { class: 'btn primary', type: 'submit', style: { width: '100%' } }, 'Sign in');
  const { form, err } = loginShell('Welcome back', 'Sign in with the username and password given to you.', [field('Username', u), field('Password', p), btn]);
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); err.textContent = ''; btn.disabled = true;
    try { S.session = await api.signIn(u.value, p.value); location.hash = ''; await boot(); }
    catch (x) { err.textContent = x.message; } finally { btn.disabled = false; }
  });
  u.focus();
}

function renderSetup() {
  const u = input({ value: 'shene', autocapitalize: 'none', required: true });
  const p = input({ type: 'password', autocomplete: 'new-password', required: true, minLength: 8 });
  const p2 = input({ type: 'password', autocomplete: 'new-password', required: true });
  const btn = h('button', { class: 'btn primary', type: 'submit', style: { width: '100%' } }, 'Create administrator');
  const { form, err } = loginShell('First-time setup', 'Create the administrator login. This screen disappears once it exists.', [field('Administrator username', u), field('Password', p, 'At least 8 characters.'), field('Confirm password', p2), btn]);
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); err.textContent = '';
    if (p.value !== p2.value) { err.textContent = 'Passwords do not match.'; return; }
    btn.disabled = true;
    try { await api.bootstrapAdmin(u.value.toLowerCase().trim(), p.value); await api.signIn(u.value, p.value); await boot(); }
    catch (x) { err.textContent = x.message; } finally { btn.disabled = false; }
  });
}

async function renderJoin(code) {
  const leave = () => { history.replaceState(null, '', location.pathname); boot(); };
  let info;
  try { info = await api.inviteInfo(code); }
  catch (x) {
    const btn = h('button', { class: 'btn primary', type: 'button', style: { width: '100%' }, onclick: leave }, 'Go to sign in');
    loginShell('Link not valid', x.message, [btn]);
    return;
  }
  const u = input({ value: info.suggested || '', autocomplete: 'username', autocapitalize: 'none', spellcheck: false, required: true });
  const p = input({ type: 'password', autocomplete: 'new-password', required: true, minLength: 8 });
  const p2 = input({ type: 'password', autocomplete: 'new-password', required: true });
  const btn = h('button', { class: 'btn primary', type: 'submit', style: { width: '100%' } }, 'Create my login');
  const { form, err } = loginShell(`Hi ${info.first_name || 'there'}!`,
    'Choose your own username and password. You will use them every time you open the Sinking Fund.',
    [field('Username', u, 'Letters or numbers, no spaces. Example: juan.d'), field('Password', p, 'At least 8 characters.'), field('Type the password again', p2), btn]);
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); err.textContent = '';
    if (!/^[a-z0-9._-]{3,32}$/.test(u.value.trim().toLowerCase())) { err.textContent = 'Username: 3–32 letters or numbers (dot, dash and underscore allowed, no spaces).'; return; }
    if (p.value !== p2.value) { err.textContent = 'The two passwords do not match.'; return; }
    btn.disabled = true;
    try {
      S.session = await api.claimInvite(code, u.value, p.value);
      history.replaceState(null, '', location.pathname);
      toast(`Welcome! Your username is ${u.value.trim().toLowerCase()}`);
      await boot();
    } catch (x) { err.textContent = x.message; } finally { btn.disabled = false; }
  });
  u.focus();
}

function renderSetOwnPassword() {
  const p = input({ type: 'password', autocomplete: 'new-password', required: true, minLength: 8 });
  const p2 = input({ type: 'password', autocomplete: 'new-password', required: true });
  const btn = h('button', { class: 'btn primary', type: 'submit', style: { width: '100%' } }, 'Save my password');
  const out = h('button', { class: 'btn ghost', type: 'button', style: { width: '100%' }, onclick: signOut }, 'Sign out');
  const { form, err } = loginShell('Choose your own password',
    `Welcome, ${S.session.profile.username}! Please replace the temporary password with one only you know. You'll use it from now on.`,
    [field('New password', p, 'At least 8 characters.'), field('Type it again', p2), btn, out]);
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); err.textContent = '';
    if (p.value.length < 8) { err.textContent = 'Password must be at least 8 characters.'; return; }
    if (p.value !== p2.value) { err.textContent = 'The two passwords do not match.'; return; }
    btn.disabled = true;
    try { await api.changePassword(p.value); toast('Password saved'); await boot(); }
    catch (x) { err.textContent = x.message; } finally { btn.disabled = false; }
  });
  p.focus();
}

function renderNotLinked() {
  const out = h('button', { class: 'btn primary', type: 'button', style: { width: '100%' }, onclick: signOut }, 'Sign out');
  loginShell('Almost there', 'Your login works, but it is not linked to your member record yet. Please message the administrator.', [out]);
}

// ---------------------------------------------------------------------
// Shell + routing
// ---------------------------------------------------------------------
const ADMIN_NAV = [['dashboard', 'Dashboard'], ['contributions', 'Contributions'], ['loans', 'Loans'], ['members', 'Members'], ['ledger', 'Ledger'], ['yearend', 'Year-end'], ['settings', 'Settings']];
const MEMBER_NAV = [['my-contributions', 'My Contributions', 'contributions'], ['my-loans', 'My Loans', 'loans']];
const ADMIN_VIEWS = { dashboard: viewDashboard, contributions: viewContributions, loans: viewLoans, members: viewMembers, ledger: viewLedger, yearend: viewYearEnd, settings: viewSettings };
const MEMBER_VIEWS = { 'my-contributions': viewMyContributions, 'my-loans': viewMyLoans };

function render() {
  const nav = isAdmin() ? ADMIN_NAV : MEMBER_NAV;
  const views = isAdmin() ? ADMIN_VIEWS : MEMBER_VIEWS;
  let route = location.hash.replace(/^#\/?/, '') || nav[0][0];
  if (!views[route]) route = nav[0][0];
  const link = ([k, label, ic]) => h('a', { href: `#/${k}`, class: route === k ? 'active' : '', html: (ICONS[ic || k] || '') + `<span>${label}</span>` });
  const name = isAdmin() ? S.session.profile.username : S.data.member?.full_name;
  const main = h('main', { class: 'main' });
  app.replaceChildren(
    ...(DEMO ? [h('div', { class: 'demo-banner' }, 'Design preview — sample data stored only in this browser. ', h('a', { href: '#', onclick: (e) => { e.preventDefault(); api.resetDemo(); reload(); } }, 'Reset sample data'))] : []),
    h('div', { class: 'shell' },
      h('aside', { class: 'sidebar' },
        brand(), h('nav', { class: 'nav' }, nav.map(link)),
        h('div', { class: 'sidebar-foot' },
          h('div', { class: 'who' }, 'Signed in as ', h('b', {}, name), isAdmin() ? h('div', {}, 'Administrator') : null),
          h('div', { class: 'row' }, h('button', { class: 'btn sm', onclick: changePasswordDlg }, 'Password'), h('button', { class: 'btn sm ghost', onclick: signOut }, 'Sign out')))),
      h('div', {},
        h('header', { class: 'topbar' }, brand(), h('div', { class: 'row' },
          h('button', { class: 'btn sm ghost', onclick: changePasswordDlg }, 'Password'),
          h('button', { class: 'btn sm', onclick: signOut, 'aria-label': 'Sign out', html: ICONS.logout }))),
        main)),
    h('nav', { class: 'tabbar' }, nav.map(link)));
  try { main.append(...[views[route]()].flat(Infinity).filter(Boolean)); } catch (e) { console.error(e); main.append(h('p', {}, 'Something went wrong: ' + e.message)); }
  window.scrollTo({ top: 0 });
}
const brand = () => h('div', { class: 'brand' }, h('div', { class: 'brand-mark' }, 'S'),
  h('div', {}, h('div', { class: 'brand-name' }, 'Sinking Fund'), h('div', { class: 'brand-sub' }, `Cycle ${cycleYear()}`)));
const cycleYear = () => { const s = S.data?.settings; if (!s) return '2027'; const d = cyclePaydays(s); return d[d.length - 1].slice(0, 4); };
async function signOut() { await api.signOut(); S.session = null; S.data = null; location.hash = ''; boot(); }

function changePasswordDlg() {
  const p = input({ type: 'password', autocomplete: 'new-password', minLength: 8 });
  const p2 = input({ type: 'password', autocomplete: 'new-password' });
  modal({
    title: 'Change password', body: h('div', { class: 'stack' }, field('New password', p, 'At least 8 characters.'), field('Confirm new password', p2)),
    actions: [{ label: 'Cancel' }, { label: 'Update password', primary: true, onClick: async (close) => {
      if (p.value.length < 8) throw new Error('Password must be at least 8 characters.');
      if (p.value !== p2.value) throw new Error('Passwords do not match.');
      await api.changePassword(p.value); close(); toast('Password updated');
    } }],
  });
}

const pageHead = (eyebrow, title, ...right) => h('div', { class: 'page-head' }, h('div', {}, h('div', { class: 'eyebrow' }, eyebrow), h('h1', {}, title)), right.length ? h('div', { class: 'row' }, right) : null);
const kpi = (label, value, sub, cls = '') => h('div', { class: `card kpi ${cls}` }, h('div', { class: 'kpi-label' }, label), h('div', { class: 'kpi-value' }, value), sub ? h('div', { class: 'kpi-sub' }, sub) : null);
const seg = (opts, cur, on) => h('div', { class: 'seg', role: 'tablist' }, opts.map(([k, l]) => h('button', { class: k === cur ? 'on' : '', onclick: () => on(k) }, l)));
const memberById = (id) => S.data.members.find((m) => m.id === id);
const loanBadge = (st) => st.status === 'paid' ? badge('Paid', 'ok') : st.status === 'overdue' ? badge('Overdue', 'danger') : badge('Active', 'accent');
const rateBadge = (l) => l.borrower_is_member ? badge(`Member · ${pct(l.interest_rate)}`, 'accent plain') : badge(`Non-member · ${pct(l.interest_rate)}`, 'gold plain');
const CSTATE = { paid: ['Paid', 'ok'], 'paid-late': ['Paid late', 'gold'], partial: ['Partial', 'warn'], missed: ['Missed', 'danger'], due: ['Due now', 'warn'], upcoming: ['Upcoming', ''] };
const cBadge = (s) => badge(...CSTATE[s]);
const currentPayday = () => {
  const days = cyclePaydays(S.data.settings);
  const p = paydayOnOrBefore(S.today);
  return days.includes(p) ? p : (S.today < days[0] ? days[0] : days[days.length - 1]);
};

// ---------------------------------------------------------------------
// ADMIN · Dashboard
// ---------------------------------------------------------------------
function viewDashboard() {
  const { totals: t, loanRows, memberRows } = S.sum;
  const pd = currentPayday();
  const due = memberRows.filter((r) => r.member.active !== false).map((r) => ({ r, row: r.st.rows.find((x) => x.payday === pd) }));
  const expected = due.reduce((a, x) => a + (x.row?.due || 0), 0);
  const collected = due.reduce((a, x) => a + Math.min(x.row?.paid || 0, x.row?.owed || 0), 0);
  const unpaid = due.filter((x) => x.row && x.row.paid < x.row.owed - 0.005);
  const watch = loanRows.filter((r) => !r.st.settled).sort((a, b) => (a.st.status === 'overdue' ? -1 : 0) - (b.st.status === 'overdue' ? -1 : 0) || (a.st.nextDue?.payday || '').localeCompare(b.st.nextDue?.payday || '')).slice(0, 7);

  return [
    pageHead(fdate(S.today), 'Overview', h('a', { class: 'btn', href: '#/contributions' }, 'Record contributions'), h('button', { class: 'btn primary', onclick: () => loanForm(), html: ICONS.plus + 'New loan' })),
    h('div', { class: 'grid kpis' },
      kpi('Total fund value', money0(t.fundValue), 'Cash on hand + loans receivable', 'hero'),
      kpi('Cash on hand', money0(t.cashOnHand), `${money0(t.contribReceived)} contributed`),
      kpi('Loans receivable', money0(t.receivable), `${t.activeLoans} active · ${t.overdueLoans} overdue`),
      kpi('Shareable interest', money0(t.netShareable), `${money(t.perHead)} per head · ${t.heads} heads`)),
    h('div', { class: 'grid cols-2', style: { marginTop: '16px' } },
      h('div', { class: 'card' },
        h('div', { class: 'card-head' }, h('div', {}, h('h3', { style: { margin: 0 } }, 'Payday'), h('h2', {}, fdate(pd))), h('a', { class: 'btn sm', href: '#/contributions' }, 'Open')),
        h('div', { class: 'row', style: { justifyContent: 'space-between' } }, h('span', { class: 'muted small' }, `${money0(collected)} of ${money0(expected)} collected`), h('span', { class: 'small' }, `${due.length - unpaid.length}/${due.length} members`)),
        h('div', { class: 'progress', style: { margin: '10px 0 16px' } }, h('i', { style: { width: `${expected ? Math.min(100, collected / expected * 100) : 0}%` } })),
        unpaid.length ? h('div', { class: 'table-wrap' }, h('table', {}, h('tbody', {}, unpaid.slice(0, 8).map(({ r, row }) => h('tr', {},
          h('td', { class: 'cell-main' }, r.member.full_name), h('td', {}, cBadge(row.state)), h('td', { class: 'num' }, money(row.owed - row.paid)))))))
          : h('div', { class: 'empty' }, h('div', { class: 'serif' }, 'All settled'), 'Every member has paid for this payday.')),
      h('div', { class: 'card' },
        h('h3', {}, 'Interest & earnings so far'),
        h('dl', { class: 'kv' },
          h('dt', {}, 'Loan interest collected'), h('dd', {}, money(t.loanInterest)),
          h('dt', {}, 'Loan late penalties'), h('dd', {}, money(t.loanPenalties)),
          h('dt', {}, 'Contribution penalties'), h('dd', {}, money(t.contribPenalties)),
          h('dt', {}, 'Co-maker shares (15%)'), h('dd', {}, '− ' + money(t.comakerShares)),
          t.otherIncome || t.expenses ? [h('dt', {}, 'Other income − expenses'), h('dd', {}, money(t.otherIncome - t.expenses))] : null,
          h('dt', {}, `Treasurer fee (${pct(S.data.settings.treasurer_fee_rate)})`), h('dd', {}, '− ' + money(t.treasurerFee)),
          h('dt', { class: 'total' }, 'Net shareable'), h('dd', { class: 'total' }, money(t.netShareable))),
        h('a', { class: 'btn sm', href: '#/yearend', style: { marginTop: '16px' } }, 'Year-end payout'))),
    h('div', { class: 'grid cols-2', style: { marginTop: '16px' } },
      h('div', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', {}, 'Loans to watch'), h('a', { class: 'btn sm', href: '#/loans' }, 'All loans')),
        watch.length ? h('div', { class: 'table-wrap' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Borrower'), h('th', { class: 'hide-sm' }, 'Next due'), h('th', { class: 'num' }, 'Balance'), h('th', {}, ''))),
          h('tbody', {}, watch.map(({ loan, st }) => h('tr', { class: 'click', onclick: () => loanDetail(loan.id) },
            h('td', {}, h('div', { class: 'cell-main' }, loan.borrower_name), h('div', { class: 'cell-sub' }, `${money0(loan.principal)} · ${loan.months} mo`)),
            h('td', { class: 'hide-sm' }, st.nextDue ? `${fshort(st.nextDue.payday)} · ${money(st.nextDue.amount)}` : '—'),
            h('td', { class: 'num' }, money(st.balance)), h('td', { class: 'num' }, loanBadge(st)))))))
          : h('div', { class: 'empty' }, h('div', { class: 'serif' }, 'No open loans'), 'New loans will appear here.')),
      h('div', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', {}, 'Monthly cash flow'), h('div', { class: 'legend' }, h('span', {}, h('i', { style: { background: 'var(--accent)' } }), 'In'), h('span', {}, h('i', { style: { background: 'var(--gold)' } }), 'Loans out'))), cashChart())),
    h('div', { class: 'card', style: { marginTop: '16px' } }, h('div', { class: 'card-head' }, h('h2', {}, 'Recent activity'), h('a', { class: 'btn sm', href: '#/ledger' }, 'Full ledger')), txTable(transactions().slice(0, 8))),
  ];
}

function cashChart() {
  const months = {};
  const add = (d, k, v) => { const m = d.slice(0, 7); (months[m] ||= { in: 0, out: 0 })[k] += Number(v); };
  S.data.contributions.forEach((c) => add(c.paid_on, 'in', c.amount));
  S.data.loanPayments.forEach((p) => add(p.paid_on, 'in', p.amount));
  S.data.loans.forEach((l) => add(l.loan_date, 'out', l.principal));
  const keys = Object.keys(months).sort().slice(-12);
  if (!keys.length) return h('div', { class: 'empty' }, 'No transactions yet.');
  const max = Math.max(...keys.map((k) => Math.max(months[k].in, months[k].out))) || 1;
  const W = 520, H = 190, bw = Math.min(18, (W - 40) / keys.length / 2.6), gap = (W - 20) / keys.length;
  const svg = `<svg viewBox="0 0 ${W} ${H + 24}" width="100%" role="img" aria-label="Monthly cash in and loans released">
    ${[0.25, 0.5, 0.75, 1].map((f) => `<line x1="10" x2="${W - 10}" y1="${H - H * f * 0.9}" y2="${H - H * f * 0.9}" stroke="var(--line-2)"/>`).join('')}
    ${keys.map((k, i) => {
      const x = 10 + i * gap + gap / 2; const a = months[k].in / max * H * 0.9; const b = months[k].out / max * H * 0.9;
      const [y, m] = k.split('-');
      return `<g><title>${fshort(k + '-01').split(' ')[0]} ${y}: in ${money0(months[k].in)}, out ${money0(months[k].out)}</title>
        <rect x="${x - bw - 1}" y="${H - a}" width="${bw}" height="${a}" rx="3" fill="var(--accent)"/>
        <rect x="${x + 1}" y="${H - b}" width="${bw}" height="${b}" rx="3" fill="var(--gold)"/>
        <text x="${x}" y="${H + 16}" text-anchor="middle" font-size="11" fill="var(--muted)">${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+m - 1]}</text></g>`;
    }).join('')}</svg>`;
  return h('div', { html: svg });
}

// ---------------------------------------------------------------------
// ADMIN · Contributions
// ---------------------------------------------------------------------
function viewContributions() {
  const v = S.view.contrib ||= { tab: 'record', payday: currentPayday() };
  const s = S.data.settings;
  const days = cyclePaydays(s);
  const body = h('div');
  const head = pageHead('Contributions', 'Contributions', seg([['record', 'Record payday'], ['overview', 'Year overview']], v.tab, (k) => { v.tab = k; render(); }));

  if (v.tab === 'overview') {
    const rows = S.sum.memberRows;
    const grid = h('div', { class: 'heat', style: { gridTemplateColumns: `minmax(120px, 190px) repeat(${days.length}, minmax(14px, 1fr))` } },
      h('div', {}), days.map((d) => h('div', { class: 'h-head', title: fdate(d) }, d.slice(8) === '10' ? fshort(d).split(' ')[0] : '')),
      rows.map(({ member, st }) => [h('div', { class: 'h-name', title: member.full_name }, member.full_name),
        st.rows.map((r) => h('div', { class: `h-cell ${r.state}`, title: `${member.full_name} · ${fdate(r.payday)} · ${CSTATE[r.state][0]} · paid ${money(r.paid)}` }))]));
    body.append(h('div', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', {}, 'Every payday at a glance'),
      h('div', { class: 'legend' }, ...[['paid', 'Paid'], ['paid-late', 'Paid late'], ['partial', 'Partial'], ['missed', 'Missed'], ['', 'Upcoming']].map(([c, l]) =>
        h('span', {}, h('i', { style: { background: c === 'paid' ? 'var(--accent)' : c === 'paid-late' ? 'var(--gold)' : c === 'partial' ? 'var(--warn)' : c === 'missed' ? 'var(--danger)' : 'var(--line-2)' } }), l)))),
      h('div', { style: { overflowX: 'auto' } }, h('div', { style: { minWidth: '720px' } }, grid))),
    h('div', { class: 'card', style: { marginTop: '16px' } }, h('div', { class: 'table-wrap' }, h('table', {},
      h('thead', {}, h('tr', {}, h('th', {}, 'Member'), h('th', { class: 'num' }, 'Monthly'), h('th', { class: 'num' }, 'Paid'), h('th', { class: 'num hide-sm' }, 'Penalties'), h('th', { class: 'num' }, 'Outstanding'), h('th', { class: 'num hide-sm' }, 'Left for year'))),
      h('tbody', {}, rows.map(({ member, st }) => h('tr', { class: 'click', onclick: () => memberDetail(member.id) },
        h('td', { class: 'cell-main' }, member.full_name), h('td', { class: 'num' }, money0(member.monthly_contribution)), h('td', { class: 'num' }, money(st.totalPaid)),
        h('td', { class: 'num hide-sm' }, money(st.penalties)), h('td', { class: 'num' }, st.outstanding ? h('span', { style: { color: 'var(--danger)' } }, money(st.outstanding)) : money(0)),
        h('td', { class: 'num hide-sm' }, money(st.remainingForYear))))),
      h('tfoot', {}, h('tr', {}, h('td', {}, 'Total'), h('td', {}), h('td', { class: 'num' }, money(rows.reduce((a, r) => a + r.st.totalPaid, 0))), h('td', { class: 'num hide-sm' }, money(rows.reduce((a, r) => a + r.st.penalties, 0))),
        h('td', { class: 'num' }, money(S.sum.totals.contribOutstanding)), h('td', { class: 'hide-sm' })))))));
    return [head, body];
  }

  // Record payday
  const paidOn = input({ type: 'date', value: S.today, max: '2100-12-31' });
  const pdSel = select({ value: v.payday, onchange: (e) => { v.payday = e.target.value; render(); } }, days.map((d) => [d, fdate(d)]));
  const rows = S.sum.memberRows.filter((r) => r.member.active !== false);
  const lines = rows.map(({ member, st }) => {
    const r = st.rows.find((x) => x.payday === v.payday);
    const remaining = () => {
      const late = paidOn.value > deadline(v.payday, s);
      const owed = round2(r.due + (late || r.penalty ? st.penaltyEach : 0));
      return round2(Math.max(0, owed - r.paid));
    };
    const chk = h('input', { type: 'checkbox', checked: false, disabled: r.paid >= r.owed - 0.005 });
    const amt = input({ type: 'number', step: '0.01', min: '0', class: 'input sm num', style: { maxWidth: '130px', textAlign: 'right' }, value: remaining() || '' });
    amt.addEventListener('input', () => { chk.checked = Number(amt.value) > 0; });
    return { member, r, st, chk, amt, remaining };
  });
  paidOn.addEventListener('change', () => lines.forEach((l) => { if (!l.chk.disabled) l.amt.value = l.remaining() || ''; }));
  const late = () => paidOn.value > deadline(v.payday, s);
  const lateNote = h('div', { class: 'hint' });
  const updNote = () => { lateNote.textContent = late() ? `Paid after the ${fdate(deadline(v.payday, s))} deadline — ${pct(s.contribution_penalty_rate)} penalty included in the amount.` : 'On time — no penalty.'; };
  paidOn.addEventListener('change', updNote); updNote();
  const allChk = h('input', { type: 'checkbox', onchange: (e) => lines.forEach((l) => { if (!l.chk.disabled) l.chk.checked = e.target.checked; }) });

  const save = h('button', { class: 'btn primary', onclick: async () => {
    const picked = lines.filter((l) => l.chk.checked && Number(l.amt.value) > 0);
    if (!picked.length) return toast('Tick at least one member with an amount.', true);
    if (!paidOn.value) return toast('Choose the date paid.', true);
    save.disabled = true;
    try {
      await api.insert('contribution_payments', picked.map((l) => ({ member_id: l.member.id, payday: v.payday, amount: round2(Number(l.amt.value)), paid_on: paidOn.value })));
      toast(`Recorded ${picked.length} contribution${picked.length > 1 ? 's' : ''}`); await reload();
    } catch (e) { toast(e.message, true); } finally { save.disabled = false; }
  } }, 'Save selected');

  body.append(h('div', { class: 'card' },
    h('div', { class: 'form-grid', style: { marginBottom: '18px' } }, field('Payday', pdSel), field('Date paid', paidOn), h('div', { class: 'full' }, lateNote)),
    h('div', { class: 'table-wrap' }, h('table', {},
      h('thead', {}, h('tr', {}, h('th', { style: { width: '36px' } }, allChk), h('th', {}, 'Member'), h('th', { class: 'num hide-sm' }, 'Per payday'), h('th', {}, 'Status'), h('th', { class: 'num hide-sm' }, 'Already paid'), h('th', { class: 'num' }, 'Amount'))),
      h('tbody', {}, lines.map((l) => h('tr', {},
        h('td', {}, l.chk), h('td', {}, h('div', { class: 'cell-main' }, l.member.full_name), h('div', { class: 'cell-sub' }, `${money0(l.member.monthly_contribution)}/month`)),
        h('td', { class: 'num hide-sm' }, money(l.r.due)), h('td', {}, cBadge(l.r.state)), h('td', { class: 'num hide-sm' }, l.r.paid ? money(l.r.paid) : '—'),
        h('td', { class: 'num' }, l.chk.disabled ? h('span', { class: 'muted' }, 'Settled') : l.amt)))))),
    h('div', { class: 'row', style: { marginTop: '18px' } }, h('span', { class: 'hint' }, 'Tick who paid, adjust any amount, then save. Corrections: open the member and remove the payment.'), h('div', { class: 'spacer' }), save)));
  return [head, body];
}

// ---------------------------------------------------------------------
// ADMIN · Loans
// ---------------------------------------------------------------------
function viewLoans() {
  const v = S.view.loans ||= { filter: 'open', q: '' };
  const rows = S.sum.loanRows.filter(({ loan, st }) =>
    (v.filter === 'all' || (v.filter === 'open' && !st.settled) || (v.filter === 'overdue' && st.status === 'overdue') || (v.filter === 'paid' && st.settled))
    && (!v.q || nameKey(loan.borrower_name + ' ' + (loan.comaker_name || '')).includes(nameKey(v.q))))
    .sort((a, b) => b.loan.loan_date.localeCompare(a.loan.loan_date));
  const q = input({ class: 'input search', placeholder: 'Search borrower or co-maker', value: v.q });
  q.addEventListener('input', () => { v.q = q.value; const pos = q.selectionStart; render(); const n = document.querySelector('.search'); n?.focus(); n?.setSelectionRange(pos, pos); });
  const t = S.sum.loanRows;
  return [
    pageHead('Lending', 'Loans', h('button', { class: 'btn primary', onclick: () => loanForm(), html: ICONS.plus + 'New loan' })),
    h('div', { class: 'grid kpis' },
      kpi('Released this cycle', money0(S.sum.totals.loansReleased), `${t.length} loans`),
      kpi('Outstanding balance', money0(S.sum.totals.receivable), `${S.sum.totals.activeLoans} open`),
      kpi('Interest collected', money0(S.sum.totals.loanInterest), `+ ${money0(S.sum.totals.loanPenalties)} penalties`),
      kpi('Overdue', String(S.sum.totals.overdueLoans), 'loans behind schedule')),
    h('div', { class: 'card', style: { marginTop: '16px' } },
      h('div', { class: 'card-head' }, seg([['open', 'Open'], ['overdue', 'Overdue'], ['paid', 'Paid'], ['all', 'All']], v.filter, (k) => { v.filter = k; render(); }), q),
      rows.length ? h('div', { class: 'table-wrap' }, h('table', {},
        h('thead', {}, h('tr', {}, h('th', {}, 'Borrower'), h('th', { class: 'hide-sm' }, 'Co-maker'), h('th', { class: 'hide-sm' }, 'Released'), h('th', { class: 'num' }, 'Total payable'), h('th', { class: 'num hide-sm' }, 'Paid'), h('th', { class: 'num' }, 'Balance'), h('th', { class: 'hide-sm' }, 'Next due'), h('th', {}, 'Status'))),
        h('tbody', {}, rows.map(({ loan, st }) => h('tr', { class: 'click', onclick: () => loanDetail(loan.id) },
          h('td', {}, h('div', { class: 'cell-main' }, loan.borrower_name), h('div', { class: 'cell-sub' }, `${money0(loan.principal)} · ${loan.months} mo · ${loan.borrower_is_member ? 'member' : 'non-member'} ${pct(loan.interest_rate)}`)),
          h('td', { class: 'hide-sm' }, loan.comaker_name || h('span', { class: 'muted' }, '—')),
          h('td', { class: 'hide-sm' }, fdate(loan.loan_date)), h('td', { class: 'num' }, money(st.totalDue)),
          h('td', { class: 'num hide-sm' }, money(st.totalPaid)), h('td', { class: 'num' }, money(st.balance)),
          h('td', { class: 'hide-sm' }, st.nextDue ? fshort(st.nextDue.payday) : '—'), h('td', {}, loanBadge(st)))))))
        : h('div', { class: 'empty' }, h('div', { class: 'serif' }, 'Nothing here'), 'No loans match this filter.')),
  ];
}

function rateFor(name) {
  const m = S.data.members.find((x) => nameKey(x.full_name) === nameKey(name));
  return { member: m, rate: m ? Number(S.data.settings.member_rate) : Number(S.data.settings.nonmember_rate) };
}

function loanForm(existing) {
  const s = S.data.settings;
  const knownNames = [...new Set([...S.data.members.map((m) => m.full_name), ...S.data.loans.map((l) => l.borrower_name)])].sort();
  const dl = h('datalist', { id: 'names-dl' }, knownNames.map((n) => h('option', { value: n })));
  const dlm = h('datalist', { id: 'members-dl' }, S.data.members.map((m) => h('option', { value: m.full_name })));
  const borrower = input({ list: 'names-dl', value: existing?.borrower_name || '', autocomplete: 'off', required: true });
  const comaker = input({ list: 'members-dl', value: existing?.comaker_name || '', autocomplete: 'off' });
  const date = input({ type: 'date', value: existing?.loan_date || S.today });
  const principal = input({ type: 'number', min: '1', step: '0.01', value: existing?.principal || '', inputMode: 'decimal' });
  const months = select({ value: existing?.months || 1 }, Array.from({ length: 12 }, (_, i) => [i + 1, `${i + 1} month${i ? 's' : ''} · ${(i + 1) * 2} paydays`]));
  const notes = h('textarea', { class: 'input', rows: 2 }, existing?.notes || '');
  const bTag = h('div'); const cTag = h('div'); const pv = h('div', { class: 'preview' });

  const upd = () => {
    const name = borrower.value.trim();
    const { member, rate: r0 } = rateFor(name);
    const locked = existing && nameKey(existing.borrower_name) === nameKey(name);
    const rate = locked ? Number(existing.interest_rate) : r0;
    bTag.replaceChildren(!name ? h('span', { class: 'hint' }, 'Type a name — the member list is checked automatically.')
      : (locked ? existing.borrower_is_member : !!member) ? badge(`Official member → ${pct(rate)} monthly interest`, 'accent') : badge(`Not on the member list → ${pct(rate)} monthly interest`, 'gold'));
    const c = comaker.value.trim(); const cm = c && S.data.members.find((x) => nameKey(x.full_name) === nameKey(c));
    cTag.replaceChildren(!c ? h('span', { class: 'hint' }, 'Optional. Does not change the borrower\'s rate.')
      : cm ? badge('Official member', 'accent') : badge('Not on the member list', 'warn'));
    const P = Number(principal.value) || 0; const n = Number(months.value);
    if (!P) { pv.replaceChildren(h('span', { class: 'hint' }, 'Enter the amount to see the payment plan.')); return; }
    const st = loanStatus({ principal: P, months: n, interest_rate: rate, loan_date: date.value || S.today, borrower_is_member: !!member, comaker_member_id: cm?.id }, [], s, date.value || S.today);
    let warn = null;
    if (member) {
      const per = member.monthly_contribution / 2;
      const row = [...(s.max_loan_table || [])].sort((a, b) => b.per_payday - a.per_payday).find((x) => per >= x.per_payday);
      if (row && P > row.max) warn = h('div', { class: 'badge warn', style: { marginTop: '12px' } }, `Above the ${money0(row.max)} maximum for a ${money0(per)}/payday contributor`);
    }
    pv.replaceChildren(h('dl', { class: 'kv' },
      h('dt', {}, `Interest (${pct(rate)} × ${n} mo)`), h('dd', {}, money(st.interest)),
      h('dt', {}, 'Total payable'), h('dd', {}, money(st.total)),
      h('dt', {}, `Per payday × ${st.installments}`), h('dd', {}, money(st.installment)),
      h('dt', {}, 'First / last due'), h('dd', {}, `${fshort(st.firstDue)} → ${fdate(st.finalDue)}`),
      h('dt', {}, 'Late charge per missed payday'), h('dd', {}, money(st.penaltyEach)),
      st.comakerShareProjected ? [h('dt', {}, 'Co-maker share (15% of interest)'), h('dd', {}, money(st.comakerShareProjected))] : null), ...(warn ? [warn] : []));
  };
  [borrower, comaker, date, principal, months].forEach((e) => e.addEventListener('input', upd)); upd();

  modal({
    title: existing ? 'Edit loan' : 'New loan',
    body: h('div', { class: 'form-grid' }, dl, dlm,
      h('div', { class: 'full' }, field('Borrower', borrower), bTag),
      h('div', { class: 'full' }, field('Co-maker', comaker), cTag),
      field('Loan date (released)', date), field('Amount released (₱)', principal),
      h('div', { class: 'full' }, field('Term', months)), h('div', { class: 'full' }, pv),
      h('div', { class: 'full' }, field('Notes', notes))),
    actions: [{ label: 'Cancel' }, { label: existing ? 'Save changes' : 'Record loan', primary: true, onClick: async (close) => {
      if (!borrower.value.trim()) throw new Error('Enter the borrower\'s name.');
      if (!(Number(principal.value) > 0)) throw new Error('Enter the amount released.');
      if (!date.value) throw new Error('Choose the loan date.');
      const row = { borrower_name: borrower.value.trim(), comaker_name: comaker.value.trim() || null, loan_date: date.value,
        principal: round2(Number(principal.value)), months: Number(months.value), notes: notes.value.trim() || null };
      const [saved] = existing ? await api.update('loans', existing.id, row) : await api.insert('loans', row);
      close(); toast(existing ? 'Loan updated' : `Loan recorded at ${pct(saved.interest_rate)}`); await reload();
      if (existing) loanDetail(existing.id);
    } }],
  });
  borrower.focus();
}

function loanDetail(id) {
  const r = S.sum.loanRows.find((x) => x.loan.id === id); if (!r) return;
  const { loan, st } = r;
  const pays = S.data.loanPayments.filter((p) => p.loan_id === id).sort((a, b) => a.paid_on.localeCompare(b.paid_on));
  const m = modal({
    title: loan.borrower_name, wide: true,
    body: h('div', { class: 'stack' },
      h('div', { class: 'row' }, rateBadge(loan), loanBadge(st), loan.comaker_name ? badge(`Co-maker: ${loan.comaker_name}${loan.comaker_is_member ? '' : ' (non-member)'}`, 'plain') : null),
      h('div', { class: 'facts' },
        h('div', {}, h('span', {}, 'Released'), h('b', {}, `${money(loan.principal)} · ${fshort(loan.loan_date)}`)),
        h('div', {}, h('span', {}, 'Total payable'), h('b', {}, money(st.total))),
        h('div', {}, h('span', {}, 'Penalties'), h('b', {}, money(st.penalties))),
        h('div', {}, h('span', {}, 'Paid'), h('b', {}, money(st.totalPaid))),
        h('div', {}, h('span', {}, 'Balance'), h('b', { style: { color: st.balance ? 'var(--danger)' : 'var(--ok)' } }, money(st.balance))),
        h('div', {}, h('span', {}, 'Per payday'), h('b', {}, money(st.installment))),
        h('div', {}, h('span', {}, 'Next due'), h('b', {}, st.nextDue ? `${fshort(st.nextDue.payday)} · ${money(st.nextDue.amount)}` : '—')),
        h('div', {}, h('span', {}, 'Final due'), h('b', {}, fdate(st.finalDue)))),
      h('div', { class: 'progress' + (st.status === 'overdue' ? ' danger' : '') }, h('i', { style: { width: `${Math.min(100, st.totalPaid / (st.totalDue || 1) * 100)}%` } })),
      loan.notes ? h('p', { class: 'muted small' }, loan.notes) : null,
      h('div', { class: 'grid cols-2e' },
        h('div', {}, h('h3', {}, 'Payments'),
          pays.length ? h('table', {}, h('tbody', {}, pays.map((p) => h('tr', {}, h('td', {}, fdate(p.paid_on)), h('td', { class: 'num' }, money(p.amount)),
            h('td', { class: 'num' }, h('button', { class: 'btn sm ghost danger', onclick: async () => {
              if (!await confirmDlg('Remove payment?', `${money(p.amount)} on ${fdate(p.paid_on)} will be removed from this loan.`, 'Remove')) return;
              await api.remove('loan_payments', p.id); m.close(); toast('Payment removed'); await reload(); loanDetail(id);
            } }, 'Remove'))))))
            : h('p', { class: 'muted' }, 'No payments yet.'),
          st.penaltyEvents.length ? [h('h3', { style: { marginTop: '20px' } }, 'Late charges'), h('p', { class: 'small muted' },
            st.penaltyEvents.map((e) => `${fshort(e.payday)} (${money(e.amount)})`).join(' · '))] : null),
        h('div', {}, h('h3', {}, 'Schedule'), h('table', {}, h('tbody', {}, st.schedule.map((x) => h('tr', {},
          h('td', {}, fdate(x.due)), h('td', { class: 'num' }, money(x.amount)),
          h('td', { class: 'num' }, x.state === 'paid' ? badge('Paid', 'ok') : x.state === 'late' ? badge('Late', 'danger') : x.state === 'partial' ? badge('Partial', 'warn') : badge('Upcoming')))))))),
      st.comakerShareProjected ? h('p', { class: 'small muted' }, `Co-maker earns 15% of interest: ${money(st.comakerShare)} so far (${money(st.comakerShareProjected)} when fully paid).`) : null),
    actions: [
      { label: 'Delete loan', danger: true, onClick: async (close) => {
        if (!await confirmDlg('Delete this loan?', `The loan and its ${pays.length} payment(s) will be deleted. This is recorded in the audit log.`)) return;
        await api.remove('loans', id); close(); toast('Loan deleted'); await reload();
      } },
      { label: 'Edit', onClick: (close) => { close(); loanForm(loan); } },
      { label: 'Record payment', primary: true, onClick: (close) => { close(); paymentForm(id); } }],
  });
}

function paymentForm(loanId) {
  const { loan, st } = S.sum.loanRows.find((x) => x.loan.id === loanId);
  const amt = input({ type: 'number', step: '0.01', min: '0.01', value: st.nextDue?.amount || st.balance || '', inputMode: 'decimal' });
  const date = input({ type: 'date', value: S.today });
  const note = input({ placeholder: 'Optional' });
  modal({
    title: 'Record loan payment',
    body: h('div', { class: 'stack' }, h('div', { class: 'preview' }, h('dl', { class: 'kv' },
      h('dt', {}, 'Borrower'), h('dd', {}, loan.borrower_name), h('dt', {}, 'Current balance'), h('dd', {}, money(st.balance)),
      h('dt', {}, 'Due next'), h('dd', {}, st.nextDue ? `${money(st.nextDue.amount)} on ${fdate(st.nextDue.payday)}` : '—'))),
      h('div', { class: 'form-grid' }, field('Amount received (₱)', amt), field('Date received', date), h('div', { class: 'full' }, field('Note', note)))),
    actions: [{ label: 'Cancel' }, { label: 'Save payment', primary: true, onClick: async (close) => {
      if (!(Number(amt.value) > 0)) throw new Error('Enter the amount received.');
      await api.insert('loan_payments', { loan_id: loanId, amount: round2(Number(amt.value)), paid_on: date.value, note: note.value.trim() || null });
      close(); toast('Payment recorded'); await reload(); loanDetail(loanId);
    } }],
  });
  amt.focus(); amt.select();
}

// ---------------------------------------------------------------------
// ADMIN · Members
// ---------------------------------------------------------------------
function viewMembers() {
  const prof = groupBy(S.data.profiles.filter((p) => p.member_id), 'member_id');
  const bal = {};
  S.sum.loanRows.forEach(({ loan, st }) => { if (loan.borrower_member_id) bal[loan.borrower_member_id] = (bal[loan.borrower_member_id] || 0) + st.balance; });
  const rows = S.sum.memberRows;
  return [
    pageHead('Official member list', 'Members', h('button', { class: 'btn primary', onclick: () => memberForm(), html: ICONS.plus + 'Add member' })),
    readyLoginsCard(),
    h('div', { class: 'card' }, h('div', { class: 'table-wrap' }, h('table', {},
      h('thead', {}, h('tr', {}, h('th', {}, 'Member'), h('th', { class: 'num' }, 'Monthly'), h('th', { class: 'num hide-sm' }, 'Heads'), h('th', { class: 'num hide-sm' }, 'Contributed'), h('th', { class: 'num' }, 'Outstanding'), h('th', { class: 'num hide-sm' }, 'Loan balance'), h('th', {}, 'Login'))),
      h('tbody', {}, rows.map(({ member, st }) => h('tr', { class: 'click', onclick: () => memberDetail(member.id) },
        h('td', {}, h('div', { class: 'cell-main' }, member.full_name), member.active === false ? h('div', { class: 'cell-sub' }, 'Inactive') : null),
        h('td', { class: 'num' }, money0(member.monthly_contribution)), h('td', { class: 'num hide-sm' }, st.heads),
        h('td', { class: 'num hide-sm' }, money(st.totalPaid)), h('td', { class: 'num' }, st.outstanding ? h('span', { style: { color: 'var(--danger)' } }, money(st.outstanding)) : '—'),
        h('td', { class: 'num hide-sm' }, bal[member.id] ? money(bal[member.id]) : '—'),
        h('td', {}, prof[member.id] ? badge('@' + prof[member.id][0].username, 'accent plain') : badge('No login', 'plain'))))),
      h('tfoot', {}, h('tr', {}, h('td', {}, `${rows.length} members`), h('td', { class: 'num' }, money0(rows.reduce((a, r) => a + Number(r.member.monthly_contribution), 0))), h('td', { class: 'num hide-sm' }, S.sum.totals.heads), h('td', { class: 'hide-sm', colspan: 4 })))))),
  ];
}

function memberForm(existing) {
  const name = input({ value: existing?.full_name || '', required: true });
  const plan = select({ value: existing?.monthly_contribution || 2000 }, [1000, 2000, 3000, 4000].map((x) => [x, `${money0(x)} / month · ${money0(x / 2)} per payday · ${x / 1000} head${x > 1000 ? 's' : ''}`]));
  const active = h('input', { type: 'checkbox', checked: existing ? existing.active !== false : true });
  modal({
    title: existing ? 'Edit member' : 'Add member',
    body: h('div', { class: 'stack' }, field('Full name', name, 'Must match how loans are written — this is the name the 3% check uses.'), field('Monthly contribution', plan),
      existing ? h('label', { class: 'row' }, active, 'Active member (counted in heads & payday lists)') : null),
    actions: [{ label: 'Cancel' }, { label: 'Save', primary: true, onClick: async (close) => {
      if (!name.value.trim()) throw new Error('Enter the member\'s name.');
      const row = { full_name: name.value.trim().replace(/\s+/g, ' '), monthly_contribution: Number(plan.value) };
      if (existing) await api.update('members', existing.id, { ...row, active: active.checked }); else await api.insert('members', row);
      close(); toast('Member saved'); await reload();
    } }],
  });
  name.focus();
}

function memberDetail(id) {
  const member = memberById(id);
  const { st } = S.sum.memberRows.find((r) => r.member.id === id);
  const prof = S.data.profiles.find((p) => p.member_id === id);
  const own = S.sum.loanRows.filter((r) => r.loan.borrower_member_id === id);
  const co = S.sum.loanRows.filter((r) => r.loan.comaker_member_id === id);
  const pays = S.data.contributions.filter((c) => c.member_id === id).sort((a, b) => a.payday.localeCompare(b.payday) || a.paid_on.localeCompare(b.paid_on));
  const adv = S.data.entries.filter((e) => e.kind === 'advance' && e.member_id === id);
  const inv = (S.data.invites || []).find((i) => i.member_id === id && new Date(i.expires_at) > new Date());
  let m;
  const temp = prof && (S.data.tempPasswords || []).find((x) => x.user_id === prof.user_id);
  const loginBox = prof
    ? h('div', { class: 'stack' },
      h('div', { class: 'row' }, badge('@' + prof.username, 'accent plain'),
        h('span', { class: 'muted small' }, temp ? `Temporary password: ${temp.password}` : 'Has set their own password')),
      h('div', { class: 'row' },
        temp ? h('button', { class: 'btn sm primary', onclick: () => { m.close(); loginMessageDlg(member, prof.username, temp.password); } }, 'Send login details') : null,
        h('button', { class: 'btn sm', onclick: async () => {
          if (!await confirmDlg('Give a new temporary password?', `${member.full_name}'s current password will stop working. They will choose a new one when they sign in.`, 'New password')) return;
          const pw = await api.resetPassword(prof.user_id); m.close(); await reload(); loginMessageDlg(member, prof.username, pw);
        } }, 'Forgot password'),
        h('div', { class: 'spacer' }),
        h('button', { class: 'btn sm ghost danger', onclick: async () => {
          if (!await confirmDlg('Remove login?', `${member.full_name} will no longer be able to sign in. Their records stay.`, 'Remove login')) return;
          await api.deleteLogin(prof.user_id); m.close(); toast('Login removed'); await reload();
        } }, 'Remove login')))
    : h('div', { class: 'stack' },
      h('div', { class: 'row' },
        h('button', { class: 'btn sm primary', onclick: async () => { const r = await api.giveLogin(id); m.close(); await reload(); loginMessageDlg(member, r.username, r.password); } }, 'Give login'),
        inv ? h('button', { class: 'btn sm ghost', onclick: () => { m.close(); inviteDlg(member, inv); } }, 'Show invite link')
          : h('button', { class: 'btn sm ghost', onclick: async () => { const r = await api.createInvite(id); m.close(); await reload(); inviteDlg(member, r); } }, 'Send invite link instead')),
      h('p', { class: 'hint', style: { margin: 0 } }, `Give login uses your next ready login (${readyFree().length} left) and gives you a message to send.`));

  m = modal({
    title: member.full_name, wide: true,
    body: h('div', { class: 'stack' },
      h('div', { class: 'facts' },
        h('div', {}, h('span', {}, 'Plan'), h('b', {}, `${money0(member.monthly_contribution)}/mo · ${st.heads} heads`)),
        h('div', {}, h('span', {}, 'Contributed'), h('b', {}, money(st.totalPaid))),
        h('div', {}, h('span', {}, 'Outstanding'), h('b', {}, money(st.outstanding))),
        h('div', {}, h('span', {}, 'Left for year'), h('b', {}, money(st.remainingForYear)))),
      h('div', { class: 'card flat' }, h('h3', {}, 'Login'), loginBox),
      h('div', { class: 'grid cols-2e' },
        h('div', {}, h('h3', {}, 'Contribution payments'), pays.length ? h('table', {}, h('tbody', {}, pays.map((p) => h('tr', {},
          h('td', {}, h('div', {}, fshort(p.payday)), h('div', { class: 'cell-sub' }, `paid ${fdate(p.paid_on)}`)), h('td', { class: 'num' }, money(p.amount)),
          h('td', { class: 'num' }, h('button', { class: 'btn sm ghost danger', onclick: async () => {
            if (!await confirmDlg('Remove contribution?', `${money(p.amount)} for ${fdate(p.payday)} will be removed.`, 'Remove')) return;
            await api.remove('contribution_payments', p.id); m.close(); toast('Removed'); await reload(); memberDetail(id);
          } }, 'Remove')))))) : h('p', { class: 'muted' }, 'None recorded yet.')),
        h('div', {},
          h('h3', {}, 'Loans'), own.length ? h('table', {}, h('tbody', {}, own.map(({ loan, st: ls }) => h('tr', { class: 'click', onclick: () => { m.close(); loanDetail(loan.id); } },
            h('td', {}, `${fshort(loan.loan_date)} · ${money0(loan.principal)}`), h('td', { class: 'num' }, money(ls.balance)), h('td', { class: 'num' }, loanBadge(ls)))))) : h('p', { class: 'muted' }, 'No loans.'),
          h('h3', { style: { marginTop: '20px' } }, 'Co-maker for'), co.length ? h('table', {}, h('tbody', {}, co.map(({ loan, st: ls }) => h('tr', { class: 'click', onclick: () => { m.close(); loanDetail(loan.id); } },
            h('td', {}, loan.borrower_name), h('td', { class: 'num' }, money(ls.balance)), h('td', { class: 'num' }, ls.comakerShareProjected ? `+${money(ls.comakerShare)}` : '—'))))) : h('p', { class: 'muted' }, 'None.'),
          adv.length ? [h('h3', { style: { marginTop: '20px' } }, 'Advances (deducted at payout)'), h('p', {}, adv.map((a) => `${fdate(a.entry_date)} · ${money(a.amount)}`).join(' · '))] : null))),
    actions: [{ label: 'Edit member', onClick: (close) => { close(); memberForm(member); } }, { label: 'Close', primary: true }],
  });
}

function inviteDlg(member, inv) {
  const link = `${location.origin}${location.pathname}#/join/${inv.code}`;
  const first = member.full_name.split(/\s+/)[0];
  const msg = `Hi ${first}! Here is your personal link for our 2027 Sinking Fund:\n${link}\n\n`
    + `1. Tap the link.\n2. Choose your own username and password, then tap "Create my login".\n`
    + `3. Next time, open ${location.origin}${location.pathname} and sign in with that username and password.\n\n`
    + `This link is only for you, works once, and expires on ${fdate(inv.expires_at.slice(0, 10))}.`;
  const actions = [{ label: 'Copy message', onClick: async () => { await navigator.clipboard.writeText(msg); toast('Message copied — paste it in Messenger or SMS'); } }];
  if (navigator.share) actions.push({ label: 'Share…', onClick: async () => { try { await navigator.share({ text: msg }); } catch { /* cancelled */ } } });
  actions.push({ label: 'Done', primary: true });
  modal({
    title: `Invite link · ${member.full_name}`,
    body: h('div', { class: 'stack' },
      h('p', { style: { margin: 0 } }, `Send this to ${first} only. They will choose their own username and password — you don't need to give them one.`),
      h('div', { class: 'preview', style: { whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontSize: '14px' } }, msg),
      h('p', { class: 'hint' }, 'The link works once. If it expires or gets lost, open the member and make a new one.')),
    actions,
  });
}

const appLink = () => `${location.origin}${location.pathname}`;
const readyFree = () => S.data.profiles.filter((p) => p.role === 'member' && !p.member_id);

function loginMessageDlg(member, username, password) {
  const first = member.full_name.split(/\s+/)[0];
  const msg = `Hi ${first}! Here is your login for our 2027 Sinking Fund:\n\n`
    + `Open: ${appLink()}\nUsername: ${username}\nPassword: ${password}\n\n`
    + `After you sign in, you will be asked to choose your own password.\n`
    + `Tip: add the page to your Home Screen so it opens like an app.`;
  const actions = [{ label: 'Copy message', onClick: async () => { await navigator.clipboard.writeText(msg); toast('Copied — paste it in Messenger or SMS'); } }];
  if (navigator.share) actions.push({ label: 'Share…', onClick: async () => { try { await navigator.share({ text: msg }); } catch { /* cancelled */ } } });
  actions.push({ label: 'Done', primary: true });
  modal({
    title: `Login for ${member.full_name}`,
    body: h('div', { class: 'stack' },
      h('p', { style: { margin: 0 } }, `Send this to ${first}. The temporary password stops working once they choose their own.`),
      h('div', { class: 'preview', style: { whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontSize: '14px' } }, msg)),
    actions,
  });
}

function readyLoginsCard() {
  const free = readyFree().length;
  return h('div', { class: 'card flat' }, h('div', { class: 'row' },
    h('div', {}, h('b', {}, 'Ready logins'), h('div', { class: 'muted small' },
      free ? `${free} ready to give. Open a member and tap “Give login”.` : 'Create logins in advance, then give one to each member when they confirm.')),
    h('div', { class: 'spacer' }),
    h('button', { class: 'btn sm', onclick: readyListDlg }, 'See list'),
    h('button', { class: 'btn sm primary', onclick: createReadyDlg }, 'Create ready logins')));
}

function createReadyDlg() {
  const n = input({ type: 'number', min: 1, max: 50, value: 20 });
  modal({
    title: 'Create ready logins',
    body: h('div', { class: 'stack' }, field('How many?', n, 'Usernames are member01, member02, … each with an easy temporary password.')),
    actions: [{ label: 'Cancel' }, { label: 'Create', primary: true, onClick: async (close) => {
      const count = Math.min(50, Math.max(1, Number(n.value) || 0));
      await api.createReady(count); close(); toast(`${count} logins ready`); await reload(); readyListDlg();
    } }],
  });
}

function readyListDlg() {
  const temp = Object.fromEntries((S.data.tempPasswords || []).map((x) => [x.user_id, x.password]));
  const list = S.data.profiles.filter((p) => p.role === 'member').sort((a, b) => a.username.localeCompare(b.username))
    .map((p) => ({ username: p.username, password: temp[p.user_id] || '(changed by member)', member: p.member_id ? memberById(p.member_id)?.full_name || '' : '' }));
  modal({
    title: 'Logins', wide: true,
    body: list.length ? h('div', { class: 'table-wrap' }, h('table', {},
      h('thead', {}, h('tr', {}, h('th', {}, 'Username'), h('th', {}, 'Temporary password'), h('th', {}, 'Given to'))),
      h('tbody', {}, list.map((r) => h('tr', {}, h('td', {}, r.username), h('td', { style: { fontFamily: 'ui-monospace, monospace' } }, r.password),
        h('td', {}, r.member || h('span', { class: 'muted' }, 'Not given yet')))))))
      : h('p', { class: 'muted' }, 'No logins yet. Tap “Create ready logins”.'),
    actions: [
      { label: 'Download list', onClick: () => downloadFile('sinking-fund-logins.csv', toCSV(list.map((r) => ({ Username: r.username, 'Temporary password': r.password, 'Given to': r.member || 'Not given yet' }))), 'text/csv') },
      { label: 'Close', primary: true }],
  });
}

// ---------------------------------------------------------------------
// ADMIN · Ledger
// ---------------------------------------------------------------------
function transactions() {
  const name = (id) => memberById(id)?.full_name || '—';
  const loanName = Object.fromEntries(S.data.loans.map((l) => [l.id, l.borrower_name]));
  return [
    ...S.data.contributions.map((c) => ({ date: c.paid_on, type: 'Contribution', who: name(c.member_id), detail: `Payday ${fshort(c.payday)}`, amount: Number(c.amount) })),
    ...S.data.loans.map((l) => ({ date: l.loan_date, type: 'Loan release', who: l.borrower_name, detail: `${l.months} mo · ${pct(l.interest_rate)}`, amount: -Number(l.principal) })),
    ...S.data.loanPayments.map((p) => ({ date: p.paid_on, type: 'Loan repayment', who: loanName[p.loan_id], detail: p.note || '', amount: Number(p.amount) })),
    ...S.data.entries.map((e) => ({ date: e.entry_date, type: e.kind === 'income' ? 'Other income' : e.kind === 'expense' ? 'Expense' : 'Advance', who: e.member_id ? name(e.member_id) : '', detail: e.description, amount: e.kind === 'income' ? Number(e.amount) : -Number(e.amount), entry: e })),
  ].sort((a, b) => b.date.localeCompare(a.date));
}
const txTable = (list) => list.length ? h('div', { class: 'table-wrap' }, h('table', {},
  h('thead', {}, h('tr', {}, h('th', {}, 'Date'), h('th', {}, 'Type'), h('th', {}, 'Name'), h('th', { class: 'hide-sm' }, 'Detail'), h('th', { class: 'num' }, 'Amount'))),
  h('tbody', {}, list.map((t) => h('tr', { class: t.entry ? 'click' : '', onclick: t.entry ? () => entryForm(t.entry) : null },
    h('td', {}, fshort(t.date)), h('td', {}, t.type), h('td', { class: 'cell-main' }, t.who), h('td', { class: 'hide-sm muted' }, t.detail),
    h('td', { class: 'num', style: { color: t.amount < 0 ? 'var(--gold)' : 'var(--ok)' } }, (t.amount < 0 ? '− ' : '+ ') + money(Math.abs(t.amount)))))))) : h('div', { class: 'empty' }, 'No transactions yet.');

function viewLedger() {
  const v = S.view.ledger ||= { type: 'all' };
  const all = transactions();
  const types = ['all', 'Contribution', 'Loan release', 'Loan repayment', 'Other income', 'Expense', 'Advance'];
  const list = v.type === 'all' ? all : all.filter((t) => t.type === v.type);
  const t = S.sum.totals;
  return [
    pageHead('Every peso in and out', 'Ledger',
      h('button', { class: 'btn', onclick: () => downloadFile(`sinking-fund-ledger-${S.today}.csv`, toCSV(list.map(({ entry, ...r }) => r)), 'text/csv') }, 'Export CSV'),
      h('button', { class: 'btn primary', onclick: () => entryForm(), html: ICONS.plus + 'Other entry' })),
    h('div', { class: 'grid kpis' },
      kpi('Money in', money0(t.contribReceived + t.loanRepayments + t.otherIncome), 'Contributions, repayments, income'),
      kpi('Loans released', money0(t.loansReleased)), kpi('Expenses & advances', money0(t.expenses + t.advances)), kpi('Cash on hand', money0(t.cashOnHand), '', 'hero')),
    h('div', { class: 'card', style: { marginTop: '16px' } },
      h('div', { class: 'card-head' }, select({ value: v.type, onchange: (e) => { v.type = e.target.value; render(); }, style: { maxWidth: '220px' } }, types.map((x) => [x, x === 'all' ? 'All transactions' : x])), h('span', { class: 'muted small' }, `${list.length} entries`)),
      txTable(list)),
  ];
}

function entryForm(existing) {
  const kind = select({ value: existing?.kind || 'expense' }, [['expense', 'Expense (money out)'], ['income', 'Other income (money in)'], ['advance', 'Advance to a member (deducted at payout)']]);
  const who = select({ value: existing?.member_id || '' }, [['', '— choose member —'], ...S.data.members.map((m) => [m.id, m.full_name])]);
  const whoField = field('Member', who);
  const amt = input({ type: 'number', step: '0.01', min: '0.01', value: existing?.amount || '' });
  const date = input({ type: 'date', value: existing?.entry_date || S.today });
  const desc = input({ value: existing?.description || '', placeholder: 'e.g. Bank transfer fee' });
  const sync = () => whoField.classList.toggle('hidden', kind.value !== 'advance'); kind.addEventListener('change', sync); sync();
  const actions = [{ label: 'Cancel' }, { label: 'Save', primary: true, onClick: async (close) => {
    if (!(Number(amt.value) > 0)) throw new Error('Enter an amount.');
    if (!desc.value.trim()) throw new Error('Add a short description.');
    if (kind.value === 'advance' && !who.value) throw new Error('Choose the member receiving the advance.');
    const row = { kind: kind.value, amount: round2(Number(amt.value)), entry_date: date.value, description: desc.value.trim(), member_id: kind.value === 'advance' ? who.value : null };
    if (existing) await api.update('fund_entries', existing.id, row); else await api.insert('fund_entries', row);
    close(); toast('Saved'); await reload();
  } }];
  if (existing) actions.unshift({ label: 'Delete', danger: true, onClick: async (close) => { if (!await confirmDlg('Delete entry?', `${existing.description} · ${money(existing.amount)}`)) return; await api.remove('fund_entries', existing.id); close(); toast('Deleted'); await reload(); } });
  modal({ title: existing ? 'Edit entry' : 'Other entry', body: h('div', { class: 'form-grid' }, h('div', { class: 'full' }, field('Type', kind)), h('div', { class: 'full' }, whoField), field('Amount (₱)', amt), field('Date', date), h('div', { class: 'full' }, field('Description', desc))), actions });
}

// ---------------------------------------------------------------------
// ADMIN · Year-end payout
// ---------------------------------------------------------------------
function viewYearEnd() {
  const { totals: t, payouts } = S.sum;
  const s = S.data.settings;
  const sumF = (k) => round2(payouts.reduce((a, p) => a + p[k], 0));
  const exportRows = payouts.map((p) => ({ member: p.member.full_name, heads: p.heads, contributions: p.contributions, overpaid: p.extra, interest_gain: p.interestGain, comaker_share: p.comaker, loan_balance_deducted: p.loanBalance, advances_deducted: p.advances, final_payout: p.final }));
  return [
    pageHead(`As of ${fdate(S.today)} · projected`, 'Year-end payout',
      h('button', { class: 'btn', onclick: () => window.print() }, 'Print'),
      h('button', { class: 'btn primary', onclick: () => downloadFile(`sinking-fund-payout-${S.today}.csv`, toCSV(exportRows), 'text/csv') }, 'Export CSV')),
    h('div', { class: 'grid cols-2' },
      h('div', { class: 'card' }, h('h3', {}, 'How the interest is shared'),
        h('dl', { class: 'kv' },
          h('dt', {}, 'Loan interest collected'), h('dd', {}, money(t.loanInterest)),
          h('dt', {}, '+ Loan late penalties'), h('dd', {}, money(t.loanPenalties)),
          h('dt', {}, '− Co-maker shares'), h('dd', {}, money(t.comakerShares)),
          h('dt', {}, '+ Contribution penalties'), h('dd', {}, money(t.contribPenalties)),
          h('dt', {}, '+ Other income − expenses'), h('dd', {}, money(t.otherIncome - t.expenses)),
          h('dt', { class: 'total' }, 'Total shareable interest'), h('dd', { class: 'total' }, money(t.shareable)),
          h('dt', {}, `− Treasurer fee (${pct(s.treasurer_fee_rate)})`), h('dd', {}, money(t.treasurerFee)),
          h('dt', { class: 'total' }, 'Net to distribute'), h('dd', { class: 'total' }, money(t.netShareable)),
          h('dt', {}, `÷ ${t.heads} heads (₱1,000/month = 1 head)`), h('dd', {}, ''),
          h('dt', { class: 'total' }, 'Interest per head'), h('dd', { class: 'total serif', style: { fontSize: '20px' } }, money(t.perHead)))),
      h('div', { class: 'grid', style: { alignContent: 'start' } },
        kpi('Total final payout', money0(sumF('final')), `${payouts.length} members`, 'hero'),
        kpi('Still owed on loans', money0(t.receivable), 'Member balances are deducted below; outsider balances stay with the fund'),
        kpi('Unpaid contributions', money0(t.contribOutstanding), 'Collect before closing the cycle'))),
    h('div', { class: 'card', style: { marginTop: '16px' } }, h('div', { class: 'table-wrap' }, h('table', {},
      h('thead', {}, h('tr', {}, h('th', {}, 'Member'), h('th', { class: 'num' }, 'Heads'), h('th', { class: 'num' }, 'Contributions'), h('th', { class: 'num' }, 'Interest gain'), h('th', { class: 'num hide-sm' }, 'Co-maker'), h('th', { class: 'num hide-sm' }, 'Less loans'), h('th', { class: 'num hide-sm' }, 'Less advances'), h('th', { class: 'num' }, 'Final'))),
      h('tbody', {}, payouts.map((p) => h('tr', { class: 'click', onclick: () => memberDetail(p.member.id) },
        h('td', { class: 'cell-main' }, p.member.full_name), h('td', { class: 'num' }, p.heads), h('td', { class: 'num' }, money(p.contributions + p.extra)),
        h('td', { class: 'num' }, money(p.interestGain)), h('td', { class: 'num hide-sm' }, p.comaker ? money(p.comaker) : '—'),
        h('td', { class: 'num hide-sm' }, p.loanBalance ? '− ' + money(p.loanBalance) : '—'), h('td', { class: 'num hide-sm' }, p.advances ? '− ' + money(p.advances) : '—'),
        h('td', { class: 'num', style: { fontWeight: 650 } }, money(p.final))))),
      h('tfoot', {}, h('tr', {}, h('td', {}, 'Total'), h('td', { class: 'num' }, t.heads), h('td', { class: 'num' }, money(sumF('contributions') + sumF('extra'))), h('td', { class: 'num' }, money(sumF('interestGain'))),
        h('td', { class: 'num hide-sm' }, money(sumF('comaker'))), h('td', { class: 'num hide-sm' }, '− ' + money(sumF('loanBalance'))), h('td', { class: 'num hide-sm' }, '− ' + money(sumF('advances'))), h('td', { class: 'num' }, money(sumF('final')))))))),
    h('p', { class: 'hint', style: { marginTop: '12px' } }, `Treasurer fee of ${money(t.treasurerFee)} is paid separately to the treasurer. Figures update automatically as payments are recorded.`),
  ];
}

// ---------------------------------------------------------------------
// ADMIN · Settings
// ---------------------------------------------------------------------
function viewSettings() {
  const s = S.data.settings;
  const pctIn = (v) => input({ type: 'number', step: '0.01', min: '0', max: '100', value: +(Number(v) * 100).toFixed(4) });
  const f = {
    fund_name: input({ value: s.fund_name }), cycle_start: input({ type: 'date', value: s.cycle_start }),
    payday_count: input({ type: 'number', min: '1', max: '48', value: s.payday_count }),
    member_rate: pctIn(s.member_rate), nonmember_rate: pctIn(s.nonmember_rate), contribution_penalty_rate: pctIn(s.contribution_penalty_rate),
    comaker_share_rate: pctIn(s.comaker_share_rate), treasurer_fee_rate: pctIn(s.treasurer_fee_rate),
    grace_days_10: input({ type: 'number', min: '0', max: '14', value: s.grace_days_10 }),
    grace_days_25: input({ type: 'number', min: '0', max: '14', value: s.grace_days_25 }),
  };
  const audit = h('div', { class: 'muted small' }, 'Loading…');
  api.audit(60).then((rows) => audit.replaceChildren(rows.length ? h('div', { class: 'table-wrap' }, h('table', {}, h('tbody', {}, rows.map((r) => h('tr', {},
    h('td', { class: 'small' }, new Date(r.at).toLocaleString()), h('td', { class: 'small' }, r.action), h('td', { class: 'small' }, r.table_name.replace(/_/g, ' ')),
    h('td', { class: 'small muted' }, describeAudit(r))))))) : 'No changes yet.')).catch((e) => { audit.textContent = e.message; });
  const theme = (() => { try { return localStorage.getItem('sf-theme') || 'auto'; } catch { return 'auto'; } })();
  return [
    pageHead('Administration', 'Settings'),
    h('div', { class: 'grid cols-2e' },
      h('div', { class: 'card' }, h('h3', {}, 'Rules'), h('div', { class: 'form-grid' },
        h('div', { class: 'full' }, field('Fund name', f.fund_name)),
        field('Member interest (% per month)', f.member_rate), field('Non-member interest (% per month)', f.nonmember_rate),
        field('Late contribution charge (%)', f.contribution_penalty_rate), field('Co-maker share of interest (%)', f.comaker_share_rate),
        field('Treasurer fee (%)', f.treasurer_fee_rate), field('First payday', f.cycle_start), field('Number of paydays', f.payday_count),
        field('Grace days · 10th payday', f.grace_days_10, `Late from the ${10 + Number(s.grace_days_10) + 1}th`),
        field('Grace days · 25th payday', f.grace_days_25, Number(s.grace_days_25) ? `Late ${Number(s.grace_days_25) + 1} days after the 25th` : 'Late from the 26th'),
        h('p', { class: 'hint full', style: { margin: 0 } }, 'Applies to contributions and loan payments. Loan late charges use the loan\'s own rate (3% member / 5% non-member) per missed payday.')),
        h('p', { class: 'hint' }, 'Changing rates affects new loans only — existing loans keep the rate they were recorded with.'),
        h('div', { class: 'row', style: { marginTop: '12px' } }, h('div', { class: 'spacer' }), h('button', { class: 'btn primary', onclick: async () => {
          const P = (e) => round2(Number(e.value)) / 100;
          await api.updateSettings({ fund_name: f.fund_name.value.trim() || '2027 Sinking Fund', cycle_start: f.cycle_start.value, payday_count: Number(f.payday_count.value),
            member_rate: P(f.member_rate), nonmember_rate: P(f.nonmember_rate), contribution_penalty_rate: P(f.contribution_penalty_rate),
            comaker_share_rate: P(f.comaker_share_rate), treasurer_fee_rate: P(f.treasurer_fee_rate), grace_days_10: Number(f.grace_days_10.value) || 0, grace_days_25: Number(f.grace_days_25.value) || 0 });
          toast('Settings saved'); await reload();
        } }, 'Save settings'))),
      h('div', { class: 'stack' },
        h('div', { class: 'card' }, h('h3', {}, 'Backup'), h('p', { class: 'small muted', style: { marginTop: 0 } }, 'Download a complete copy of every record. Keep one after each payday.'),
          h('div', { class: 'row' }, h('button', { class: 'btn primary', onclick: backupJSON }, 'Download full backup'), h('button', { class: 'btn', onclick: backupCSV }, 'CSV files'))),
        h('div', { class: 'card' }, h('h3', {}, 'Appearance'), seg([['auto', 'System'], ['light', 'Light'], ['dark', 'Dark']], theme, (k) => { try { localStorage.setItem('sf-theme', k); } catch { /* ignore */ } applyTheme(); render(); })),
        h('div', { class: 'card' }, h('h3', {}, 'Recent changes (audit log)'), audit))),
  ];
}
function describeAudit(r) {
  const row = r.new_row || r.old_row || {};
  const who = row.full_name || row.borrower_name || (row.member_id && memberById(row.member_id)?.full_name) || row.description || '';
  const amt = row.amount ?? row.principal;
  return [who, amt != null ? money(amt) : ''].filter(Boolean).join(' · ');
}
function backupJSON() {
  const { profiles, ...rest } = S.data;
  downloadFile(`sinking-fund-backup-${S.today}.json`, JSON.stringify({ exported_at: new Date().toISOString(), ...rest, logins: profiles.map(({ username, role, member_id }) => ({ username, role, member_id })) }, null, 2), 'application/json');
}
function backupCSV() {
  for (const [k, rows] of Object.entries({ members: S.data.members, contributions: S.data.contributions, loans: S.data.loans, loan_payments: S.data.loanPayments, other_entries: S.data.entries }))
    if (rows.length) downloadFile(`sinking-fund-${k}-${S.today}.csv`, toCSV(rows), 'text/csv');
}
function applyTheme() {
  let t = 'auto'; try { t = localStorage.getItem('sf-theme') || 'auto'; } catch { /* ignore */ }
  if (t === 'auto') document.documentElement.removeAttribute('data-theme'); else document.documentElement.setAttribute('data-theme', t);
}

// ---------------------------------------------------------------------
// MEMBER · My Contributions
// ---------------------------------------------------------------------
function viewMyContributions() {
  const { member, settings: s, contributions, advances } = S.data;
  if (!member) return h('div', { class: 'empty' }, 'Your login is not linked to a member record yet.');
  const st = contributionStatus(member, contributions, s, S.today);
  const next = st.rows.find((r) => r.payday >= S.today && r.paid < r.owed - 0.005);
  return [
    pageHead(`Hello, ${member.full_name.split(' ')[0]}`, 'My Contributions'),
    h('div', { class: 'grid kpis' },
      kpi('Total contributed', money(st.basePaid), `${money0(member.monthly_contribution)} per month`, 'hero'),
      kpi('Outstanding', money(st.outstanding), st.outstanding ? 'Includes late charges' : 'You are up to date'),
      kpi('Left for the year', money(st.remainingForYear), `Target ${money0(st.yearTarget)}`),
      kpi('Next payday', next ? fshort(next.payday) : '—', next ? money(next.owed - next.paid) : 'All paid')),
    advances?.length ? h('div', { class: 'card', style: { marginTop: '16px' } }, h('h3', {}, 'Advances received'), h('p', { style: { margin: 0 } }, advances.map((a) => `${fdate(a.entry_date)} · ${money(a.amount)}`).join(' · ')), h('p', { class: 'hint' }, 'Advances are deducted from your year-end payout.')) : null,
    h('div', { class: 'card', style: { marginTop: '16px' } }, h('div', { class: 'card-head' }, h('h2', {}, 'Payment history'), h('span', { class: 'muted small' }, `Late payments add ${pct(s.contribution_penalty_rate)} (${money(st.penaltyEach)})`)),
      h('div', { class: 'table-wrap' }, h('table', {},
        h('thead', {}, h('tr', {}, h('th', {}, 'Payday'), h('th', { class: 'num' }, 'Due'), h('th', { class: 'num' }, 'Paid'), h('th', { class: 'hide-sm' }, 'Paid on'), h('th', {}, 'Status'))),
        h('tbody', {}, st.rows.map((r) => h('tr', {},
          h('td', {}, fdate(r.payday)), h('td', { class: 'num' }, money(r.owed), r.penalty ? h('div', { class: 'cell-sub' }, `incl. ${money(r.penalty)} late`) : null),
          h('td', { class: 'num' }, r.paid ? money(r.paid) : '—'), h('td', { class: 'hide-sm' }, r.paidOn ? fdate(r.paidOn) : '—'), h('td', {}, cBadge(r.state))))),
        h('tfoot', {}, h('tr', {}, h('td', {}, 'Total'), h('td', {}), h('td', { class: 'num' }, money(st.totalPaid)), h('td', { class: 'hide-sm' }), h('td', {})))))),
  ];
}

// ---------------------------------------------------------------------
// MEMBER · My Loans
// ---------------------------------------------------------------------
function viewMyLoans() {
  const { settings: s, loans, loanPayments, comakerLoans } = S.data;
  const byLoan = groupBy(loanPayments, 'loan_id');
  const mine = loans.map((l) => ({ loan: l, st: loanStatus(l, byLoan[l.id] || [], s, S.today) })).sort((a, b) => (a.st.settled - b.st.settled) || b.loan.loan_date.localeCompare(a.loan.loan_date));
  const co = (comakerLoans || []).map((l) => ({ loan: l, st: loanStatus({ ...l, comaker_member_id: 'me' }, l.payments, s, S.today) }));
  const open = mine.filter((r) => !r.st.settled);
  const totalBal = round2(open.reduce((a, r) => a + r.st.balance, 0));
  const nextDue = open.map((r) => r.st.nextDue).filter((x) => x && x.amount > 0).sort((a, b) => a.payday.localeCompare(b.payday))[0];

  const card = ({ loan, st }, comaker = false) => h('div', { class: 'card loan-card' },
    h('div', { class: 'row' }, comaker ? h('span', { class: 'cell-main' }, `You co-made for ${loan.borrower_label}`) : h('span', { class: 'muted small' }, `Released ${fdate(loan.loan_date)}`), h('div', { class: 'spacer' }),
      comaker ? null : rateBadge(loan), loanBadge(st)),
    h('div', { class: 'row', style: { alignItems: 'baseline', marginTop: '10px' } }, h('span', { class: 'amount' }, money(st.balance)), h('span', { class: 'muted' }, 'remaining')),
    h('div', { class: 'progress' + (st.status === 'overdue' ? ' danger' : ''), style: { marginTop: '12px' } }, h('i', { style: { width: `${Math.min(100, st.totalPaid / (st.totalDue || 1) * 100)}%` } })),
    h('div', { class: 'facts' },
      h('div', {}, h('span', {}, 'Borrowed'), h('b', {}, money(loan.principal))),
      h('div', {}, h('span', {}, `Interest (${pct(loan.interest_rate)} × ${loan.months} mo)`), h('b', {}, money(st.interest))),
      h('div', {}, h('span', {}, 'Paid so far'), h('b', {}, money(st.totalPaid))),
      h('div', {}, h('span', {}, st.settled ? 'Final due' : 'Next due'), h('b', {}, st.settled ? fdate(st.finalDue) : st.nextDue ? `${fshort(st.nextDue.payday)} · ${money(st.nextDue.amount)}` : '—'))),
    comaker && st.comakerShareProjected ? h('p', { class: 'small', style: { marginTop: 0 } }, `Your co-maker share: ${money(st.comakerShare)} earned (${money(st.comakerShareProjected)} when fully paid).`) : null,
    comaker ? h('p', { class: 'hint', style: { marginTop: 0 } }, 'As co-maker you guarantee this loan if the borrower cannot pay.') : null,
    h('details', { class: 'more' }, h('summary', {}, 'Schedule & payments'),
      h('div', { class: 'grid cols-2e' },
        h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Due'), h('th', { class: 'num' }, 'Amount'), h('th', {}, ''))), h('tbody', {}, st.schedule.map((x) => h('tr', {}, h('td', {}, fdate(x.due)), h('td', { class: 'num' }, money(x.amount)),
          h('td', { class: 'num' }, x.state === 'paid' ? badge('Paid', 'ok') : x.state === 'late' ? badge('Late', 'danger') : x.state === 'partial' ? badge('Partial', 'warn') : badge('Upcoming')))))),
        h('div', {},
          h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Paid on'), h('th', { class: 'num' }, 'Amount'))), h('tbody', {}, (comaker ? loan.payments : byLoan[loan.id] || []).map((p) => h('tr', {}, h('td', {}, fdate(p.paid_on)), h('td', { class: 'num' }, money(p.amount)))))),
          st.penalties ? h('p', { class: 'small', style: { color: 'var(--danger)' } }, `Late charges: ${money(st.penalties)} (${st.penaltyEvents.length} × ${money(st.penaltyEach)})`) : null))));

  return [
    pageHead('Borrowing', 'My Loans'),
    h('div', { class: 'grid kpis' },
      kpi('Total remaining', money(totalBal), `${open.length} open loan${open.length === 1 ? '' : 's'}`, 'hero'),
      kpi('Next payment', nextDue ? money(nextDue.amount) : '—', nextDue ? `Due ${fdate(nextDue.payday)}` : 'Nothing due'),
      kpi('Interest rate', pct(s.member_rate), 'per month for members'),
      kpi('Co-maker for', String(co.length), co.length ? 'loan(s) you guarantee' : 'No obligations')),
    mine.length ? h('div', { class: 'stack', style: { marginTop: '16px' } }, mine.map((r) => card(r)))
      : h('div', { class: 'card', style: { marginTop: '16px' } }, h('div', { class: 'empty' }, h('div', { class: 'serif' }, 'No loans'), 'You have no loans this cycle.')),
    co.length ? [h('h2', { style: { margin: '32px 0 14px' } }, 'Co-maker obligations'), h('div', { class: 'stack' }, co.map((r) => card(r, true)))] : null,
  ];
}

// ---------------------------------------------------------------------
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
boot();
