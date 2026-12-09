// Owner dashboard shell. No numbers live in this file. The public build skips it.
export const OWNER_PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="robots" content="noindex,nofollow">
<title>Back office</title>
<style>
:root{--ink:#24170f;--paper:#fff6e4;--line:#e4d2b0;--green:#1d6b4a;--red:#a32018;--teal:#1d8c86}
*{box-sizing:border-box}
html,body{margin:0;background:#1a120c;color:var(--ink);font-family:"Iowan Old Style",Palatino,"Palatino Linotype",Georgia,serif}
body{padding:calc(12px + env(safe-area-inset-top)) 14px calc(24px + env(safe-area-inset-bottom))}
main{max-width:480px;margin:0 auto}
h1{font-size:28px;line-height:1.05;margin:0 0 4px;color:#fff6e4}
.kicker{letter-spacing:.14em;font-size:12px;font-weight:700;color:#f0d7a2;font-family:"Trebuchet MS",system-ui,sans-serif}
.sub{color:#e7d7b0;font-size:15px;margin:6px 0 14px}
.card{background:var(--paper);border-radius:16px;padding:14px;margin:0 0 12px;box-shadow:0 8px 20px rgba(0,0,0,.25)}
h2{font-size:18px;margin:0 0 8px}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.stat{background:#fff;border:1px solid var(--line);border-radius:12px;padding:8px}
.stat b{display:block;font-size:26px;line-height:1}
.stat span{font-size:12px;font-weight:700}
.row{display:flex;justify-content:space-between;gap:8px;padding:7px 0;border-top:1px solid var(--line);font-size:15px}
.row:first-of-type{border-top:0}
label{display:block;font-size:14px;font-weight:700;margin-bottom:6px}
input{width:100%;font:inherit;font-size:18px;padding:12px;border-radius:12px;border:2px solid #8a6a3a}
button{width:100%;margin-top:10px;font:inherit;font-weight:700;font-size:18px;padding:12px;border:0;border-radius:12px;background:var(--teal);color:#fff}
.err{color:var(--red);font-weight:700;min-height:1.2em}
.pill{display:inline-block;padding:2px 8px;border-radius:999px;font-size:12px;font-weight:700;font-family:"Trebuchet MS",system-ui,sans-serif}
.ok{background:#d9f5e3;color:#145c32}
.bad{background:#fde2dc;color:#8d1d14}
.wait{background:#fff1c9;color:#6a4a10}
.note{font-size:13px;color:#5c4632}
table{width:100%;border-collapse:collapse;font-size:14px}
td{padding:5px 0;border-top:1px solid var(--line)}
td.n{text-align:right;font-variant-numeric:tabular-nums}
</style>
</head>
<body>
<main>
  <p class="kicker">PETE'S BACK OFFICE</p>
  <h1>Owner book</h1>
  <p class="sub">Not linked from the game. Players do not have this key.</p>
  <section class="card" id="lock">
    <label for="key">Owner key</label>
    <input id="key" type="password" autocomplete="current-password" enterkeyhint="go">
    <button type="button" id="open">Open the book</button>
    <p class="err" id="err"></p>
  </section>
  <div id="book" hidden></div>
</main>
<script>
const $ = (id) => document.getElementById(id);
const KEY = 'fairway.owner';
function esc(s){return String(s ?? '').replace(/[&<>]/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));}
function pills(map){
  const flows = Object.keys(map || {});
  if (!flows.length) return '<p class="note">None in this sample.</p>';
  return flows.map((flow) => {
    const acts = Object.entries(map[flow]).map(([a,n]) => a + ' ' + n).join(' · ');
    return '<div class="row"><span>' + esc(flow) + '</span><b>' + esc(acts) + '</b></div>';
  }).join('');
}
function holes(list){
  if (!list.length) return '<p class="note">No hole batches in this sample.</p>';
  return '<table><tbody>' + list.map((h) => '<tr><td>Hole ' + esc(h.hole) + '</td><td class="n">' + h.makes + ' makes</td><td class="n">' + h.misses + ' misses</td></tr>').join('') + '</tbody></table>';
}
function paint(d){
  $('lock').hidden = true;
  const v = d.verification;
  const recent = (d.recent || []).map((r) => {
    const cls = r.status === 'verified' ? 'ok' : r.status === 'rejected' ? 'bad' : 'wait';
    const allow = r.qualifies ? ' · allowlist' : '';
    return '<div class="row"><span>' + esc(r.name) + '<br><small>' + esc(r.mode) + allow + '</small></span><span class="pill ' + cls + '">' + esc(r.status) + '</span></div>';
  }).join('') || '<p class="note">No finished cards in this sample.</p>';
  const quits = (d.quits || []).map((q) => '<div class="row"><span>' + esc(q.mode) + ' · hole ' + esc(q.hole) + '<br><small>' + esc(q.reason) + '</small></span><b>' + q.count + '</b></div>').join('') || '<p class="note">No quits in this sample.</p>';
  const p = d.par3;
  $('book').hidden = false;
  $('book').innerHTML = [
    '<section class="card"><h2>Par 3 · open until the mint</h2>',
    '<div class="grid">',
    '<div class="stat"><b>' + p.rounds + '</b><span>rounds</span></div>',
    '<div class="stat"><b>' + p.makes + '</b><span>makes</span></div>',
    '<div class="stat"><b>' + p.misses + '</b><span>misses</span></div>',
    '<div class="stat"><b>' + p.quits + '</b><span>quits</span></div>',
    '</div>',
    holes(p.holes),
    '<h2>Par 3 economy</h2>',
    pills(p.economy),
    '</section>',
    '<section class="card"><h2>Verification</h2>',
    '<div class="grid">',
    '<div class="stat"><b>' + v.verified + '</b><span>verified</span></div>',
    '<div class="stat"><b>' + v.rejected + '</b><span>rejected</span></div>',
    '<div class="stat"><b>' + v.allowlist + '</b><span>allowlist</span></div>',
    '<div class="stat"><b>' + v.pending + '</b><span>pending</span></div>',
    '</div>',
    recent,
    '</section>',
    '<section class="card"><h2>Sessions</h2>',
    '<div class="grid">',
    '<div class="stat"><b>' + d.retention.accounts + '</b><span>accounts</span></div>',
    '<div class="stat"><b>' + d.retention.sessions + '</b><span>sessions</span></div>',
    '<div class="stat"><b>' + d.retention.returned + '</b><span>came back</span></div>',
    '<div class="stat"><b>' + d.retention.daysSeen + '</b><span>days seen</span></div>',
    '</div>',
    '<p class="note">' + esc(d.retention.note) + ' Came back means two or more active days.</p>',
    '</section>',
    '<section class="card"><h2>Modes</h2>',
    d.modes.map((m) => '<div class="row"><span>' + esc(m.name) + '</span><b>' + m.makes + ' makes · ' + m.misses + ' misses</b></div>').join(''),
    '</section>',
    '<section class="card"><h2>Where they quit</h2>',
    quits,
    '</section>',
    '<section class="card"><h2>Economy</h2>',
    pills(d.economy),
    '<p class="note">One request. Rows read: ' + d.reads.accounts + ' accounts, ' + d.reads.rounds + ' rounds, ' + d.reads.events + ' event batches. Caps ' + d.limits.accounts + ' / ' + d.limits.rounds + ' / ' + d.limits.events + '.</p>',
    '</section>'
  ].join('');
}
async function load(token){
  $('err').textContent = '';
  let res;
  try {
    res = await fetch('/v1/owner', { headers: { authorization: 'Bearer ' + token } });
  } catch (e) {
    $('err').textContent = 'The book did not answer.';
    return;
  }
  if (res.status === 401) {
    sessionStorage.removeItem(KEY);
    $('lock').hidden = false;
    $('book').hidden = true;
    $('err').textContent = 'That key does not open the book.';
    return;
  }
  if (!res.ok) { $('err').textContent = 'The book refused (' + res.status + ').'; return; }
  paint(await res.json());
}
$('open').addEventListener('click', () => {
  const token = $('key').value.trim();
  if (!token) { $('err').textContent = 'Type the owner key.'; return; }
  sessionStorage.setItem(KEY, token);
  load(token);
});
$('key').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('open').click(); });
const saved = sessionStorage.getItem(KEY);
if (saved) load(saved);
</script>
</body>
</html>`;
