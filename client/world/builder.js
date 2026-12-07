// Builder: sculpting a character takes a couple of seconds of maths, so it
// runs in a small pool of workers (in the single-file build the worker's
// source is inlined as a string and started from a Blob). If workers are
// unavailable, jobs run on the main thread as generators, a few
// milliseconds a frame (pump()).
import { buildCharacter } from './anatomy.js';
import { meshSculpt } from './sculpt.js';
import { PROPS } from './props3d.js';

let seq = 0;

function spawn() {
  try {
    if (typeof window !== 'undefined' && window.__LB_WORKER) {
      const url = URL.createObjectURL(new Blob([window.__LB_WORKER], { type: 'text/javascript' }));
      return new Worker(url);
    }
    return new Worker(new URL('./buildWorker.js', import.meta.url), { type: 'module' });
  } catch (e) {
    console.warn('build workers unavailable, building on the main thread', e);
    return null;
  }
}

export class Builder {
  constructor() {
    const hc = (typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 4;
    this.n = Math.max(1, Math.min(4, hc - 1));
    this.workers = [];
    this.idle = [];
    this.queue = [];           // { msg, resolve, reject, prio }
    this.pending = new Map();  // job -> { resolve, reject, worker }
    this.cache = new Map();    // key -> Promise
    this.local = null;         // main-thread fallback job in progress
    this.useWorkers = true;
    for (let i = 0; i < this.n; i++) {
      const w = spawn();
      if (!w) { this.useWorkers = false; break; }
      w.onmessage = (e) => this._done(w, e.data);
      w.onerror = (e) => { console.warn('build worker failed; falling back', e.message); this._fail(w); };
      this.workers.push(w); this.idle.push(w);
    }
  }

  get busy() { return this.pending.size + this.queue.length + (this.local ? 1 : 0); }

  character(id, look, q = 1, prio = 0) {
    const key = `c:${id}:${q}:${JSON.stringify(look)}`;
    if (!this.cache.has(key)) this.cache.set(key, this._enqueue({ kind: 'character', id, look, q }, prio));
    else this._bump(key, prio);
    return this.cache.get(key);
  }
  prop(name, prio = 0) {
    const key = `p:${name}`;
    if (!this.cache.has(key)) this.cache.set(key, this._enqueue({ kind: 'prop', name }, prio));
    return this.cache.get(key);
  }

  _bump() { /* queue order is set at enqueue; good enough */ }

  _enqueue(msg, prio) {
    return new Promise((resolve, reject) => {
      const item = { msg: { ...msg, job: ++seq }, resolve, reject, prio };
      // higher priority first, stable
      let i = this.queue.findIndex((q) => q.prio < prio);
      if (i < 0) i = this.queue.length;
      this.queue.splice(i, 0, item);
      this._kick();
    });
  }

  _kick() {
    if (!this.useWorkers) return;
    while (this.idle.length && this.queue.length) {
      const w = this.idle.pop(), it = this.queue.shift();
      this.pending.set(it.msg.job, { ...it, worker: w });
      w.postMessage(it.msg);
    }
  }

  _done(w, data) {
    const p = this.pending.get(data.job);
    this.pending.delete(data.job);
    this.idle.push(w);
    if (p) { if (data.ok) p.resolve(data.result); else { console.error(data.error); p.reject(new Error(data.error)); } }
    this._kick();
  }

  _fail(w) {
    // a worker died (or never started): requeue its job, stop using workers
    for (const [job, p] of this.pending) if (p.worker === w) { this.pending.delete(job); this.queue.unshift(p); }
    this.workers = this.workers.filter((x) => x !== w);
    this.idle = this.idle.filter((x) => x !== w);
    if (!this.workers.length) this.useWorkers = false;
  }

  // main-thread fallback: run queued jobs as generators within a time budget
  pump(budgetMs = 8) {
    if (this.useWorkers) return;
    const end = performance.now() + budgetMs;
    while (performance.now() < end) {
      if (!this.local) {
        const it = this.queue.shift();
        if (!it) return;
        const m = it.msg;
        let gen;
        if (m.kind === 'character') gen = buildCharacter(m.id, m.look, m.q);
        else { const p = PROPS[m.name](); gen = meshSculpt(p.sc, p.min, p.max, p.h); }
        this.local = { it, gen };
      }
      let r;
      try { r = this.local.gen.next(); } catch (e) { this.local.it.reject(e); this.local = null; continue; }
      if (r.done) { this.local.it.resolve(r.value); this.local = null; }
    }
  }
}
