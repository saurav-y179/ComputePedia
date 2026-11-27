import {fresh, validate, settle, dateKey, START} from './engine.js?v=0b736f193e';
const BRANCH = 'locked-in-sync-20261128';
const STATE = 'locked-in/state-20261128.json';
const json = value => JSON.stringify(value, null, 2) + '\n';
const b64 = value => btoa(json(value)); // State contains only numeric timestamps and ISO dates.
const exists = s => s.active !== null || s.off.length > 0 || Object.keys(s.days).length > 0;
const conflict = error => [409, 422].includes(error.status);

export class PrivateLog {
  constructor(repo, token) {
    if (!/^[a-z\d-]+\/[a-z\d._-]+$/i.test(repo)) throw new Error('Enter the private repository as owner/name.');
    if (!token.startsWith('github_pat_')) throw new Error('Use a fine-grained token limited to your private log repository.');
    this.repo = repo;
    this.token = token;
    this.sent = new Set();
  }
  async api(path, method = 'GET', body, missing = false) {
    const url = 'https://api.github.com' + (path === '/user' ? path : '/repos/' + this.repo + path);
    const response = await fetch(url, {method, cache: 'no-store', referrerPolicy: 'no-referrer', credentials: 'omit',
      redirect: 'error', signal: AbortSignal.timeout(16000),
      headers: {Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + this.token, 'Content-Type': 'application/json'},
      body: body ? JSON.stringify(body) : undefined});
    if (missing && response.status === 404) return null;
    if (!response.ok) {
      const error = new Error(response.status === 401 ? 'GitHub sign-in expired. Reconnect your private log.' :
        response.status === 403 || response.status === 404 ? 'Check the private repository, token access and Contents permission.' :
        'GitHub could not save this change (' + response.status + '). Try again.');
      error.status = response.status;
      throw error;
    }
    return response.json();
  }
  async connect() {
    const info = await this.api('');
    if (!info.private) throw new Error('Select a private repository for your focus history.');
    this.main = info.default_branch;
    this.user = await this.api('/user');
    if (info.owner.login.toLowerCase() !== this.user.login.toLowerCase()) throw new Error('Choose a private repository owned by your GitHub account.');
    let ref;
    try { ref = await this.api('/git/ref/heads/' + BRANCH, 'GET', null, true); }
    catch(e) { if(e.status === 409) throw new Error('Initialize the private repository with a README, then connect again.'); throw e; }
    if (!ref) {
      let main;
      try { main = await this.api('/git/ref/heads/' + this.main); }
      catch (e) { if (e.status === 409 || e.status === 404) throw new Error('Initialize the private repository with a README, then connect again.'); throw e; }
      try { await this.api('/git/refs', 'POST', {ref: 'refs/heads/' + BRANCH, sha: main.object.sha}); }
      catch(e) { if (!conflict(e) || !(await this.api('/git/ref/heads/' + BRANCH, 'GET', null, true))) throw e; }
    }
  }
  async read() {
    const file = await this.api('/contents/' + STATE + '?ref=' + BRANCH, 'GET', null, true);
    return file ? {record: validate(JSON.parse(atob(file.content))), sha: file.sha} : {record: fresh(), sha: null};
  }
  async change(action, initial = null) {
    for (let i = 0; i < 4; i++) {
      const {record, sha} = await this.read();
      if (initial && sha && exists(initial) && exists(record) && json(initial) !== json(record)) {
        throw new Error('This device and the private log both have independent records. Export this device’s backup, then choose “Use existing private log” to switch.');
      }
      const before = json(record);
      const next = initial && (!sha || !exists(record)) ? structuredClone(initial) : record;
      settle(next, Date.now());
      if (action) action(next);
      if (sha && before === json(next)) return next;
      try {
        await this.api('/contents/' + STATE, 'PUT', {branch: BRANCH, message: 'Sync focus timer', content: b64(next), ...(sha ? {sha} : {})});
        return next;
      } catch(e) { if (!conflict(e) || i === 3) throw e; }
    }
  }
  async milestones(s) {
    for (const [key, ends] of Object.entries(s.days)) {
      if (ends.length !== 16 || this.sent.has(key)) continue;
      const file = 'locked-in/days/' + key + '.json';
      const expected = {challengeStart: dateKey(START), day: key, blocks: 16, focusedMinutes: 400, finishedAt: new Date(ends[15]).toISOString()};
      for (let i = 0; i < 4; i++) {
        const main = await this.api('/git/ref/heads/' + this.main);
        const head = main.object.sha;
        const entry = await this.api('/contents/' + file + '?ref=' + head, 'GET', null, true);
        if (entry) {
          const existing = JSON.parse(atob(entry.content));
          if (existing.finishedAt !== expected.finishedAt || existing.blocks !== 16) throw new Error('A different completion already exists for ' + key + '.');
          this.sent.add(key); break;
        }
        const parent = await this.api('/git/commits/' + head);
        const tree = await this.api('/git/trees', 'POST', {base_tree: parent.tree.sha, tree: [{path: file, mode: '100644', type: 'blob', content: json(expected)}]});
        const identity = {name: this.user.login, email: this.user.id + '+' + this.user.login + '@users.noreply.github.com', date: expected.finishedAt};
        const commit = await this.api('/git/commits', 'POST', {message: 'Locked in · ' + key + ' · 16/16 focus blocks', tree: tree.sha, parents: [head], author: identity, committer: identity});
        try {
          await this.api('/git/refs/heads/' + this.main, 'PATCH', {sha: commit.sha, force: false});
          this.sent.add(key); break;
        } catch(e) { if (!conflict(e) || i === 3) throw e; }
      }
    }
  }
}
