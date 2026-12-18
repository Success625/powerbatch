/** Pure same-day planner. All times are minutes after midnight; rates are integer kobo/hour. */
export const SLOT = 5;
export const MAX_JOBS = 8;
const roundUp = n => Math.ceil(n / SLOT) * SLOT;
const integer = Number.isInteger;
export const duration = job => roundUp(job.minutes);
export const time = n => String(Math.floor(n / 60)).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0');
export const money = n => '₦' + n.toLocaleString('en-NG', { maximumFractionDigits: 2 });
export const costNaira = numerator => numerator / 6000;

export function validate(state) {
  if (!state || !Array.isArray(state.jobs) || !state.energy || !Array.isArray(state.completed)) throw Error('The saved plan is incomplete.');
  const e = state.energy;
  if (!integer(e.now) || !integer(e.end) || e.now < 0 || e.end > 1440 || e.end < e.now || e.end - e.now > 720) throw Error('Choose a planning window of up to 12 hours today.');
  if (![e.generatorRate, e.gridRate].every(n => integer(n) && n >= 0 && n <= 100000000)) throw Error('Enter valid, non-negative hourly energy costs.');
  if (typeof e.generator !== 'boolean' || !Array.isArray(e.windows)) throw Error('Check the power settings.');
  let previousEnd = -1;
  for (const w of [...e.windows].sort((a,b) => a.start-b.start)) {
    if (!integer(w.start) || !integer(w.end) || w.start < 0 || w.end > 1440 || w.end <= w.start || w.start < previousEnd || !['assumed','confirmed'].includes(w.status)) throw Error('Grid windows must have valid, non-overlapping times.');
    previousEnd = w.end;
  }
  if (state.jobs.length > MAX_JOBS) throw Error('This first version supports up to eight pending jobs.');
  const ids = new Set();
  for (const j of state.jobs) {
    if (typeof j.id !== 'string' || !j.id || ids.has(j.id) || typeof j.name !== 'string' || !j.name.trim() || j.name.length > 100 || !integer(j.minutes) || j.minutes < 1 || j.minutes > 720 || !integer(j.ready) || !integer(j.due) || j.ready < 0 || j.due > 1440 || j.due < j.ready) throw Error('Check each job: a name, valid duration and deadline after its ready time are required.');
    ids.add(j.id);
  }
  for (const c of state.completed) {
    if (!c || typeof c.id !== 'string' || ids.has(c.id) || typeof c.name !== 'string' || !integer(c.start) || !integer(c.end) || c.start < 0 || c.end <= c.start || c.end > e.now || !integer(c.due) || c.due < 0 || c.due > 1440 || !integer(c.cost) || c.cost < 0 || !['generator','grid'].includes(c.source)) throw Error('Completed work must stay in the recorded past.');
    ids.add(c.id);
  }
  return state;
}

function options(job, start, energy, assumed) {
  const end = start + duration(job);
  if (start < job.ready || end > energy.end) return [];
  const sources = [];
  if (energy.generator) sources.push({ source:'generator', status:'confirmed', cost:energy.generatorRate*(end-start) });
  const window = energy.windows.find(w => w.start <= start && w.end >= end && (w.status === 'confirmed' || assumed));
  if (window) sources.push({ source:'grid', status:window.status, cost:energy.gridRate*(end-start) });
  return sources.map(s => ({id:job.id, name:job.name, due:job.due, start, end, ...s, onTime:end<=job.due}));
}
function append(path, block) {
  return { blocks:[...path.blocks, block], onTime:path.onTime + Number(block.onTime), tardiness:path.tardiness+Math.max(0,block.end-block.due), cost:path.cost+block.cost, gen:path.gen+(block.source==='generator'?block.end-block.start:0) };
}
const empty = () => ({blocks:[], onTime:0, tardiness:0, cost:0, gen:0});
// Lexicographic: deadlines first; schedule more work; lateness; estimated cost; deterministic earlier finish.
function better(a,b) {
  if (!b) return true;
  const av=[a.onTime,a.blocks.length,-a.tardiness,-a.cost,-(a.blocks.at(-1)?.end??0)];
  const bv=[b.onTime,b.blocks.length,-b.tardiness,-b.cost,-(b.blocks.at(-1)?.end??0)];
  for(let i=0;i<av.length;i++) if(av[i]!==bv[i]) return av[i]>bv[i];
  // Equally good plans favor earlier-due work and earlier starts.
  for(let i=0;i<a.blocks.length;i++) {
    const x=a.blocks[i],y=b.blocks[i];
    if(x.due!==y.due) return x.due<y.due;
    if(x.start!==y.start) return x.start<y.start;
    if(x.id!==y.id) return x.id<y.id;
  }
  return false;
}
function finalize(path,state) {
  const included=new Set(path.blocks.map(b=>b.id));
  const history=state.completed;
  return {...path, pendingCost:path.cost, cost:path.cost+history.reduce((n,c)=>n+c.cost,0),
    gen:path.gen+history.reduce((n,c)=>n+(c.source==='generator'?c.end-c.start:0),0),
    onTime:path.onTime+history.filter(c=>c.end<=c.due).length,
    total:state.jobs.length+history.length, done:history.length,
    unscheduled:state.jobs.filter(j=>!included.has(j.id)), late:path.blocks.filter(b=>!b.onTime),
    conditional:path.blocks.some(b=>b.status==='assumed')};
}
/** Exact search at five-minute resolution for at most 8 pending jobs. */
export function optimize(state,{allowAssumed=true}={}) {
  validate(state);
  const {jobs,energy}=state;
  const first=roundUp(energy.now), last=Math.floor(energy.end/SLOT)*SLOT;
  if(first>last || !jobs.length) return finalize(empty(),state);
  const count=(last-first)/SLOT;
  const rows=Array.from({length:count+1},()=>new Map());
  rows[0].set(0,empty()); let best=rows[0].get(0);
  const add=(i,mask,path)=>{const old=rows[i].get(mask);if(better(path,old))rows[i].set(mask,path);};
  for(let i=0;i<=count;i++) {
    const at=first+i*SLOT;
    for(const [mask,path] of rows[i]) {
      if(better(path,best)) best=path;
      if(i<count) add(i+1,mask,path);
      for(let j=0;j<jobs.length;j++) if(!(mask&(1<<j))) {
        for(const block of options(jobs[j],at,energy,allowAssumed)) {
          const next=(block.end-first)/SLOT;
          if(next<=count) add(next,mask|(1<<j),append(path,block));
        }
      }
    }
  }
  return finalize(best,state);
}
/** Immediate-work policy: earliest due ready job that can start, cheapest permissible source. */
export function baseline(state,{allowAssumed=true}={}) {
  validate(state);
  const jobs=[...state.jobs].sort((a,b)=>a.due-b.due || a.id.localeCompare(b.id));
  const {energy}=state; let at=roundUp(energy.now), path=empty();
  const remaining=new Set(jobs.map(j=>j.id));
  while(at<energy.end && remaining.size) {
    let selected=null;
    for(const job of jobs) if(remaining.has(job.id)) {
      const sources=options(job,at,energy,allowAssumed).sort((a,b)=>a.cost-b.cost || (a.source==='grid'?-1:1));
      if(sources.length){selected=sources[0];break;}
    }
    if(!selected){at+=SLOT;continue;}
    remaining.delete(selected.id); path=append(path,selected); at=selected.end;
  }
  return finalize(path,state);
}
export function compare(state) {
  const plan=optimize(state), immediate=baseline(state), safe=plan.conditional?optimize(state,{allowAssumed:false}):plan;
  const ids=p=>p.blocks.map(b=>b.id).sort().join('|');
  const comparable=ids(plan)===ids(immediate);
  return {plan,immediate,safe,comparable,saving:comparable?immediate.cost-plan.cost:null};
}
export function complete(state,block) {
  // A completion must be the current valid next block, confirmed by the operator.
  const first=optimize(state).blocks[0];
  if (!first || !block || first.id!==block.id || first.start!==block.start || first.end!==block.end || first.source!==block.source || first.status==='assumed' || first.start>roundUp(state.energy.now)) throw Error('Only the next ready, confirmed-power job can be marked finished.');
  const next={...state,jobs:state.jobs.filter(j=>j.id!==first.id),completed:[...state.completed,{...first}],energy:{...state.energy,now:first.end}};
  return validate(next);
}
export function updateGrid(state,status) {
  const window=state.energy.windows.find(w=>w.status==='assumed' && w.end>state.energy.now);
  if(!window || !['confirmed','unavailable'].includes(status)) throw Error('There is no future assumed grid window to update.');
  const now=Math.max(state.energy.now,window.start);
  const windows=state.energy.windows.flatMap(w=>w!==window?[w]:status==='confirmed'?[{...w,status:'confirmed'}]:[]);
  return validate({...state,energy:{...state.energy,now,windows}});
}
export function seed() {
  return { sample:true, jobs:[
    {id:'a',name:'Urgent documents',minutes:30,ready:540,due:600},
    {id:'b',name:'Project handouts',minutes:40,ready:540,due:750},
    {id:'c',name:'Bulk photocopies',minutes:20,ready:540,due:780}
  ],completed:[],energy:{now:540,end:780,generator:true,generatorRate:180000,gridRate:30000,windows:[{start:660,end:720,status:'assumed'}]}};
}
