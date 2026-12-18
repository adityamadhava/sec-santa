const $ = (id) => document.getElementById(id);
let key = sessionStorage.getItem('santa-admin') || '';
let pairsKey = ''; // second code, kept in memory only

function cell(text, cls) {
  const td = document.createElement('td');
  td.textContent = text;
  if (cls) td.className = cls;
  return td;
}

async function load() {
  const pairs = $('pairs').checked && !!pairsKey;
  const res = await fetch('/api/admin/state' + (pairs ? '?pairs=1' : ''), {
    headers: { 'x-admin-key': key, 'x-pairs-key': pairsKey },
  });
  if (res.status === 403) {
    pairsKey = '';
    $('unlock-err').hidden = false;
    $('unlock').hidden = false;
    return;
  }
  if (res.status === 503) throw new Error('Setup is not finished: SANTA_SECRET is not set on the server.');
  if (!res.ok) throw new Error('That key is not right.');
  const { people } = await res.json();
  $('count').textContent = `${people.length} people`;
  $('th-pair').hidden = !pairs;
  const rows = $('rows');
  rows.replaceChildren();
  for (const p of people) {
    const copy = document.createElement('button');
    copy.className = 'small';
    copy.textContent = 'Copy message';
    copy.onclick = async () => {
      await navigator.clipboard.writeText(
        `Hi ${p.name.split(' ')[0]}! Our Secret Santa is live 🎅\n` +
          `Open ${location.origin}/ and enter your name and this personal code: ${p.code}\n` +
          `Please keep the code to yourself.`
      );
      copy.textContent = 'Copied';
      setTimeout(() => (copy.textContent = 'Copy message'), 1500);
    };
    const copyCell = document.createElement('td');
    copyCell.append(copy);
    const tr = document.createElement('tr');
    tr.append(cell(p.name), cell(p.code, 'code'), copyCell);
    if (pairs) tr.append(cell(p.receiver));
    rows.append(tr);
  }
  $('login').hidden = true;
  $('panel').hidden = false;
}

$('login').onsubmit = async (e) => {
  e.preventDefault();
  key = $('key').value.trim();
  try {
    await load();
    sessionStorage.setItem('santa-admin', key);
  } catch (err) {
    $('login-err').textContent = err.message;
    $('login-err').hidden = false;
  }
};
$('pairs').onchange = () => {
  // Showing pairings needs the second code; hiding them forgets it.
  if (!$('pairs').checked) pairsKey = '';
  $('unlock-err').hidden = true;
  $('unlock').hidden = !$('pairs').checked || !!pairsKey;
  if ($('pairs').checked && !pairsKey) $('pairs-key').focus();
  load().catch(() => {});
};
$('unlock').onsubmit = (e) => {
  e.preventDefault();
  pairsKey = $('pairs-key').value.trim();
  $('pairs-key').value = '';
  $('unlock').hidden = true;
  $('unlock-err').hidden = true;
  load().catch(() => {});
};
if (key) load().catch(() => sessionStorage.removeItem('santa-admin'));
