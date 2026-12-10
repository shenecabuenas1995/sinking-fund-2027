// =====================================================================
// Sinking Fund calculation engine — pure functions, no I/O.
// Rules reverse-engineered from the 2026 Excel files and confirmed by Shene:
//   Loan total     = principal × monthly rate × months + principal
//   Rate           = 3% if borrower is on the member list, else 5%
//   Installment    = total ÷ (months × 2), due every payday (10th & 25th)
//                    starting with the first payday AFTER the loan date
//   Late penalty   = rate × installment, for every payday whose deadline
//                    passes while the borrower is behind schedule
//   Contribution   = monthly ÷ 2 per payday; late → 3% of that amount
//   Co-maker share = 15% of the interest collected on a NON-member loan
//   Year-end       = (loan interest + penalties − co-maker shares
//                     + contribution penalties + other income − expenses)
//                    − 5% treasurer fee, divided per head
//                    (₱1,000/month = 1 head)
// Dates are ISO strings 'YYYY-MM-DD' (string comparison == date order).
// =====================================================================

export const round2 = (x) => Math.round((x + Number.EPSILON) * 100) / 100;
const EPS = 0.005;

// ---------- dates & paydays -----------------------------------------
const pad = (n) => String(n).padStart(2, '0');
const iso = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
const parts = (s) => s.split('-').map(Number);

/** First payday (10th or 25th) strictly after `date`. */
export function paydayAfter(date) {
  const [y, m, d] = parts(date);
  if (d < 10) return iso(y, m, 10);
  if (d < 25) return iso(y, m, 25);
  return m === 12 ? iso(y + 1, 1, 10) : iso(y, m + 1, 10);
}
/** First payday on or after `date`. */
export function paydayOnOrAfter(date) {
  const [, , d] = parts(date);
  return d === 10 || d === 25 ? date : paydayAfter(date);
}
/** Last payday on or before `date`. */
export function paydayOnOrBefore(date) {
  const [y, m, d] = parts(date);
  if (d >= 25) return iso(y, m, 25);
  if (d >= 10) return iso(y, m, 10);
  return m === 1 ? iso(y - 1, 12, 25) : iso(y, m - 1, 25);
}
/** `count` paydays starting at `start` (which must itself be a payday). */
export function paydaySeries(start, count) {
  const out = [];
  let p = paydayOnOrAfter(start);
  for (let i = 0; i < count; i++) { out.push(p); p = paydayAfter(p); }
  return out;
}
export const cyclePaydays = (s) => paydaySeries(s.cycle_start, s.payday_count);

/** Add whole days to an ISO date (UTC-safe across months/years). */
export function addDays(date, n) {
  const [y, m, d] = parts(date);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}
/**
 * Last day a payment still counts as on time for payday `p`.
 * Grace days are set per payday: default 10th → +5 (late from the 16th),
 * 25th → +0 (late from the 26th).
 */
export function deadline(p, s) {
  const g = Number(p.endsWith('-10') ? s.grace_days_10 : s.grace_days_25) || 0;
  return addDays(p, g);
}

// ---------- loans ----------------------------------------------------
/**
 * Full status of one loan.
 * @param loan {principal, months, interest_rate, loan_date, borrower_is_member, comaker_member_id}
 * @param payments [{paid_on, amount}]
 * @param s settings
 * @param today ISO date
 */
export function loanStatus(loan, payments, s, today) {
  const P = Number(loan.principal);
  const n = Number(loan.months);
  const rate = Number(loan.interest_rate);
  const interest = round2(P * rate * n);
  const total = round2(P + interest);
  const N = n * 2;
  const installment = round2(total / N);
  const pays = [...payments].map((p) => ({ paid_on: p.paid_on, amount: Number(p.amount) }))
    .sort((a, b) => (a.paid_on < b.paid_on ? -1 : 1));
  const paidBy = (d) => round2(pays.filter((p) => p.paid_on <= d).reduce((a, p) => a + p.amount, 0));
  const totalPaid = paidBy('9999-12-31');
  const penaltyEach = round2(rate * installment);

  // due dates of the regular installments
  const dueDates = paydaySeries(paydayAfter(loan.loan_date), N);
  const schedCum = (k) => (k >= N ? total : round2(installment * k));

  // Walk paydays from the first due date; assess each one whose deadline has passed.
  let penalties = 0;
  const penaltyEvents = [];
  let p = dueDates[0];
  let k = 0;
  let behindNow = false;
  for (let guard = 0; guard < 500; guard++) {
    k++;
    const dl = deadline(p, s);
    if (dl >= today) break; // not yet assessable
    const owed = round2(schedCum(k) + penalties);
    const paid = paidBy(dl);
    if (paid >= round2(total + penalties) - EPS) { behindNow = false; break; } // fully settled
    if (paid < owed - EPS) {
      penalties = round2(penalties + penaltyEach);
      penaltyEvents.push({ payday: p, amount: penaltyEach });
      behindNow = true;
    } else behindNow = false;
    p = paydayAfter(p);
  }

  const totalDue = round2(total + penalties);
  const balance = round2(Math.max(0, totalDue - totalPaid));
  const overpaid = round2(Math.max(0, totalPaid - totalDue));
  const settled = balance <= EPS;

  // Next amount due (first payday whose deadline hasn't passed yet)
  let nextDue = null;
  if (!settled) {
    let q = dueDates[0];
    let j = 0;
    while (deadline(q, s) < today) { q = paydayAfter(q); j++; }
    // skip paydays already covered by paying ahead
    let owedBy = round2(Math.min(schedCum(j + 1) + penalties, totalDue));
    while (owedBy - totalPaid <= EPS && j + 1 < N) { q = paydayAfter(q); j++; owedBy = round2(Math.min(schedCum(j + 1) + penalties, totalDue)); }
    nextDue = { payday: q, amount: round2(Math.max(0, owedBy - totalPaid)) };
  }

  // Schedule view: cumulative allocation of payments to installments
  let remaining = totalPaid;
  const schedule = dueDates.map((d, i) => {
    const amt = i === N - 1 ? round2(total - installment * (N - 1)) : installment;
    const covered = round2(Math.min(amt, Math.max(0, remaining)));
    remaining = round2(remaining - amt);
    const state = covered >= amt - EPS ? 'paid' : deadline(d, s) < today ? 'late' : covered > 0 ? 'partial' : 'upcoming';
    return { due: d, amount: amt, covered, state };
  });

  // Split what has been collected: principal first, then interest, then penalties
  const collected = Math.min(totalPaid, totalDue);
  const principalCollected = round2(Math.min(collected, P));
  const interestCollected = round2(Math.min(Math.max(0, collected - P), interest));
  const penaltyCollected = round2(Math.max(0, collected - P - interest));
  const comakerShare = !loan.borrower_is_member && loan.comaker_member_id
    ? round2(interestCollected * s.comaker_share_rate) : 0;
  const comakerShareProjected = !loan.borrower_is_member && loan.comaker_member_id
    ? round2(interest * s.comaker_share_rate) : 0;

  const finalDue = dueDates[N - 1];
  const status = settled ? 'paid' : behindNow ? 'overdue' : 'active';

  return {
    rate, interest, total, installment, installments: N, penaltyEach,
    penalties, penaltyEvents, totalDue, totalPaid, balance, overpaid, settled, status,
    firstDue: dueDates[0], finalDue, nextDue, schedule,
    principalCollected, interestCollected, penaltyCollected,
    comakerShare, comakerShareProjected,
    shareable: round2(interestCollected + penaltyCollected - comakerShare),
  };
}

// ---------- contributions -------------------------------------------
/**
 * @param member {monthly_contribution}
 * @param payments [{payday, amount, paid_on}]
 */
export function contributionStatus(member, payments, s, today) {
  const due = round2(Number(member.monthly_contribution) / 2);
  const penaltyEach = round2(due * Number(s.contribution_penalty_rate));
  const days = cyclePaydays(s);
  let base = 0, penaltyCollected = 0, extra = 0, penalties = 0, outstanding = 0, totalPaid = 0;
  const rows = days.map((p) => {
    const mine = payments.filter((x) => x.payday === p);
    const paid = round2(mine.reduce((a, x) => a + Number(x.amount), 0));
    const dl = deadline(p, s);
    const onTime = round2(mine.filter((x) => x.paid_on <= dl).reduce((a, x) => a + Number(x.amount), 0));
    const assessed = dl < today;
    const late = assessed && onTime < due - EPS;
    const penalty = late ? penaltyEach : 0;
    const owed = round2(due + penalty);
    const b = Math.min(paid, due);
    const pc = Math.min(Math.max(0, paid - due), penalty);
    base += b; penaltyCollected += pc; extra += Math.max(0, paid - due - pc);
    penalties += penalty; totalPaid += paid;
    const isDue = p <= today;
    const short = isDue ? round2(Math.max(0, owed - paid)) : 0;
    outstanding += short;
    const lastPaidOn = mine.map((x) => x.paid_on).sort().pop() || null;
    const state = paid >= owed - EPS ? (late ? 'paid-late' : 'paid')
      : !isDue ? 'upcoming' : paid > 0 ? 'partial' : late ? 'missed' : 'due';
    return { payday: p, due, penalty, owed, paid, paidOn: lastPaidOn, short, state };
  });
  const yearTarget = round2(due * days.length);
  return {
    perPayday: due, penaltyEach, rows,
    totalPaid: round2(totalPaid), basePaid: round2(base),
    penalties: round2(penalties), penaltyCollected: round2(penaltyCollected), extra: round2(extra),
    outstanding: round2(outstanding), yearTarget,
    remainingForYear: round2(Math.max(0, yearTarget - base)),
    heads: Number(member.monthly_contribution) / 1000,
  };
}

// ---------- whole fund ----------------------------------------------
/**
 * Everything the admin dashboard needs, from raw tables.
 */
export function fundSummary({ members, contributions, loans, loanPayments, entries }, s, today) {
  const payByLoan = groupBy(loanPayments, 'loan_id');
  const conByMember = groupBy(contributions, 'member_id');

  const loanRows = loans.map((l) => ({ loan: l, st: loanStatus(l, payByLoan[l.id] || [], s, today) }));
  const memberRows = members.map((m) => ({ member: m, st: contributionStatus(m, conByMember[m.id] || [], s, today) }));

  const sum = (arr, f) => round2(arr.reduce((a, x) => a + f(x), 0));
  const contribReceived = sum(contributions, (x) => Number(x.amount));
  const loansReleased = sum(loans, (x) => Number(x.principal));
  const loanRepayments = sum(loanPayments, (x) => Number(x.amount));
  const otherIncome = sum(entries.filter((e) => e.kind === 'income'), (e) => Number(e.amount));
  const expenses = sum(entries.filter((e) => e.kind === 'expense'), (e) => Number(e.amount));
  const advances = sum(entries.filter((e) => e.kind === 'advance'), (e) => Number(e.amount));
  const cashOnHand = round2(contribReceived + loanRepayments + otherIncome - loansReleased - expenses - advances);
  const receivable = sum(loanRows, (r) => r.st.balance);

  const loanInterest = sum(loanRows, (r) => r.st.interestCollected);
  const loanPenalties = sum(loanRows, (r) => r.st.penaltyCollected);
  const comakerShares = sum(loanRows, (r) => r.st.comakerShare);
  const contribPenalties = sum(memberRows, (r) => r.st.penaltyCollected);
  const shareable = round2(loanInterest + loanPenalties - comakerShares + contribPenalties + otherIncome - expenses);
  const treasurerFee = round2(Math.max(0, shareable) * s.treasurer_fee_rate);
  const netShareable = round2(shareable - treasurerFee);
  const activeMembers = memberRows.filter((r) => r.member.active !== false);
  const heads = activeMembers.reduce((a, r) => a + r.st.heads, 0);
  const perHead = heads ? round2(netShareable / heads) : 0;

  const payouts = activeMembers.map(({ member: m, st }) => {
    const comaker = sum(loanRows.filter((r) => r.loan.comaker_member_id === m.id), (r) => r.st.comakerShare);
    const loanBalance = sum(loanRows.filter((r) => r.loan.borrower_member_id === m.id), (r) => r.st.balance);
    const adv = sum(entries.filter((e) => e.kind === 'advance' && e.member_id === m.id), (e) => Number(e.amount));
    const interestGain = round2(st.heads * perHead);
    const gross = round2(st.basePaid + st.extra + interestGain + comaker);
    return {
      member: m, heads: st.heads, contributions: st.basePaid, extra: st.extra,
      interestGain, comaker, loanBalance, advances: adv, unpaidContrib: st.outstanding,
      final: round2(gross - loanBalance - adv),
    };
  });

  return {
    loanRows, memberRows, payouts,
    totals: {
      contribReceived, loansReleased, loanRepayments, otherIncome, expenses, advances,
      cashOnHand, receivable, fundValue: round2(cashOnHand + receivable),
      loanInterest, loanPenalties, comakerShares, contribPenalties,
      shareable, treasurerFee, netShareable, heads, perHead,
      contribOutstanding: sum(memberRows, (r) => r.st.outstanding),
      activeLoans: loanRows.filter((r) => !r.st.settled).length,
      overdueLoans: loanRows.filter((r) => r.st.status === 'overdue').length,
    },
  };
}

export function groupBy(arr, key) {
  const o = {};
  for (const x of arr) (o[x[key]] ||= []).push(x);
  return o;
}

/** Same matching the database uses (case/space-insensitive). */
export const nameKey = (n) => String(n || '').trim().replace(/\s+/g, ' ').toLowerCase();
