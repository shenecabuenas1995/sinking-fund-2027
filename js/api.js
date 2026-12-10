// Data layer. Talks to Supabase; falls back to an in-browser DEMO store
// when config.js has no project URL (for previewing the design only).
import { CONFIG } from './config.js';
import { nameKey, paydaySeries, paydayAfter } from './engine.js';

const DOMAIN = 'sinkingfund.local';
export const DEMO = !CONFIG.SUPABASE_URL;
const toEmail = (u) => `${String(u).trim().toLowerCase()}@${DOMAIN}`;

// ---------------------------------------------------------------------
// Supabase implementation
// ---------------------------------------------------------------------
function supabaseApi() {
  const sb = window.supabase.createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, storageKey: 'sf2027-auth' },
  });
  const must = ({ data, error }) => { if (error) throw new Error(error.message); return data; };
  const all = async (q) => must(await q);

  async function fn(action, payload = {}) {
    const { data, error } = await sb.functions.invoke('manage-members', { body: { action, ...payload } });
    if (error) {
      let msg = error.message;
      try { msg = (await error.context.json()).error || msg; } catch { /* keep */ }
      throw new Error(msg);
    }
    if (data?.error) throw new Error(data.error);
    return data;
  }

  return {
    async session() {
      const { data } = await sb.auth.getSession();
      if (!data.session) return null;
      const profile = await all(sb.from('profiles').select('*').eq('user_id', data.session.user.id).maybeSingle());
      return profile ? { user: data.session.user, profile } : null;
    },
    async signIn(username, password) {
      const { error } = await sb.auth.signInWithPassword({ email: toEmail(username), password });
      if (error) throw new Error(/invalid/i.test(error.message) ? 'Incorrect username or password.' : error.message);
      const s = await this.session();
      if (!s) { await sb.auth.signOut(); throw new Error('This login is not linked to the fund. Ask the administrator.'); }
      return s;
    },
    signOut: () => sb.auth.signOut(),
    async changePassword(password) {
      must(await sb.auth.updateUser({ password }));
      must(await sb.rpc('password_changed'));
    },
    needsAdmin: async () => (await fn('bootstrap_status')).needsAdmin,
    bootstrapAdmin: (username, password) => fn('bootstrap_admin', { username, password }),

    async loadAdmin() {
      const [settings, members, contributions, loans, loanPayments, entries, profiles, invites, tempPasswords] = await Promise.all([
        all(sb.from('settings').select('*').single()),
        all(sb.from('members').select('*').order('full_name')),
        all(sb.from('contribution_payments').select('*').order('paid_on')),
        all(sb.from('loans').select('*').order('loan_date')),
        all(sb.from('loan_payments').select('*').order('paid_on')),
        all(sb.from('fund_entries').select('*').order('entry_date')),
        all(sb.from('profiles').select('*')),
        all(sb.from('invites').select('*')),
        all(sb.from('temp_passwords').select('*')),
      ]);
      return { settings, members, contributions, loans, loanPayments, entries, profiles, invites, tempPasswords };
    },
    async loadMember() {
      const [settings, members, contributions, loans, loanPayments, comaker, entries] = await Promise.all([
        all(sb.from('settings').select('*').single()),
        all(sb.from('members').select('*')),
        all(sb.from('contribution_payments').select('*').order('paid_on')),
        all(sb.from('loans').select('*').order('loan_date')),
        all(sb.from('loan_payments').select('*').order('paid_on')),
        all(sb.rpc('my_comaker_loans')),
        all(sb.from('fund_entries').select('*')),
      ]);
      return { settings, member: members[0], contributions, loans, loanPayments, comakerLoans: comaker || [], advances: entries };
    },
    audit: (limit = 100) => all(sb.from('audit_log').select('*').order('at', { ascending: false }).limit(limit)),

    insert: (table, rows) => all(sb.from(table).insert(rows).select()),
    update: (table, id, patch) => all(sb.from(table).update(patch).eq('id', id).select()),
    remove: (table, id) => all(sb.from(table).delete().eq('id', id)),
    updateSettings: (patch) => all(sb.from('settings').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', 1).select()),

    createLogin: (member_id, username, password) => fn('create', { member_id, username, password }),
    resetPassword: async (user_id) => (await fn('reset_password', { user_id })).password,
    createReady: async (count) => (await fn('create_ready', { count })).made,
    giveLogin: (member_id) => fn('give_login', { member_id }),
    deleteLogin: (user_id) => fn('delete', { user_id }),
    createInvite: (member_id) => fn('invite', { member_id }),
    cancelInvite: async (member_id) => must(await sb.from('invites').delete().eq('member_id', member_id)),
    inviteInfo: (code) => fn('invite_info', { code }),
    async claimInvite(code, username, password) {
      await sb.auth.signOut();
      const r = await fn('claim_invite', { code, username, password });
      return this.signIn(r.username, password);
    },
  };
}

// ---------------------------------------------------------------------
// Demo implementation (local only — nothing leaves the browser)
// ---------------------------------------------------------------------
function demoApi() {
  const KEY = 'sf2027-demo';
  const uid = () => crypto.randomUUID();
  const demoTemp = () => { const r = (s) => s[Math.floor(Math.random() * s.length)]; return Array.from({ length: 4 }, () => r('bdfghklmnprstvz') + r('aeiou')).join('') + (10 + Math.floor(Math.random() * 90)); };
  const today = new Date().toISOString().slice(0, 10);
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } };
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch { /* ignore */ } };
  let db = load() || seed();
  db.invites ||= [];
  db.tempPasswords ||= [];
  let current = null;
  try { current = JSON.parse(sessionStorage.getItem(KEY + '-who')); } catch { /* none */ }

  function seed() {
    const settings = {
      id: 1, fund_name: '2027 Sinking Fund', cycle_start: '2026-12-10', payday_count: 24,
      member_rate: 0.03, nonmember_rate: 0.05, contribution_penalty_rate: 0.03, comaker_share_rate: 0.15,
      treasurer_fee_rate: 0.05, grace_days_10: 5, grace_days_25: 0,
      max_loan_table: [{ per_payday: 500, max: 9900 }, { per_payday: 1000, max: 19800 }, { per_payday: 1500, max: 29700 }, { per_payday: 2000, max: 39600 }],
    };
    const names = [['Andrea Santos', 4000], ['Ben Reyes', 2000], ['Carla Mendoza', 4000], ['Dan Villanueva', 1000],
      ['Ella Garcia', 2000], ['Felix Ramos', 3000], ['Gina Cruz', 4000], ['Hugo Bautista', 2000]];
    const members = names.map(([full_name, monthly_contribution]) => ({ id: uid(), full_name, monthly_contribution, active: true, notes: null }));
    const contributions = [];
    const days = paydaySeries(settings.cycle_start, 24).filter((d) => d <= today);
    members.forEach((m, i) => days.forEach((d, j) => {
      if (i === 3 && j === days.length - 1) return; // one missed
      const late = i === 1 && j === 0;
      contributions.push({ id: uid(), member_id: m.id, payday: d, amount: m.monthly_contribution / 2 * (late ? 1.03 : 1), paid_on: late ? paydayAfter(d) : d });
    }));
    const loans = [];
    const mk = (borrower, principal, months, loan_date, comaker) => {
      const bm = members.find((m) => nameKey(m.full_name) === nameKey(borrower));
      const cm = comaker ? members.find((m) => nameKey(m.full_name) === nameKey(comaker)) : null;
      const l = { id: uid(), loan_date, borrower_name: borrower, borrower_member_id: bm?.id ?? null, borrower_is_member: !!bm,
        interest_rate: bm ? settings.member_rate : settings.nonmember_rate, principal, months,
        comaker_name: comaker || null, comaker_member_id: cm?.id ?? null, comaker_is_member: !!cm, notes: null };
      loans.push(l); return l;
    };
    const l1 = mk('Carla Mendoza', 10000, 2, '2026-12-01');
    const l2 = mk('Ramil Torres', 5000, 3, '2026-12-03', 'Andrea Santos');
    mk('Ben Reyes', 3000, 1, '2026-12-08');
    const loanPayments = [
      { id: uid(), loan_id: l1.id, paid_on: '2026-12-10', amount: 2650 },
      { id: uid(), loan_id: l2.id, paid_on: '2026-12-10', amount: 958.33 },
    ];
    const entries = [{ id: uid(), entry_date: '2026-12-05', kind: 'expense', amount: 150, description: 'Bank transfer fees', member_id: null }];
    const profiles = [{ user_id: 'demo-admin', username: 'admin', role: 'admin', member_id: null },
      { user_id: 'demo-carla', username: 'carla', role: 'member', member_id: members[2].id }];
    return { settings, members, contributions, loans, loanPayments, entries, profiles, invites: [], tempPasswords: [], audit: [] };
  }

  const tableKey = { members: 'members', contribution_payments: 'contributions', loans: 'loans', loan_payments: 'loanPayments', fund_entries: 'entries' };
  const clone = (x) => JSON.parse(JSON.stringify(x));
  function applyLoanRules(row, old) {
    row.borrower_name = String(row.borrower_name).trim().replace(/\s+/g, ' ');
    row.comaker_name = row.comaker_name ? String(row.comaker_name).trim().replace(/\s+/g, ' ') : null;
    if (!old || nameKey(old.borrower_name) !== nameKey(row.borrower_name)) {
      const m = db.members.find((x) => nameKey(x.full_name) === nameKey(row.borrower_name));
      row.borrower_member_id = m?.id ?? null; row.borrower_is_member = !!m;
      row.interest_rate = m ? db.settings.member_rate : db.settings.nonmember_rate;
    } else Object.assign(row, { borrower_member_id: old.borrower_member_id, borrower_is_member: old.borrower_is_member, interest_rate: old.interest_rate });
    const c = row.comaker_name ? db.members.find((x) => nameKey(x.full_name) === nameKey(row.comaker_name)) : null;
    row.comaker_member_id = c?.id ?? null; row.comaker_is_member = !!c;
    return row;
  }
  const log = (table_name, action, old_row, new_row) => {
    db.audit.unshift({ id: db.audit.length + 1, at: new Date().toISOString(), actor: current?.user_id, table_name, action, old_row, new_row });
  };

  return {
    async session() {
      if (!current) return null;
      const profile = db.profiles.find((p) => p.user_id === current.user_id);
      return profile ? { user: { id: profile.user_id }, profile } : null;
    },
    async signIn(username, password) {
      const p = db.profiles.find((x) => x.username === String(username).toLowerCase().trim());
      if (!p || password !== (p.password || 'demo1234')) throw new Error('Incorrect username or password. (Demo: admin or carla / demo1234)');
      current = { user_id: p.user_id };
      try { sessionStorage.setItem(KEY + '-who', JSON.stringify(current)); } catch { /* ignore */ }
      return this.session();
    },
    async signOut() { current = null; try { sessionStorage.removeItem(KEY + '-who'); } catch { /* ignore */ } },
    async changePassword(password) {
      const p = db.profiles.find((x) => x.user_id === current.user_id);
      p.password = password; p.must_change_password = false;
      db.tempPasswords = db.tempPasswords.filter((x) => x.user_id !== p.user_id); save();
    },
    async needsAdmin() { return false; },
    async bootstrapAdmin() { throw new Error('Not available in demo'); },
    async loadAdmin() { return clone({ ...db, audit: undefined }); },
    async loadMember() {
      const me = db.profiles.find((p) => p.user_id === current.user_id);
      const mid = me.member_id;
      const loans = db.loans.filter((l) => l.borrower_member_id === mid);
      const ids = new Set(loans.map((l) => l.id));
      const comakerLoans = db.loans.filter((l) => l.comaker_member_id === mid).map((l) => ({
        id: l.id, loan_date: l.loan_date, borrower_label: l.borrower_is_member ? 'A fellow member' : l.borrower_name,
        borrower_is_member: l.borrower_is_member, interest_rate: l.interest_rate, principal: l.principal, months: l.months,
        payments: db.loanPayments.filter((p) => p.loan_id === l.id).map(({ paid_on, amount }) => ({ paid_on, amount })),
      }));
      return clone({
        settings: db.settings, member: db.members.find((m) => m.id === mid),
        contributions: db.contributions.filter((c) => c.member_id === mid), loans,
        loanPayments: db.loanPayments.filter((p) => ids.has(p.loan_id)), comakerLoans,
        advances: db.entries.filter((e) => e.kind === 'advance' && e.member_id === mid),
      });
    },
    async audit() { return clone(db.audit.slice(0, 100)); },
    async insert(table, rows) {
      const list = (Array.isArray(rows) ? rows : [rows]).map((r) => {
        const row = { id: uid(), ...clone(r) };
        if (table === 'loans') applyLoanRules(row, null);
        if (table === 'members' && db.members.some((m) => nameKey(m.full_name) === nameKey(row.full_name))) throw new Error('A member with that name already exists.');
        return row;
      });
      db[tableKey[table]].push(...list); list.forEach((r) => log(table, 'INSERT', null, r)); save(); return clone(list);
    },
    async update(table, id, patch) {
      const arr = db[tableKey[table]]; const i = arr.findIndex((r) => r.id === id);
      const old = clone(arr[i]); let row = { ...arr[i], ...clone(patch) };
      if (table === 'loans') row = applyLoanRules(row, old);
      arr[i] = row; log(table, 'UPDATE', old, row); save(); return [clone(row)];
    },
    async remove(table, id) {
      const k = tableKey[table]; const old = db[k].find((r) => r.id === id);
      if (table === 'loans') db.loanPayments = db.loanPayments.filter((p) => p.loan_id !== id);
      db[k] = db[k].filter((r) => r.id !== id); log(table, 'DELETE', old, null); save();
    },
    async updateSettings(patch) { const old = clone(db.settings); Object.assign(db.settings, patch); log('settings', 'UPDATE', old, db.settings); save(); },
    async createLogin(member_id, username, password) {
      if (db.profiles.some((p) => p.username === username)) throw new Error('That username is taken.');
      if (db.profiles.some((p) => p.member_id === member_id)) throw new Error('This member already has a login.');
      if (password.length < 8) throw new Error('Password must be 8–72 characters.');
      db.profiles.push({ user_id: uid(), username, role: 'member', member_id }); save();
    },
    async resetPassword(user_id) {
      const password = demoTemp(); const p = db.profiles.find((x) => x.user_id === user_id);
      p.password = password; p.must_change_password = true;
      db.tempPasswords = db.tempPasswords.filter((x) => x.user_id !== user_id).concat({ user_id, password }); save();
      return password;
    },
    async createReady(count) {
      const made = [];
      for (let i = 1; made.length < count && i < 1000; i++) {
        const username = 'member' + String(i).padStart(2, '0');
        if (db.profiles.some((p) => p.username === username)) continue;
        const user_id = uid(); const password = demoTemp();
        db.profiles.push({ user_id, username, role: 'member', member_id: null, must_change_password: true, password });
        db.tempPasswords.push({ user_id, password }); made.push({ user_id, username, password });
      }
      save(); return made;
    },
    async giveLogin(member_id) {
      if (db.profiles.some((p) => p.member_id === member_id)) throw new Error('This member already has a login.');
      let p = db.profiles.filter((x) => x.role === 'member' && !x.member_id).sort((a, b) => a.username.localeCompare(b.username))[0];
      if (!p) { await this.createReady(1); p = db.profiles.find((x) => x.role === 'member' && !x.member_id); }
      p.member_id = member_id; db.invites = db.invites.filter((i) => i.member_id !== member_id);
      let tp = db.tempPasswords.find((x) => x.user_id === p.user_id);
      save();
      return { username: p.username, password: tp ? tp.password : await this.resetPassword(p.user_id) };
    },
    async deleteLogin(user_id) { db.profiles = db.profiles.filter((p) => p.user_id !== user_id); save(); },
    async createInvite(member_id) {
      if (db.profiles.some((p) => p.member_id === member_id)) throw new Error('This member already has a login.');
      const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
      const code = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => A[b % A.length]).join('');
      const expires_at = new Date(Date.now() + 14 * 864e5).toISOString();
      db.invites = db.invites.filter((i) => i.member_id !== member_id).concat({ code, member_id, expires_at });
      save(); return { code, expires_at };
    },
    async cancelInvite(member_id) { db.invites = db.invites.filter((i) => i.member_id !== member_id); save(); },
    async inviteInfo(code) {
      const inv = db.invites.find((i) => i.code === String(code).toUpperCase());
      if (!inv || new Date(inv.expires_at) < new Date()) throw new Error('This invite link is no longer valid. Please ask the administrator for a new one.');
      const full = db.members.find((m) => m.id === inv.member_id)?.full_name || '';
      const parts = full.toLowerCase().split(/\s+/);
      return { first_name: full.split(/\s+/)[0], suggested: parts[0] + (parts.length > 1 ? '.' + parts[parts.length - 1][0] : '') };
    },
    async claimInvite(code, username, password) {
      await this.inviteInfo(code);
      const inv = db.invites.find((i) => i.code === String(code).toUpperCase());
      const u = String(username).toLowerCase().trim();
      if (!/^[a-z0-9._-]{3,32}$/.test(u)) throw new Error('Username: 3–32 letters or numbers (dot, dash and underscore allowed, no spaces).');
      if (password.length < 8) throw new Error('Password must be at least 8 characters.');
      if (db.profiles.some((p) => p.username === u)) throw new Error('That username is taken. Please choose another.');
      const user_id = uid();
      db.profiles.push({ user_id, username: u, role: 'member', member_id: inv.member_id, password });
      db.invites = db.invites.filter((i) => i !== inv); save();
      current = { user_id };
      try { sessionStorage.setItem(KEY + '-who', JSON.stringify(current)); } catch { /* ignore */ }
      return this.session();
    },
    resetDemo() { db = seed(); save(); },
  };
}

export const api = DEMO ? demoApi() : supabaseApi();
