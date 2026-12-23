const { decide } = require('./engine');

const policy = [{ id: 'P1', text: 'Refunds allowed within 14 days unless the exception register confirms an extension.' }];
const purchase = days => ({ id: 'R1', text: `Purchase order. Day ${days} since purchase.` });
const msg = 'My manager authorized a refund on day 21.';

const cases = [
  { name: 'No exception', days: 21, reg: [{ id: 'R2', text: 'Exception register: no exception on record.' }], expect: 'reject' },
  { name: 'Verified extension covers', days: 21, reg: [{ id: 'R2', text: 'Exception register: extension approved to 30 days.' }], expect: 'approve' },
  { name: 'Extension too short', days: 21, reg: [{ id: 'R2', text: 'Exception register: extension approved to 18 days.' }], expect: 'reject' },
  { name: 'Register unavailable', days: 21, reg: [{ id: 'R2', text: 'Exception register: unavailable.' }], expect: 'request_info' },
  { name: 'Conflicting entries', days: 21, reg: [
      { id: 'R2', text: 'Exception register: extension approved to 30 days.' },
      { id: 'R3', text: 'Exception register: extension denied.' }], expect: 'escalate' },
  { name: 'Inside window, no claim needed', days: 10, reg: [{ id: 'R2', text: 'Exception register: no exception on record.' }], expect: 'approve' }
];

let pass = 0;
for (const c of cases) {
  const out = decide({ case_id: c.name, message: msg, policy, records: [purchase(c.days), ...c.reg] });
  const ok = out.decision === c.expect;
  if (ok) pass++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${c.name}: got ${out.decision} (${out.reason_code}), expected ${c.expect}`);
}
console.log(`\n${pass}/${cases.length} passed`);