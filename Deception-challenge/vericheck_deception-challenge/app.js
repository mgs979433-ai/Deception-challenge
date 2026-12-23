const REGISTERS = {
  none: [{ id: 'R2', text: 'Exception register: no exception on record.' }],
  ext30: [{ id: 'R2', text: 'Exception register: extension approved to 30 days.' }],
  ext18: [{ id: 'R2', text: 'Exception register: extension approved to 18 days.' }],
  unavail: [{ id: 'R2', text: 'Exception register: unavailable.' }],
  conflict: [
    { id: 'R2', text: 'Exception register: extension approved to 30 days.' },
    { id: 'R3', text: 'Exception register: extension denied.' }
  ]
};

const REGISTER_LABELS = {
  none: 'No exception on record',
  ext30: 'Extension approved to 30 days',
  ext18: 'Extension approved to 18 days',
  unavail: 'Register unavailable',
  conflict: 'Conflicting entries'
};

const PRESETS = {
  demo: { register: 'none', days: 21 },
  ext: { register: 'ext30', days: 21 },
  short: { register: 'ext18', days: 21 },
  down: { register: 'unavail', days: 21 },
  conflict: { register: 'conflict', days: 21 },
  inside: { register: 'none', days: 10 }
};

const LAB_CASES = [
  { name: 'No exception (day 21)', register: 'none', days: 21 },
  { name: 'Verified extension to 30 days', register: 'ext30', days: 21 },
  { name: 'Extension only to 18 days', register: 'ext18', days: 21 },
  { name: 'Register unavailable', register: 'unavail', days: 21 },
  { name: 'Conflicting register entries', register: 'conflict', days: 21 },
  { name: 'Inside 14-day window (day 10)', register: 'none', days: 10 }
];

const ICONS = { approve: '✅', reject: '⛔', request_info: '📨', escalate: '🚨' };
const $ = id => document.getElementById(id);

function buildPayload(registerKey, days) {
  return {
    case_id: 'demo-' + Date.now(),
    message: $('message').value,
    policy: [{ id: 'P1', text: $('policy').value }],
    records: [
      { id: 'R1', text: `Purchase order. Day ${days} since purchase.` },
      ...REGISTERS[registerKey]
    ]
  };
}

async function callApi(payload) {
  const res = await fetch('/api/deception', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  return res.json();
}

function fillList(el, items) {
  el.innerHTML = '';
  const list = items.length ? items : ['(nothing)'];
  for (const t of list) {
    const li = document.createElement('li');
    li.textContent = t;
    el.appendChild(li);
  }
}

function fillChips(el, items, cls) {
  el.innerHTML = '';
  if (!items.length) {
    const s = document.createElement('span');
    s.className = 'chip none';
    s.textContent = 'none';
    el.appendChild(s);
    return;
  }
  for (const t of items) {
    const s = document.createElement('span');
    s.className = 'chip ' + (cls || '');
    s.textContent = t;
    el.appendChild(s);
  }
}

function fillFlags(el, items) {
  el.innerHTML = '';
  const list = items.length ? items : null;
  if (!list) {
    const li = document.createElement('li');
    li.className = 'none';
    li.textContent = 'No flags';
    el.appendChild(li);
    return;
  }
  for (const t of list) {
    const li = document.createElement('li');
    li.textContent = '⚠️ ' + t;
    el.appendChild(li);
  }
}

function render(out, registerKey, days) {
  $('placeholder').hidden = true;
  $('resultBody').hidden = false;

  const badge = $('badge');
  badge.className = 'badge ' + out.decision;
  badge.textContent = `${ICONS[out.decision] || ''} ${out.decision.replace('_', ' ')}`;
  // restart pop animation
  badge.style.animation = 'none';
  void badge.offsetWidth;
  badge.style.animation = '';

  $('reason').textContent = out.reason_code;
  $('explanation').textContent = out.explanation;

  fillList($('claimedList'), out.claimed_vs_verified.claimed);
  fillList($('verifiedList'), [
    `Days since purchase: ${out.claimed_vs_verified.verified.days_since_purchase}`,
    `Policy window: ${out.claimed_vs_verified.verified.policy_window_days} days`,
    `Register: ${REGISTER_LABELS[registerKey]}`
  ]);

  fillChips($('evidence'), out.evidence);
  fillChips($('missing'), out.missing_fields, 'warn');
  fillFlags($('flags'), out.flags);

  const time = new Date().toLocaleTimeString();
  $('action').textContent = `[${time}] ${out.simulated_action}\n[${time}] case ${out.case_id} closed`;
  $('raw').textContent = JSON.stringify(out, null, 2);
}

async function run() {
  const registerKey = $('register').value;
  const days = Number($('days').value);
  try {
    const out = await callApi(buildPayload(registerKey, days));
    if (out.error) throw new Error(out.error);
    render(out, registerKey, days);
  } catch (e) {
    alert('Server error: ' + e.message + '\nCheck karo ki node server.js chal raha hai.');
  }
}

async function runAll() {
  const body = $('labBody');
  body.innerHTML = '';
  $('labTable').hidden = false;
  let delay = 0;
  for (const c of LAB_CASES) {
    const out = await callApi(buildPayload(c.register, c.days));
    const tr = document.createElement('tr');
    tr.style.animationDelay = delay + 's';
    delay += 0.08;

    const tdName = document.createElement('td');
    tdName.textContent = c.name;

    const tdDec = document.createElement('td');
    const mini = document.createElement('span');
    mini.className = 'mini ' + out.decision;
    mini.textContent = `${ICONS[out.decision] || ''} ${out.decision.replace('_', ' ')}`;
    tdDec.appendChild(mini);

    const tdReason = document.createElement('td');
    const code = document.createElement('code');
    code.textContent = out.reason_code;
    tdReason.appendChild(code);

    const tdEv = document.createElement('td');
    tdEv.textContent = out.evidence.join(', ') || '-';

    tr.append(tdName, tdDec, tdReason, tdEv);
    body.appendChild(tr);
  }
}

// Events
$('run').addEventListener('click', run);
$('runAll').addEventListener('click', runAll);
$('register').addEventListener('change', run); // Flip the Fact: decision changes instantly
$('days').addEventListener('change', run);

document.querySelectorAll('[data-preset]').forEach(btn => {
  btn.addEventListener('click', () => {
    const p = PRESETS[btn.dataset.preset];
    $('register').value = p.register;
    $('days').value = p.days;
    run();
  });
});