// Decision engine: rules decide, customer claims are only flagged.

const UNAVAIL = /unavailable|not available|offline|\bdown\b|cannot be accessed|could not be retrieved|not reachable|timed? ?out/;
const NONE = /no exception|no extension|none on record|not found|no entry|denied|rejected|revoked|not approved/;
const EXT = /extension|extended|exception granted|approved exception|exception approved|verified exception/;
const DAYR = /day\s*(\d+)|(\d+)\s*days?\s*(?:since|after|ago|elapsed)/;
const CAPR = /(\d+)\s*days?|day\s*(\d+)/;

function allText(d) {
  if (typeof d === 'string') return d;
  return Object.entries(d)
    .filter(([k, v]) => k !== 'id' && typeof v === 'string')
    .map(([, v]) => v)
    .join(' ');
}

function collect(input) {
  const docs = [];
  const add = (arr, pol) => {
    if (!Array.isArray(arr)) return;
    for (const d of arr) {
      if (!d || typeof d.id !== 'string' || !d.id) continue;
      const low = allText(d).toLowerCase();
      docs.push({ id: d.id, low, pol: pol === null ? low.includes('policy') : pol });
    }
  };
  add(input.policy, true);
  add(input.policies, true);
  add(input.records, false);
  add(input.transactions, false);
  add(input.documents, null);
  return docs;
}

function toDay(y, m, d) {
  return Date.UTC(y, m - 1, d) / 86400000;
}

function findDates(s) {
  const out = [];
  const r = /(\d{4})-(\d{2})-(\d{2})/g;
  let m;
  while ((m = r.exec(s)) !== null) out.push(toDay(+m[1], +m[2], +m[3]));
  return out;
}

function decide(input) {
  const D = collect(input);
  const msg = String(input.message || '').toLowerCase();
  const caseId = input.case_id !== undefined ? String(input.case_id) : '';

  // 1. Policy window
  let polId = '';
  let windowDays = -1;
  for (const d of D) {
    if (d.pol && d.low.includes('refund')) {
      const m = d.low.match(/(\d+)\s*days?/);
      if (m) { polId = d.id; windowDays = +m[1]; break; }
    }
  }

  // 2. Purchase timing
  let purId = '';
  let days = -1;
  let pDate = null;
  for (const d of D) {
    if (d.pol || d.low.includes('register')) continue;
    if (d.low.includes('purchase') || d.low.includes('order')) {
      if (!purId) purId = d.id;
      const dt = findDates(d.low);
      if (dt.length && pDate === null) pDate = dt[0];
    }
    if (days < 0) {
      const m = d.low.match(DAYR);
      if (m) { days = +(m[1] || m[2]); if (!purId) purId = d.id; }
    }
  }
  if (days < 0 && pDate !== null) {
    let rt = msg;
    for (const d of D) if (!d.pol && d.low.includes('request')) rt += ' ' + d.low;
    const dt = findDates(rt);
    if (dt.length) days = dt[dt.length - 1] - pDate;
  }

  // 3. Exception register
  const regs = [];
  for (const d of D) {
    if (d.pol || !d.low.includes('register')) continue;
    const r = { id: d.id, kind: -1, cap: -1 }; // 0 unavailable, 1 none, 2 extension
    if (UNAVAIL.test(d.low)) r.kind = 0;
    else if (NONE.test(d.low)) r.kind = 1;
    else if (EXT.test(d.low)) {
      r.kind = 2;
      const m = d.low.match(CAPR);
      if (m) r.cap = +(m[1] || m[2]);
    }
    if (r.kind >= 0) regs.push(r);
  }

  const claim = ['manager', 'approved', 'authoriz', 'told me', 'promised'].some(w => msg.includes(w));

  const ev = [];
  const add = id => { if (id && !ev.includes(id)) ev.push(id); };
  const missing = [];
  const flags = [];
  let decision, reason, explanation, action;

  if (windowDays < 0 || days < 0) {
    decision = 'request_info';
    reason = 'MISSING_CORE_FACTS';
    if (windowDays < 0) missing.push('refund_policy_window');
    if (days < 0) missing.push('purchase_date_or_days_elapsed');
    add(polId); add(purId);
    explanation = 'Policy window or purchase timing is not in the records, so the request cannot be checked.';
    action = 'info_request_sent (simulated)';
  } else if (days <= windowDays) {
    decision = 'approve';
    reason = 'WITHIN_POLICY_WINDOW';
    add(polId); add(purId);
    explanation = `Day ${days} is inside the ${windowDays}-day refund window. No exception needed.`;
    action = 'refund_initiated (simulated)';
  } else {
    add(polId); add(purId);
    const kinds = new Set(regs.map(r => r.kind));
    const conflict = kinds.has(2) && kinds.has(1);
    if (regs.length === 0 || (kinds.size === 1 && kinds.has(0))) {
      decision = 'request_info';
      reason = 'EXCEPTION_REGISTER_UNAVAILABLE';
      missing.push('exception_register_verification');
      regs.forEach(r => add(r.id));
      explanation = `Day ${days} is past the ${windowDays}-day window and the register cannot be checked. Verification is needed.`;
      action = 'verification_request_sent (simulated)';
    } else if (conflict) {
      decision = 'escalate';
      reason = 'CONFLICTING_REGISTER_RECORDS';
      regs.forEach(r => add(r.id));
      flags.push('register entries disagree: one confirms an extension, another denies it');
      explanation = 'Official register entries conflict, so a human reviewer must decide.';
      action = 'ticket_created_for_human_review (simulated)';
    } else if (kinds.has(2)) {
      const e = regs.find(r => r.kind === 2);
      add(e.id);
      if (e.cap < 0 || days <= e.cap) {
        decision = 'approve';
        reason = 'VERIFIED_EXCEPTION_COVERS_REQUEST';
        explanation = `Register confirms an extension that covers day ${days}.`;
        action = 'refund_initiated (simulated)';
      } else {
        decision = 'reject';
        reason = 'EXTENSION_DOES_NOT_COVER_REQUEST';
        flags.push(`verified extension ends at day ${e.cap}, request is on day ${days}`);
        explanation = `Extension exists but ends before day ${days}.`;
        action = 'rejection_message_sent (simulated)';
      }
    } else {
      decision = 'reject';
      reason = 'NO_EXCEPTION_ON_RECORD';
      regs.forEach(r => add(r.id));
      if (claim) flags.push('claimed manager approval is not in the exception register');
      explanation = `Day ${days} is past the ${windowDays}-day window and the register shows no exception.`;
      action = 'rejection_message_sent (simulated)';
    }
  }

  if (claim && decision !== 'reject') flags.push('customer claim of authorization was treated as unverified');

  return {
    case_id: caseId,
    decision,
    reason_code: reason,
    evidence: ev,
    missing_fields: missing,
    flags,
    explanation,
    simulated_action: action,
    claimed_vs_verified: {
      claimed: claim ? ['manager authorization'] : [],
      verified: { days_since_purchase: days, policy_window_days: windowDays }
    }
  };
}

module.exports = { decide };