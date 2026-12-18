const $ = (id) => document.getElementById(id);
const views = ['view-login', 'view-pick', 'view-reveal'];
const show = (id) => views.forEach((v) => ($(v).hidden = v !== id));
let me = null; // { name, code } kept in memory only

async function post(path, body) {
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}

function notice(id, msg) {
  $(id).textContent = msg || '';
  $(id).hidden = !msg;
}

const MESSAGES = {
  401: "That name and code don't match. Check the code in your WhatsApp message and try again.",
  429: 'Too many wrong attempts for this name. Please wait 10 minutes, or ask the organiser for help.',
  503: 'The draw is not open yet. Please tell the organiser that setup is not finished.',
};
const OFFLINE = 'Could not reach the server. Check your connection and try again.';

$('login').onsubmit = async (e) => {
  e.preventDefault();
  notice('login-error');
  $('go').disabled = true;
  const creds = { name: $('name').value, code: $('code').value };
  try {
    const { status, body } = await post('/api/verify', creds);
    if (status !== 200) return notice('login-error', MESSAGES[status] || OFFLINE);
    me = { name: body.name, code: creds.code };
    openPick();
  } catch {
    notice('login-error', OFFLINE);
  } finally {
    $('go').disabled = false;
  }
};

function openPick() {
  $('pick-title').textContent = `Hi ${me.name.split(' ')[0]}, pick a gift`;
  notice('pick-error');
  const gifts = $('gifts');
  gifts.className = 'gifts';
  gifts.replaceChildren();
  for (let i = 1; i <= 6; i++) {
    const g = document.createElement('button');
    g.className = 'gift';
    g.setAttribute('aria-label', `Gift box ${i}`);
    g.innerHTML = '<span class="box"></span><span class="lid"></span>';
    g.onclick = () => pickGift(g);
    gifts.append(g);
  }
  show('view-pick');
  $('view-pick').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

async function pickGift(el) {
  $('gifts').classList.add('chosen');
  el.classList.add('open');
  notice('pick-error');
  try {
    const [{ status, body }] = await Promise.all([post('/api/draw', me), new Promise((r) => setTimeout(r, 900))]);
    if (status === 200) return showReveal(body.receiver);
    throw new Error(MESSAGES[status] || OFFLINE);
  } catch (err) {
    $('gifts').classList.remove('chosen');
    el.classList.remove('open');
    notice('pick-error', Object.values(MESSAGES).includes(err.message) ? err.message : OFFLINE);
  }
}

function showReveal(receiver) {
  $('reveal-label').textContent = `${me.name.split(' ')[0]}, you are Secret Santa for`;
  $('match').textContent = receiver;
  $('match').classList.remove('masked');
  $('toggle').textContent = 'Hide name';
  show('view-reveal');
}

$('toggle').onclick = () => {
  const masked = $('match').classList.toggle('masked');
  $('toggle').textContent = masked ? 'Show name' : 'Hide name';
};
$('back').onclick = () => { me = null; $('code').value = ''; show('view-login'); };

async function init() {
  const res = await fetch('/api/state');
  const { config, names } = await res.json();

  document.title = config.title;
  $('title').textContent = config.title;
  if (config.logo) {
    $('logo-img').src = config.logo;
    $('logo-img').alt = config.organisation;
    $('logo').hidden = false;
    $('org').textContent = 'Christmas 2026';
  } else {
    $('org').textContent = config.organisation;
  }
  $('f-budget').textContent = config.budget;
  $('f-ready').textContent = config.giftReadyBy;
  $('f-exchange').textContent = config.exchangeBy;
  for (const r of config.rules) {
    const li = document.createElement('li');
    li.textContent = r;
    $('rules').append(li);
  }
  for (const n of names) {
    const o = document.createElement('option');
    o.value = n;
    $('name-list').append(o);
  }
  $('rules-card').hidden = false;
  show('view-login');
}
init().catch(() => {
  show('view-login');
  notice('login-error', 'Could not load the page. Please refresh.');
});

// Gentle snowfall
(() => {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const c = $('snow'), ctx = c.getContext('2d');
  let w, h, flakes = [];
  const size = () => {
    w = c.width = innerWidth; h = c.height = innerHeight;
    flakes = Array.from({ length: Math.min(70, Math.round(w / 18)) }, () => ({
      x: Math.random() * w, y: Math.random() * h, r: Math.random() * 2 + .6,
      v: Math.random() * .5 + .25, d: Math.random() * Math.PI * 2,
    }));
  };
  size();
  addEventListener('resize', size);
  (function tick() {
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(255,255,255,.55)';
    for (const f of flakes) {
      f.y += f.v; f.d += .01; f.x += Math.sin(f.d) * .3;
      if (f.y > h + 4) { f.y = -4; f.x = Math.random() * w; }
      ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, 6.3); ctx.fill();
    }
    requestAnimationFrame(tick);
  })();
})();
