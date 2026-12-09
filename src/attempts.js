// Only the current tab holds pilot data. A download is always an explicit user action.
export function createAttempts(storage, now = () => performance.now()) {
  const key = 'hangar:attempts:v1';
  let history = [];
  try {
    const saved = JSON.parse(storage?.getItem(key) || '[]');
    if (Array.isArray(saved)) {
      history = saved.filter(row => row?.route && Number.isInteger(row.retry) &&
        row.stages && typeof row.stages === 'object' && Object.values(row.stages).every(Number.isFinite)).slice(-80);
    }
  } catch { /* Storage may be disabled in an embedded browser. */ }
  let current = null, since = null;
  function save() {
    try { storage?.setItem(key, JSON.stringify(history)); } catch { /* In-memory export still works. */ }
  }
  function accrue() {
    if (current && since !== null) {
      const end = now();
      current.stages[current.phase] += Math.max(0, end-since)/1000;
      since = end;
    }
  }
  function finish(outcome) {
    if (!current) return;
    accrue(); current.outcome = outcome; current = null; since = null; save();
  }
  function start(route, phase, retry) {
    finish(retry ? '重试' : '退出');
    const previous = history.at(-1);
    current = {route: route.id, name: route.name, version: route.version, phase,
      retry: retry && previous?.route === route.id ? previous.retry + 1 : 0,
      outcome: '进行中', stages: {[phase]: 0}};
    history.push(current); history = history.slice(-80); since = now(); save();
  }
  function update(phase, active, collision) {
    if (!current) return;
    if (phase === 'obstructed' && collision) current.collision = {...collision};
    if (current.phase !== phase) {
      accrue(); current.phase = phase; current.stages[phase] ??= 0; save();
    }
    if (phase === 'complete' || phase === 'obstructed') { finish(phase === 'complete' ? '交付完成' : '碰柱'); return; }
    if (!active && since !== null) { accrue(); since = null; save(); }
    else if (active && since === null) since = now();
  }
  // An entry left active by a previous document ended without a normal exit.
  for (const item of history) if (item.outcome === '进行中') item.outcome = '中断';
  return {start, update, finish, get available(){return history.length > 0;},
    recent(limit) { accrue(); return history.slice(-limit).reverse().map(row=>({...row,stages:{...row.stages}})); },
    get count(){return history.length;},
    export() { accrue(); save(); return JSON.stringify({format:1, attempts:history}, null, 2); }};
}
