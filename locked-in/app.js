import {DAY, BLOCK, START, END, dateKey, fresh, validate, calendar, settle, eligible, startBlock, toggleOff, summary, dayScore, potential, weight} from './engine.js?v=0b736f193e';
import {PrivateLog} from './github.js?v=32e0b309ff';
const $ = id => document.getElementById(id);
const STATE = 'locked-in.2026-11-28.state', REPO = 'locked-in.2026-11-28.repository';
const fmt = (n, digits = 2) => n.toLocaleString('en-IN', {maximumFractionDigits: digits});
const signed = n => (n > 0 ? '+' : '') + fmt(n);
const pad = n => String(n).padStart(2, '0');
const stamp = (ms, options = {day:'numeric', month:'short'}) => new Intl.DateTimeFormat('en-GB', {...options, timeZone:'UTC'}).format(ms);
const duration = ms => { const n = Math.max(0, Math.ceil(ms / 1000)); return pad(Math.floor(n / 60)) + ':' + pad(n % 60); };
const read = () => {const raw = localStorage.getItem(STATE); return raw ? validate(JSON.parse(raw)) : fresh();};
let state, remote = null, busy = false, selected = null, lastSignature = '', lastPoll = 0, pollError = '', milestoneError = '';
let queue = Promise.resolve(), messageTimer, discardTarget = null;
const pref = () => localStorage.getItem(REPO) || '';
function notify(text) { $('notice').textContent = text; $('notice').hidden = false; clearTimeout(messageTimer); messageTimer = setTimeout(() => $('notice').hidden = true, 6500); }
function persist(s) { localStorage.setItem(STATE, JSON.stringify(s)); state = s; }
function enqueue(fn) {
  const work = () => navigator.locks ? navigator.locks.request(STATE, fn) : fn();
  const task = queue.then(work, work); queue = task.catch(() => {}); return task;
}
function paint(now = Date.now(), force = false) {
  const signature = JSON.stringify(state) + dateKey(now) + selected + pref() + !!remote + pollError + milestoneError;
  if (signature !== lastSignature || force) {
    lastSignature = signature;
    const s = summary(state, now), day = s.today, count = day?.b || 0;
    const upcoming = now < START, off = state.off.includes(dateKey(now)), left = Math.min(105, Math.max(0, Math.ceil((END-now)/DAY)));
    const date = stamp(upcoming ? START : now, {weekday:'short', day:'numeric', month:'long', year:'numeric'});
    $('day-date').textContent = date + (upcoming ? ' · Day 1 opens at 5:30 a.m. IST' : day ? ' · Working day ' + day.d + ' of 100' : off ? ' · Reserved off-day' : ' · Scored challenge complete');
    $('days-left').textContent = left;
    $('tally').textContent = count;
    $('tiles').replaceChildren(...Array.from({length:16}, (_,i) => {
      const tile = document.createElement('span');
      tile.className = 'tile ' + (i < count ? 'done' : i === count && (upcoming || day) ? 'next' : '');
      tile.textContent = i < count ? '✓' : pad(i + 1);
      tile.setAttribute('aria-label', 'Block ' + (i+1) + (i<count ? ' complete' : ' incomplete')); return tile;
    }));
    const mins = count * 25;
    $('focused').textContent = (mins >= 60 ? Math.floor(mins/60)+'h ' : '') + (mins % 60)+'m';
    $('projected-label').textContent = count === 16 ? 'Earned today' : count ? 'If the day closed now' : 'Full-day potential';
    $('projected').textContent = day || upcoming ? signed(count ? dayScore(day.d, count) : weight(day?.d || 1)) + ' pts' : '—';
    $('score').textContent = fmt(s.score);
    $('streak').textContent = s.streak + (s.streak === 1 ? ' day' : ' days');
    $('level').textContent = s.highest + ' / 10';
    $('next-level').textContent = s.highest === 10 ? 'All ten levels unlocked.' : fmt(potential((s.highest+1)*10) - s.score) + ' points to unlock Level ' + (s.highest+1);
    $('grid-count').textContent = s.closed + ' / 100 closed';
    $('off-count').textContent = state.off.length + '/5';
    const chosen = s.rows.find(r=>r.d === selected) || day || (upcoming ? s.rows[0] : s.rows.find(r=>r.t > now) || s.rows.at(-1));
    $('grid').replaceChildren(...s.rows.map(r => {
      const cell = document.createElement('button');
      const current = day?.d === r.d;
      const kind = r.closed ? r.b === 16 ? 'full' : r.b < 12 ? 'miss' : 'b'+r.b : current ? 'today' : '';
      cell.className = 'cell ' + kind + (chosen.d === r.d ? ' selected':'');
      cell.textContent = r.closed ? r.b === 16 ? '✓' : r.b < 12 ? '×' : r.b : current ? '·' : '';
      cell.title = detail(r, now); cell.setAttribute('aria-label',cell.title);
      cell.setAttribute('aria-pressed',String(chosen.d === r.d)); cell.dataset.day = r.d;
      return cell;
    }));
    $('day-detail').textContent = detail(chosen, now);
    $('level-list').replaceChildren(...Array.from({length:10}, (_,i) => {
      const li = document.createElement('li'), small = document.createElement('small');
      li.textContent = (s.highest > i ? '✓ ' : '') + 'Level ' + (i+1);
      small.textContent = fmt(potential((i+1)*10)) + ' pts'; li.append(small); return li;
    }));
    draw(s);
    const booked = state.off.slice().sort();
    $('off-list').replaceChildren(...booked.map(k => {
      const li = document.createElement('li'); li.textContent = stamp(Date.parse(k),{weekday:'short',month:'short',day:'numeric'});
      if(Date.parse(k) > now){const btn=document.createElement('button');btn.className='thin';btn.textContent='Release';btn.dataset.key=k;li.append(btn);}return li;
    }));
    const earliest = Math.max(START, Date.parse(dateKey(now)) + DAY);
    const latest = END - DAY;
    $('off-date').min = dateKey(earliest); $('off-date').max = dateKey(latest);
    if (!$('off-date').value || $('off-date').value < $('off-date').min) $('off-date').value = $('off-date').min;
    $('off-form').querySelector('button').disabled = state.off.length >= 5 || earliest > latest;
    $('sync-label').textContent = remote ? pollError ? 'Sync paused' : milestoneError ? 'Commit pending' : 'Synced' : pref() ? 'Reconnect' : 'Device sync';
    $('repo').placeholder = 'owner/locked-in-log';
    $('disconnect').hidden = !pref();
    $('sync-form').hidden = !!remote;
    $('setup-details').hidden = !!remote;
    $('sync-info').textContent = remote ? 'Connected to ' + remote.repo + '. Your devices share one timer. Each 16-block day earns one completion commit on the default branch.' : pref() ? 'Your saved log is ' + pref() + '. Re-enter its token to resume synced actions on this page.' : 'Your timer and history are saved on this device. Connect the same private GitHub repository on your phone and laptop to share them.';
    $('block-label').textContent = 'Block ' + pad(Math.min(16, count + 1)) + ' / 16';
  }
  const running = state.active !== null, remaining = running ? Math.max(0, state.active + BLOCK - now) : BLOCK;
  const reason = !running ? eligible(state, now) : '';
  const needsToken = !!pref() && !remote;
  $('timer').textContent = duration(remaining);
  $('dial').style.setProperty('--left', (remaining/BLOCK*100) + '%');
  $('timer-status').textContent = running ? remaining > 0 ? 'Focusing' : 'Finishing' : now < START ? 'Scheduled' : reason || 'Ready';
  $('start-text').textContent = needsToken ? 'Reconnect private log' : running ? 'Block in progress' : reason === 'Opens at 5:30 a.m. IST' ? 'Opens at 5:30 a.m.' : reason || 'Start focus block';
  $('start').disabled = busy || (!needsToken && (running || !!reason));
  $('cancel').hidden = !running || remaining === 0 || needsToken;
  let note = now < START ? 'First session opens on 28 November.' : reason === 'Day complete' ? '16 of 16 recorded. Extra work is yours.' : 'Each focus block runs for 25 minutes.';
  if (now >= START && !running && !reason && dateKey(now) !== dateKey(now+BLOCK)) note = 'A block started now counts toward tomorrow.';
  if (running) note = dateKey(state.active) !== dateKey(state.active+BLOCK) ? 'This block counts toward the new challenge day.' : 'You can close the page. The block keeps time.';
  $('timer-note').textContent = pollError || milestoneError || note;
  document.title = running ? duration(remaining) + ' · Locked In' : 'Locked In · Focus tracker';
}
function detail(r, now) {
  const head = 'Day ' + r.d + ' · ' + stamp(r.t) + ' · ';
  return head + (r.closed ? r.b + '/16 · ' + signed(r.delta) + ' pts' : r.t <= now ? r.b + '/16 · In progress' : 'Upcoming');
}
function draw(s) {
  const canvas = $('curve'), box = canvas.getBoundingClientRect(), ratio = Math.min(devicePixelRatio || 1, 2);
  if (!box.width) return;
  canvas.width=box.width*ratio;canvas.height=box.height*ratio;
  const c=canvas.getContext('2d');c.scale(ratio,ratio);
  const w=box.width, h=box.height, points=s.rows.filter(r=>r.closed), low=Math.min(0, ...points.map(r=>r.total));
  const x = d=>5+(w-10)*d/100, y = v=>h-19-(h-27)*(v-low)/(10000-low);
  c.lineWidth=1;c.strokeStyle='#354035';
  for(const val of [0,5000,10000]){c.beginPath();c.moveTo(5,y(val));c.lineTo(w-5,y(val));c.stroke();}
  c.setLineDash([4,4]);c.strokeStyle='#8c9a7e';c.lineWidth=1.6;c.beginPath();
  for(let d=0;d<=100;d++){if(!d)c.moveTo(x(d),y(0));else c.lineTo(x(d),y(potential(d)));}c.stroke();
  c.setLineDash([]);c.strokeStyle='#a7f7ce';c.lineWidth=2.5;c.beginPath();c.moveTo(x(0),y(0));
  for(const r of points)c.lineTo(x(r.d),y(r.total));c.stroke();
  c.fillStyle='#a7f7ce';c.beginPath();c.arc(x(s.closed),y(s.score),3,0,Math.PI*2);c.fill();
  c.font='11px monospace';c.fillStyle='#afbaa9';c.fillText('DAY 1',5,h-3);c.textAlign='right';c.fillText('DAY 100',w-5,h-3);
}
async function milestoneCheck() {
  if (!remote) return;
  try { await remote.milestones(state); milestoneError=''; }
  catch { milestoneError='Completion commit pending. GitHub sync will retry.'; }
}
async function mutate(action=null, quiet=false) {
  return enqueue(async()=>{
    busy=true;paint();
    try {
      if (pref() && !remote) { if (action) throw new Error('Reconnect your private log to make changes.'); return; }
      if (remote && pref() !== remote.repo) { remote=null; throw new Error('Device sync changed in another tab. Reopen Device sync.'); }
      if (remote) {
        persist(await remote.change(action));pollError='';await milestoneCheck();
      } else {
        const next=read();settle(next,Date.now());if(action)action(next);persist(next);
      }
    } catch(e) {
      if(remote)pollError=quiet ? 'Sync paused. Reconnecting to GitHub…' : e.message;
      if(!quiet)throw e;
    } finally {busy=false;lastPoll=Date.now();paint(Date.now(),true);}
  });
}
function openDialog(id) {const el=$(id); if(!el.open)el.showModal();}
function openSync(){
  const owner=location.hostname.endsWith('.github.io') ? location.hostname.split('.')[0] : 'saurav-y179';
  const repo=pref() || owner + '/locked-in-log';
  $('repo').value=repo;
  $('private-link').href='https://github.com/' + repo;
  $('setup-details').open=!remote;
  $('sync-help').textContent=milestoneError || pollError;
  openDialog('sync-dialog');
}
function onError(e){notify(e.message || 'Could not save that change.');}
$('grid').onclick=e=>{const cell=e.target.closest('[data-day]');if(!cell)return; selected=Number(cell.dataset.day);paint(Date.now(),true);$('grid').querySelector('[data-day="'+selected+'"]').focus({preventScroll:true});};
$('start').onclick=()=>{if(pref()&&!remote){openSync();return;}const captured=Date.now();void mutate(s=>startBlock(s,captured)).catch(onError);};
$('cancel').onclick=()=>{discardTarget=state.active;openDialog('discard-dialog');};
$('discard-yes').onclick=()=>{const original=discardTarget;$('discard-dialog').close();void mutate(s=>{if(s.active===original)s.active=null;}).catch(onError);};
$('open-levels').onclick=()=>openDialog('levels-dialog');
$('open-off').onclick=()=>{ $('off-help').textContent=''; openDialog('off-dialog');};
$('off-form').onsubmit=async e=>{e.preventDefault();const key=$('off-date').value;try{await mutate(s=>toggleOff(s,key,Date.now(),true));$('off-help').textContent='Reserved '+key+'.';}catch(err){$('off-help').textContent=err.message;}};
$('off-list').onclick=async e=>{const key=e.target.closest('button')?.dataset.key;if(!key)return;try{await mutate(s=>toggleOff(s,key,Date.now(),false));$('off-help').textContent='Released '+key+'.';}catch(err){$('off-help').textContent=err.message;}};
$('open-sync').onclick=openSync;
$('sync-form').onsubmit=async e=>{
  e.preventDefault();$('connect').disabled=true;$('sync-help').textContent='Connecting…';
  try {
    await enqueue(async()=>{
      const candidate=new PrivateLog($('repo').value.trim(),$('token').value.trim());
      await candidate.connect();
      const hadRepo=pref(), local=read();
      if(hadRepo && hadRepo.toLowerCase()!==candidate.repo.toLowerCase()) throw new Error('Disconnect the previous repository before switching logs.');
      const initial=hadRepo || $('use-remote').checked ? null : local;
      const next=await candidate.change(null,initial);
      localStorage.setItem(REPO,candidate.repo);persist(next);remote=candidate;
      pollError='';$('token').value='';$('remote-choice').hidden=true;$('use-remote').checked=false;
      await milestoneCheck();$('sync-help').textContent=milestoneError || 'Connected. The timer is shared across signed-in devices.';
      lastPoll=Date.now();paint(Date.now(),true);
    });
  } catch(err){$('sync-help').textContent=err.message;if(err.message.includes('independent records'))$('remote-choice').hidden=false;}
  finally{$('connect').disabled=false;}
};
$('disconnect').onclick=()=>enqueue(async()=>{remote=null;localStorage.removeItem(REPO);pollError='';milestoneError='';$('sync-help').textContent='Disconnected. Your last synced record stays on this device.';paint(Date.now(),true);}).catch(onError);
$('backup').onclick=()=>{const url=URL.createObjectURL(new Blob([JSON.stringify(state,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='locked-in-'+dateKey(Date.now())+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
for(const el of document.querySelectorAll('dialog')){el.querySelectorAll('.close').forEach(b=>b.onclick=()=>el.close());el.addEventListener('click',e=>{if(e.target===el){const r=el.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)el.close();}});}
function tick() {
  const now=Date.now();
  if(!busy && (!pref()||remote) && ((state.active!==null && now>=state.active+BLOCK && (!pollError||now-lastPoll>20000)) || (remote && !document.hidden && now-lastPoll>20000))) {
    void mutate(null,true);
  } else paint(now);
}
try {
  state=read();if(!pref()){settle(state,Date.now());persist(state);}paint(Date.now(),true);
  window.addEventListener('storage',e=>{if(e.key===STATE||e.key===REPO){state=read();if(remote?.repo!==pref())remote=null;paint(Date.now(),true);}});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden){lastPoll=0;tick();}});
  window.addEventListener('resize',()=>draw(summary(state,Date.now())));
  setInterval(tick,500);
} catch(e){$('start').disabled=true;$('timer-note').textContent='Device storage is unavailable or unreadable. Open in a browser with site storage enabled.';notify(e.message);}
