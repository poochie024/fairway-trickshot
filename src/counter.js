// Pete's Front Counter. Reads the local ledger and the course save. Does not start a round by itself.
import { COURSES } from './courses.js';
import { addPasskey, copyRecoveryCode, dismissCode, getRecoveryCode, passkeyAvailable, redeemRecovery, saveFlash, showHome, showSignIn, signInPasskey, signOutDevice } from './deviceSave.js';
import { Ledger } from './ledger.js';
import { PAR3_MEMBERS_ONLY } from './model.js';
import { Save } from './save.js';
import { GATHER } from './gather.js';
import { GatherSave } from './gatherSave.js';

const $ = (id) => document.getElementById(id);

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function modeLabel(mode) {
  if (mode === 'hardcore') return 'Hardcore';
  if (mode === 'normal') return 'Par 3';
  return 'Retry';
}

function trainingStats() {
  const prev = Save.courseId;
  Save.use('training');
  const totals = Save.totals();
  const hardcore = Save.hardcore();
  const normal = Save.normal();
  Save.use(prev);
  return { totals, hardcore, normal };
}

function scoreLine(row) {
  const v = row && row.verification;
  if (!v) return 'No card yet.';
  const score = v.score;
  const mode = modeLabel(row.mode);
  if (v.status === 'verified' && score) {
    const tries = `${score.total} ${score.total === 1 ? 'attempt' : 'attempts'}`;
    const bit = row.mode === 'hardcore' ? `${score.cleared} cleared` : row.mode === 'normal' ? `${score.total} strokes` : tries;
    return `Verified · ${mode} · ${bit}${v.qualifies ? '' : ' · not a full free-course card'}`;
  }
  if (v.status === 'rejected') return `Rejected · ${v.reason || 'the card does not match the shots'}`;
  if (v.status === 'pending') return 'Stamped and waiting on the replay.';
  if (v.status === 'local') return v.reason || 'Kept on this phone.';
  return v.reason || v.status;
}

export function paintCounter(game) {
  const account = Ledger.account();
  const member = Ledger.memberPreview();
  const stats = trainingStats();
  const best = Ledger.bestVerified();
  const qualifies = Ledger.qualifies();
  const latest = Ledger.latest();
  const retention = Ledger.retention();
  const board = Ledger.leaderboard();

  const score = $('fcScore');
  if (score) {
    const bestRetry = best.retry
      ? `${best.retry.total} attempts · ★ ${best.retry.stars}`
      : best.anyRetry
        ? `${best.anyRetry.total} ${best.anyRetry.total === 1 ? 'attempt' : 'attempts'} · partial card`
        : 'none yet';
    const bestRun = best.hardcore ? 'full clear' : 'no clear';
    const vs = stats.normal.best == null ? '–' : `${stats.normal.best}`;
    score.innerHTML = `
      <div class="fc-window">
        <div class="fc-card">
          <div class="fc-kicker">Pete's card · Exit 42</div>
          <label class="fc-name">Name on the card
            <input id="fcName" maxlength="24" autocomplete="off" value="${esc(account.name)}">
          </label>
          <div class="fc-stats">
            <div><b>${stats.totals.stars}/27</b><span>trick stars</span></div>
            <div><b>${stats.hardcore.bestCleared || 0}</b><span>hardcore cleared</span></div>
            <div><b>${vs}</b><span>par 3 best</span></div>
            <div><b>${retention.sessions}</b><span>${retention.returned ? 'came back' : 'sessions'}</span></div>
          </div>
          <p class="fc-line">Best verified · Retry ${esc(bestRetry)}</p>
          <p class="fc-line">Best verified · Hardcore ${esc(bestRun)}</p>
          <p class="fc-line">Latest card · ${esc(scoreLine(latest))}</p>
          <p class="fc-line">Bag ${GatherSave.used()}/${GatherSave.capacity()} · ${GatherSave.gold()} play gold · today ${GatherSave.nodesToday()}/${GATHER.dailyNodeCap}</p>
          <div class="fc-stamp ${qualifies ? 'yes' : 'no'}">${qualifies ? 'QUALIFIED' : 'NOT YET'}</div>
          <p class="fc-allow">${qualifies ? 'You qualify for the mint allowlist.' : 'A verified full card on the free trick-shot course puts you on the mint allowlist.'}</p>
        </div>
      </div>`;
    const input = $('fcName');
    if (input) {
      input.addEventListener('change', () => { Ledger.setName(input.value); paintCounter(game); });
    }
  }

  const save = $('fcSave');
  if (save) {
    const dev = Ledger.deviceStatus();
    const flash = saveFlash();
    const saved = !!(dev.protected || dev.passkeys || dev.recoveryActive);
    const signedIn = !!(dev.authenticated && !dev.needsSignIn);
    const passkeys = passkeyAvailable();
    let status = 'Guest · this phone only';
    if (dev.needsSignIn) status = 'Saved · sign in on this phone';
    else if (saved && dev.passkeys && dev.recoveryActive) status = 'Saved · passkey and a one-time transfer code';
    else if (saved && dev.passkeys) status = 'Saved · passkey';
    else if (saved && dev.recoveryActive) status = 'Saved · one-time transfer code still unused';
    else if (saved) status = 'Saved · this card is claimed';
    const blurb = saved
      ? 'This card can move to another phone. A passkey is Face ID or Touch ID. A transfer code works once, then Pete tears it up. Signing out leaves the cloud card where it is and starts a fresh guest here.'
      : 'Play starts as a guest. Nothing here asks you to sign up. Add a passkey or a one-time transfer code when you want this card on another phone.';
    let body = '';
    if (flash.panel === 'code' && flash.code) {
      body = `
        <p class="fc-kicker" style="color:#e7c56a">One-time transfer code</p>
        <p class="fc-code" id="fcCodeText">${esc(flash.code)}</p>
        <p class="fc-blurb">Works once, on one new phone, then it is torn up. Write it down. Generating another code tears this one up if it has not been used. This screen will not show it again.</p>
        <button type="button" class="btn teal" id="fcCopyCode">Copy</button>
        <button type="button" class="btn gold" id="fcCodeDone">I've written it down</button>`;
    } else if (flash.panel === 'signin') {
      body = `
        <p class="fc-blurb">Sign in with the passkey on this phone, or type the one-time transfer code from a phone that is already signed in.</p>
        <button type="button" class="btn gold" id="fcUsePasskey" ${passkeys ? '' : 'disabled'}>Sign in with Passkey</button>
        ${passkeys ? '' : '<p class="fc-note">No passkey on this phone. The transfer code still works.</p>'}
        <label class="fc-field">Transfer code
          <input id="fcCodeIn" inputmode="text" autocapitalize="characters" autocomplete="off" spellcheck="false" placeholder="XXXX-XXXX-XXXX-XXXX" maxlength="19">
        </label>
        <button type="button" class="btn teal" id="fcRedeem">Use this code</button>
        <button type="button" class="fc-preview" id="fcSignInBack">Back</button>`;
    } else {
      body = `
        <button type="button" class="btn gold" id="fcAddPasskey" ${passkeys ? '' : 'disabled'}>Add Passkey<small>Face ID / Touch ID</small></button>
        ${passkeys ? '' : '<p class="fc-note">This phone cannot make a passkey. A transfer code still works.</p>'}
        <button type="button" class="btn teal" id="fcGetCode">Get Recovery Code</button>
        ${signedIn && saved ? '' : '<button type="button" class="fc-preview" id="fcSignIn">Sign in on this device</button>'}
        ${signedIn && saved ? '<button type="button" class="fc-preview" id="fcSignOut">Sign out</button>' : ''}`;
    }
    save.innerHTML = `
      <section class="fc-panel fc-save">
        <div class="fc-sign ${saved ? 'par' : 'open'}">${saved ? 'Save across devices' : 'Save across devices'}</div>
        <p class="fc-status">${esc(status)}</p>
        <p class="fc-blurb">${blurb}</p>
        ${body}
        ${flash.message ? `<p class="fc-note">${esc(flash.message)}</p>` : ''}
      </section>`;
    const run = (id, fn) => {
      const el = $(id);
      if (!el) return;
      el.addEventListener('click', () => {
        Promise.resolve(fn()).then(() => { if (game.screen === 'counter') paintCounter(game); }).catch(() => paintCounter(game));
      });
    };
    run('fcAddPasskey', () => addPasskey());
    run('fcGetCode', () => getRecoveryCode());
    run('fcSignIn', () => { showSignIn(); });
    run('fcSignOut', () => signOutDevice());
    run('fcUsePasskey', () => signInPasskey());
    run('fcSignInBack', () => { showHome(); });
    run('fcCopyCode', () => copyRecoveryCode());
    run('fcCodeDone', () => { dismissCode(); });
    run('fcRedeem', () => redeemRecovery(($('fcCodeIn') || {}).value || ''));
  }

  const play = $('fcPlay');
  if (play) {
    const trickCourses = COURSES.map((c) => {
      const open = Save.isCourseUnlocked(c.id, 'hard');
      return `<button type="button" class="fc-course" data-course="${c.id}" data-track="trick" ${open ? '' : 'disabled'}>
        <b>${open ? '' : 'Locked · '}${esc(c.name)}</b>
        <small>${esc(c.blurb)}</small>
      </button>`;
    }).join('');
    const parGate = Ledger.par3Playable();
    const parCourses = COURSES.map((c) => {
      const trackOpen = Save.isCourseUnlocked(c.id, 'normal');
      const open = parGate && trackOpen;
      const tag = !parGate ? 'Members · ' : trackOpen ? '' : 'Locked · ';
      const note = !parGate ? 'Closed to non-members.' : esc(c.blurb);
      return `<button type="button" class="fc-course" data-course="${c.id}" data-track="par3" ${open ? '' : 'disabled'}>
        <b>${tag}${esc(c.name)}</b>
        <small>${note}</small>
      </button>`;
    }).join('');
    play.innerHTML = `
      <section class="fc-panel">
        <div class="fc-sign open">Trick shot · open</div>
        <p class="fc-blurb">The free nine. Retry keeps the hole. Hardcore is one miss and the run is over. A stamped card can be replayed and verified.</p>
        <div class="fc-modes">
          <button type="button" class="fc-mode" data-mode="hard">Retry</button>
          <button type="button" class="fc-mode" data-mode="hardcore">Hardcore</button>
        </div>
        <div class="fc-courses">${trickCourses}</div>
        <button type="button" class="btn gold" id="fcPlayTrick">Play this nine</button>
      </section>
      <section class="fc-panel fc-par ${parGate ? 'open' : 'locked'}">
        <div class="fc-sign ${parGate ? 'par' : 'shut'}">${parGate ? 'Par 3 · open' : 'Par 3 · members'}</div>
        <p class="fc-blurb">${parGate
          ? 'Free for everyone until the mint. Strokes, gathering, the bag, the shop, and a chest. Pete is keeping the card.'
          : 'Closed to non-members ahead of the mint. The preview card below is only a way in for testing.'}</p>
        <div class="fc-courses">${parCourses}</div>
        <button type="button" class="btn teal" id="fcPlayPar" ${parGate ? '' : 'disabled'}>Play par 3</button>
        ${PAR3_MEMBERS_ONLY ? `<button type="button" class="fc-preview" id="fcPreview" aria-pressed="${member ? 'true' : 'false'}">
          ${member ? 'Preview card is up · put it away' : 'Hold up a member card (preview)'}
        </button>
        <p class="fc-note">Membership is not live. This preview is the test door while Par 3 is members-only.</p>` : '<p class="fc-note">Open to every player. The members-only switch stays off until just before the mint.</p>'}
      </section>`;
    let course = Save.courseId || 'training';
    if (!Save.isCourseUnlocked(course, 'hard')) course = 'training';
    let mode = (game.mode && game.mode.id) || 'hard';
    if (mode === 'normal') mode = 'hard';
    const mark = () => {
      play.querySelectorAll('.fc-course').forEach((btn) => {
        const on = btn.dataset.course === course && ((btn.dataset.track === 'par3') === (mode === 'normal'));
        btn.classList.toggle('on', on && !btn.disabled);
      });
      play.querySelectorAll('.fc-mode').forEach((btn) => btn.classList.toggle('on', btn.dataset.mode === mode && mode !== 'normal'));
    };
    mark();
    play.querySelectorAll('.fc-mode').forEach((btn) => btn.addEventListener('click', () => { mode = btn.dataset.mode; mark(); }));
    play.querySelectorAll('.fc-course').forEach((btn) => btn.addEventListener('click', () => {
      if (btn.disabled) return;
      course = btn.dataset.course;
      if (btn.dataset.track === 'par3') mode = 'normal';
      else if (mode === 'normal') mode = 'hard';
      mark();
    }));
    const go = $('fcPlayTrick');
    if (go) go.addEventListener('click', () => { if (mode === 'normal') mode = 'hard'; game.playOfficial(course, mode); });
    const par = $('fcPlayPar');
    if (par) par.addEventListener('click', () => { if (Ledger.par3Playable()) game.playOfficial(course, 'normal'); });
    const preview = $('fcPreview');
    if (preview) preview.addEventListener('click', () => { Ledger.setMemberPreview(!Ledger.memberPreview()); paintCounter(game); });
  }

  const cork = $('fcCork');
  if (cork) {
    const pins = board.length
      ? board.map((row) => `<article class="fc-pin"><b>${esc(row.name)}</b><span>${esc(modeLabel(row.mode))} · ${row.mode === 'hardcore' ? `${row.cleared} cleared` : `${row.total} attempts`}${row.stars ? ` · ★ ${row.stars}` : ''}</span></article>`).join('')
      : '<article class="fc-pin"><b>The board is bare</b><span>Verified free-course cards get a pin. Yours shows up after a replay matches.</span></article>';
    const canEnter = qualifies;
    const entered = account.tournament && account.tournament.status === 'stub';
    cork.innerHTML = `
      <div class="fc-corkhead">Corkboard</div>
      <div class="fc-pins">${pins}</div>
      <article class="fc-tourn">
        <b>Free Open Trick-Shot</b>
        <p>Entry wants a verified score on the free course. The rules themselves are not posted yet.</p>
        <button type="button" class="btn small gold" id="fcEnter" ${canEnter && !entered ? '' : 'disabled'}>${entered ? 'Name is on the sheet' : 'Enter'}</button>
        <p class="fc-note">${canEnter ? (entered ? 'Stub only. Nobody is scoring the tournament yet.' : 'You can put your name down. Play still waits on the rules.') : 'No verified free-course card yet, so the sheet stays blank.'}</p>
      </article>`;
    const enter = $('fcEnter');
    if (enter) enter.addEventListener('click', () => { Ledger.enterTournament(); paintCounter(game); });
  }

  const wait = $('fcWait');
  if (wait) {
    const on = account.waitlist;
    wait.innerHTML = `
      <div class="fc-slip">
        <b>Mint waitlist</b>
        <p>${on ? `You're on Pete's list, ${esc(on.name)}, since ${esc(on.at.slice(0, 10))}.` : 'Pre-mint. A name on the list. No wallet, no payment.'}</p>
        <button type="button" class="btn small teal" id="fcWaitBtn" ${on ? 'disabled' : ''}>${on ? 'On the list' : 'Put my name on the list'}</button>
      </div>`;
    const btn = $('fcWaitBtn');
    if (btn) btn.addEventListener('click', () => { Ledger.signWaitlist(); paintCounter(game); });
  }

  const mint = $('fcMint');
  if (mint) {
    mint.innerHTML = `
      <div class="fc-later">
        <b>After the mint</b>
        <button type="button" class="fc-laterbtn" id="fcWallet" disabled>Link a wallet · later</button>
        <p>Play and the scorebook do not need a wallet. ${account.wallet && account.wallet.linked ? 'Linked.' : 'Not linked.'}</p>
        <div class="fc-tag ${member ? 'on' : ''}">${member ? 'MEMBER · PREVIEW' : 'Member tag · after the mint'}</div>
        ${PAR3_MEMBERS_ONLY ? '' : `<button type="button" class="fc-laterbtn" id="fcTagPreview">${member ? 'Hide the member tag preview' : 'Preview the member tag'}</button>
        <p>Tag preview only. It does not open or close Par 3.</p>`}
      </div>`;
    const tag = $('fcTagPreview');
    if (tag) tag.addEventListener('click', () => { Ledger.setMemberPreview(!Ledger.memberPreview()); paintCounter(game); });
  }

  const sync = $('fcSync');
  if (sync) sync.textContent = Ledger.syncLabel();
}

export function bindCounter(game) {
  const tap = (id, fn) => {
    const el = $(id);
    if (!el || el.dataset.bound) return;
    el.dataset.bound = '1';
    el.addEventListener('click', (e) => { e.preventDefault(); game.audio.init(); game.audio.ui(); fn(); });
  };
  tap('fcBag', () => game.openBag());
  tap('fcShop', () => game.openShop());
  tap('fcResults', () => game.openResults());
  tap('fcHoles', () => game.openSelect());
  tap('fcSet', () => game.openSettings());
}
