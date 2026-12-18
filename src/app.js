import {seed,validate,compare,complete,updateGrid,time,money,costNaira,duration,MAX_JOBS} from './planner.js';

const app=document.querySelector('#app'), modal=document.querySelector('#modal'), live=document.querySelector('#announcement');
const KEY='powerbatch-day-v1';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const clock=n=>n===1440?'12:00 am':(Math.floor(n/60)%12||12)+':'+String(n%60).padStart(2,'0')+' '+(n<720?'am':'pm');
const minutes=s=>{if(!/^\d{2}:\d{2}$/.test(s))return NaN;const[h,m]=s.split(':').map(Number);return h*60+m;};
const price=c=>money(costNaira(c));
const unit=(n,s)=>n+' '+s+(n===1?'':'s');
let storageProblem=false, loadedProblem=false;
function load(){
  try{const raw=localStorage.getItem(KEY);if(raw)return validate(JSON.parse(raw));}
  catch{loadedProblem=true;}
  return seed();
}
let state=load(), result, toastTimer;
function save(next,message){
  state=validate(next);
  try{localStorage.setItem(KEY,JSON.stringify(state));storageProblem=false;}
  catch{storageProblem=true;}
  render();
  if(message)announce(message);
}
function announce(message){
  live.textContent=message;document.querySelector('.notice')?.remove();
  const notice=document.createElement('div');notice.className='notice';notice.textContent=message;notice.setAttribute('aria-hidden','true');document.body.append(notice);
  clearTimeout(toastTimer);toastTimer=setTimeout(()=>notice.remove(),3800);
}
function sourceName(b){return b.source==='generator'?'Generator':b.status==='assumed'?'Expected grid':'Grid power';}
function sourceClass(b){return b.source==='generator'?'generator':b.status==='assumed'?'assumed':'confirmed';}
function canFinish(first){return first && first.status!=='assumed' && first.start<=Math.ceil(state.energy.now/5)*5;}
function story(p){
  const first=p.blocks[0], now=state.energy.now;
  if(!state.jobs.length) return {title:state.completed.length?'That’s the work done for today.':'A fresh day starts here.',desc:state.completed.length?'Everything you recorded as finished is kept below. Add another job if more work comes in.':'Add your first order and tell us what power you have. We’ll work out a plan for you.'};
  if(!first)return {title:'There’s no workable plan yet.',desc:'The available power and working hours cannot fit these jobs. Check your power settings or speak to customers about their deadlines.'};
  const gap=first.start>Math.ceil(now/5)*5;
  const title=gap?('Wait until '+clock(first.start)+' for '+first.name.toLowerCase()+'.'):('Start with '+first.name.toLowerCase()+'.');
  const how=first.status==='assumed'?'The next job is planned for an expected grid window. Wait until the grid is confirmed before starting.':first.source==='generator'?'Use the generator for '+unit(first.end-first.start,'minute')+'.':'Use the available grid power for '+unit(first.end-first.start,'minute')+'.';
  const gridJobs=p.blocks.filter(b=>b.status==='assumed'&&b.id!==first.id);
  const extra=gridJobs.length?' Hold '+unit(gridJobs.length,'other job')+' for the expected grid window.':p.blocks.length>1?' The rest are arranged below.':'';
  const risk=p.unscheduled.length||p.late.length?' Some customer deadlines still need attention.':'';
  return {title,desc:how+extra+risk};
}
function timeline(p){
  const start=Math.min(state.energy.now,...p.blocks.map(b=>b.start),...state.completed.map(b=>b.start));
  const end=Math.max(start+60,state.energy.end);
  const pct=n=>((n-start)/(end-start)*100);
  const segment=(a,b,cls,label)=>{const low=Math.max(a,start), high=Math.min(b,end);return high<=low?'':`<span class="segment ${cls}" style="left:${pct(low)}%;width:${pct(high)-pct(low)}%" title="${esc(label)} · ${clock(a)}–${clock(b)}">${esc(label)}</span>`;};
  const ticks=Array.from({length:5},(_,i)=>Math.round(start+(end-start)*i/4));
  return `<div class="timeline-scroll" aria-hidden="true"><div class="timeline"><div class="axis">${ticks.map((n,i)=>`<span style="left:${i*25}%">${time(n)}</span>`).join('')}</div><div class="track-label">Grid availability</div><div class="track">${state.energy.windows.map(w=>segment(w.start,w.end,w.status,w.status==='assumed'?'Expected':'Confirmed')).join('')}</div><div class="track-label">Production</div><div class="track jobs">${[...state.completed,...p.blocks].map(b=>segment(b.start,b.end,sourceClass(b),b.name)).join('')}</div></div></div>`;
}
function render(){
  result=compare(state);
  const {plan:p,immediate,safe,comparable,saving}=result, first=p.blocks[0], narrative=story(p), e=state.energy;
  const assumed=e.windows.find(w=>w.status==='assumed'&&w.end>e.now);
  const currentGrid=e.windows.some(w=>w.status==='confirmed'&&w.start<=e.now&&w.end>e.now);
  const potential= saving===null?null:costNaira(saving);
  const noPlan=state.jobs.length>0&&!p.blocks.length;
  const heroMoney=noPlan?'—':potential!==null&&potential>0?money(potential):price(p.cost);
  const heroLabel=potential!==null&&potential>0?'Potential energy savings':'Estimated plan cost';
  const heroNote=noPlan?'No jobs fit the current power and hours.':potential!==null&&potential>0?(p.conditional?'If the expected grid window arrives.':'Against doing the ready jobs immediately.'):(potential===0?'No energy cost difference under these settings.':'For the work shown in this plan.');
  const total=p.total, risk=p.unscheduled.length+p.late.length, orders=state.jobs.length;
  const historyCost=state.completed.reduce((n,c)=>n+c.cost,0);
  const max=Math.max(p.cost,immediate.cost,1);
  app.innerHTML=`
    <section class="intro">
      <div><p class="eyebrow">Your shop · Today</p><h1>${orders?esc(unit(orders,'job'))+' to finish today.':'Your workday.'}</h1><p class="lead">${currentGrid?'Grid power is confirmed.':'No confirmed grid power right now.'}</p></div>
      <div class="intro-actions"><span class="clock">Planning time · ${clock(e.now)}</span><button class="button primary" data-action="new" ${orders>=MAX_JOBS?'disabled':''}>+ Add a job</button></div>
    </section>
    ${loadedProblem||storageProblem?`<p class="warning" role="status">${loadedProblem?'The saved plan could not be read; the sample was restored.':'Changes may not be saved on this device.'}</p>`:''}
    <section class="hero" aria-labelledby="next-action">
      <div><p class="eyebrow">Your next move</p><h2 id="next-action">${esc(narrative.title)}</h2><p class="hero-description">${esc(narrative.desc)}</p>
        <div class="hero-actions">${canFinish(first)?`<button class="button light" data-action="finish">✓ Mark job finished</button>`:!orders?`<button class="button light" data-action="new">+ Add first job</button>`:`<button class="button light" data-action="settings">Update power &amp; time</button>`}${canFinish(first)?'<button class="button outline-light" data-action="settings">Power settings</button>':''}</div>
      </div>
      <div class="hero-side"><span class="hero-side-label">${heroLabel}</span><strong class="hero-side-number">${heroMoney}</strong><p class="hero-side-note">${heroNote}</p><div class="hero-side-divider"></div><p class="hero-side-note secondary-metric">${total?`<strong style="color:#f9f9f1">${p.onTime}/${total} orders on time</strong> ${p.conditional?'in this conditional plan':'under these settings'}`:'<strong style="color:#f9f9f1">No orders yet</strong> Add a job to start planning.'}</p></div>
    </section>
    <section class="power-strip ${assumed?'assumed':''}">
      <div class="power-info"><span class="power-symbol" aria-hidden="true">↯</span><div><strong>${assumed?'Power check at '+clock(Math.max(e.now,assumed.start)):currentGrid?'Grid power confirmed':'No confirmed grid window'}</strong><p>${assumed?'You’ve allowed for grid power from '+clock(assumed.start)+' to '+clock(assumed.end)+'. Confirm what actually happens.':currentGrid?'Your plan can use the confirmed window.':'The plan uses the generator only if it is available.'}</p></div></div>
      <div class="power-actions">${assumed?`<button class="button subtle" data-action="arrived">Grid came on</button><button class="button subtle" data-action="failed">Still no power</button>`:`<button class="button subtle" data-action="settings">Update power</button>`}</div>
    </section>
    <div class="main-grid">
      <section class="panel" aria-labelledby="schedule-title"><div class="panel-header"><div><h2 id="schedule-title">The order of work</h2><p>${p.blocks.length?esc(unit(p.blocks.length,'job'))+' in the plan':'Nothing scheduled yet'}</p></div><span class="source-tag ${risk?'late':p.conditional?'assumed':'confirmed'}">${risk?unit(risk,'at-risk job'):p.conditional?'Conditional plan':'Plan ready'}</span></div>
        ${p.blocks.length?timeline(p):''}
        <div class="plan-list">${p.blocks.length?p.blocks.map(b=>`<div class="plan-row"><span class="plan-time">${time(b.start)}–${time(b.end)}</span><span class="plan-name">${esc(b.name)}<small>${b.onTime?'Due '+clock(b.due):'Late · due '+clock(b.due)} · ${b.end-b.start} min</small></span><span class="source-tag ${sourceClass(b)}">${sourceName(b)}</span></div>`).join(''):`<div class="empty"><h3>${orders?'These jobs don’t fit the current constraints.':'All clear.'}</h3>${orders?'Change the power or working-time settings to see whether a plan becomes possible.':'Add the next customer order when it comes in.'}</div>`}</div>
        ${p.unscheduled.length?`<p class="warning"><strong>Not scheduled:</strong> ${p.unscheduled.map(j=>esc(j.name)).join(', ')}. There is not enough compatible time and power.</p>`:''}
        ${p.late.length?`<p class="warning"><strong>After the deadline:</strong> ${p.late.map(b=>esc(b.name)).join(', ')}. Speak with these customers before confirming delivery.</p>`:''}
        ${p.conditional?`<div class="info">The striped blue blocks depend on the expected grid window. They are not an electricity forecast.</div>`:''}
      </section>
      <section class="panel" aria-labelledby="orders-title"><div class="panel-header"><div><h2 id="orders-title">Your jobs</h2><p>${orders} pending · ${state.completed.length} finished</p></div><button class="button subtle small" data-action="new" ${orders>=MAX_JOBS?'disabled':''}>+ Add</button></div>
        <div class="orders-list">${orders?state.jobs.slice().sort((a,b)=>a.due-b.due).map(j=>`<div class="order-row"><div class="order-main"><strong>${esc(j.name)}</strong><p class="order-meta">${j.minutes} min · <span class="${p.unscheduled.some(x=>x.id===j.id)||p.late.some(x=>x.id===j.id)?'warn':''}">Due ${clock(j.due)}</span>${j.ready>e.now?' · Ready '+clock(j.ready):''}</p></div><button class="edit" data-action="edit" data-id="${esc(j.id)}" aria-label="Edit ${esc(j.name)}">Edit</button></div>`).join(''):`<div class="empty">No pending orders. Add another when a customer calls.</div>`}</div>
        ${state.completed.length?`<div class="finished-list"><h3>Finished</h3>${state.completed.map(c=>`<div class="completed-row"><span class="check" aria-hidden="true">✓</span><span>${esc(c.name)} · ${clock(c.end)}</span></div>`).join('')}</div>`:''}
        <p class="orders-note">${orders>=MAX_JOBS?'This version supports eight pending jobs. Finish one to add the next.':'Add jobs as they come in. PowerBatch will rearrange the remaining work.'}</p>
      </section>
    </div>
    <section class="panel economics" aria-labelledby="cost-title">
      <div><div class="panel-header"><div><h2 id="cost-title">What this plan could cost</h2><p>Same energy rates and customer orders.</p></div></div>
        <div class="metric-row"><span>Do ready jobs straight away</span><strong>${price(immediate.cost)}</strong></div><div class="bar baseline"><div style="width:${immediate.cost/max*100}%"></div></div>
        <div class="metric-row"><span>PowerBatch plan</span><strong>${price(p.cost)}</strong></div><div class="bar"><div style="width:${p.cost/max*100}%"></div></div>
        <p class="note">On-time orders: ${immediate.onTime}/${total} with immediate work, ${p.onTime}/${total} with this plan. ${comparable?'Both plans schedule the same pending jobs.':'They schedule different jobs, so a direct savings claim would be misleading.'}</p>
      </div>
      <div class="split-note"><h3>${p.conditional?'What if the grid never comes?':'Where the estimate comes from'}</h3>
        ${p.conditional?`<p>Without assumed grid power, a plan using only confirmed sources would cost <strong>${price(safe.cost)}</strong>, with <strong>${safe.onTime}/${total} orders on time</strong>. Update the power check when you know.</p>`:`<p>Generator: <strong>${money(e.generatorRate/100)}/hour</strong> · Grid: <strong>${money(e.gridRate/100)}/hour</strong>. This plan includes ${p.gen} generator minutes.</p>`}
        ${historyCost?`<p>Includes ${price(historyCost)} estimated for work already finished.</p>`:''}
        <details><summary>How we calculate the costs</summary><p>One workstation; jobs are rounded up to five-minute slots, with constant hourly rates. We put on-time completion before cost. Estimates exclude generator start-up, maintenance, materials, labour and other expenses. Savings are not measured profits.</p></details>
      </div>
    </section>
    <div class="bottom-actions"><span>Sample scenario · Nothing here is a real electricity forecast.</span><button class="plain-button" data-action="reset">Reset sample</button></div>`;
}
function openDialog(title,description,body){
  modal.innerHTML=`<div class="modal-inner"><div class="modal-top"><div><h2 id="modal-title">${esc(title)}</h2><p>${esc(description)}</p></div><button type="button" class="close" data-action="close" aria-label="Close dialog">×</button></div>${body}</div>`;
  modal.showModal();
}
function close(){if(modal.open)modal.close();}
function error(message){const node=modal.querySelector('.form-error');if(node)node.textContent=message;}
function fields(id,label,value,type='text',extra=''){return `<div class="field"><label for="${id}">${label}</label><input id="${id}" name="${id}" type="${type}" value="${esc(value)}" ${extra} required></div>`;}
function orderDialog(job){
  if(!job&&state.jobs.length>=MAX_JOBS){announce('Finish a job before adding the next.');return;}
  const ready=job?.ready??state.energy.now, due=job?.due??Math.min(1439,ready+60);
  openDialog(job?'Edit job':'Add a customer job','Tell us what needs doing and when the customer expects it.',
    `<form id="order-form" data-id="${esc(job?.id??'')}">
    ${fields('name','What’s the job?',job?.name??'','text','maxlength="100" placeholder="e.g. Print 200 handouts" autofocus')}
    ${fields('duration','How long will it take? (minutes)',job?.minutes??30,'number','min="1" max="720" step="1"')}
    <div class="two-fields">${fields('ready','Ready from',time(ready),'time')}${fields('due','Due by',time(due),'time')}</div>
    <p class="form-error" role="alert"></p><div class="form-actions">${job?`<button class="button subtle" type="button" data-action="delete" data-id="${esc(job.id)}">Remove job</button>`:''}<button class="button subtle" type="button" data-action="close">Cancel</button><button class="button primary" type="submit">${job?'Save changes':'Add job & replan'}</button></div></form>`);
}
function settings(){
  const e=state.energy,w=e.windows[0], now=e.now===1440?1439:e.now,end=e.end===1440?1439:e.end;
  openDialog('Power & costs','Set the hours and rates for your shop. An expected grid window is only an assumption.',
    `<form id="settings-form"><div class="two-fields">${fields('now','Planning time',time(now),'time')}${fields('end','Finish work by',time(end),'time')}</div>
    <label class="check-field"><input type="checkbox" name="generator" ${e.generator?'checked':''}> Generator available</label>
    <div class="two-fields">${fields('generatorRate','Generator cost (₦/hour)',e.generatorRate/100,'number','min="0" max="1000000" step="0.01"')}${fields('gridRate','Grid cost (₦/hour)',e.gridRate/100,'number','min="0" max="1000000" step="0.01"')}</div>
    <div class="field"><label for="gridStatus">Grid window</label><select id="gridStatus" name="gridStatus"><option value="none" ${!w?'selected':''}>No known window</option><option value="assumed" ${w?.status==='assumed'?'selected':''}>Expected (not confirmed)</option><option value="confirmed" ${w?.status==='confirmed'?'selected':''}>Confirmed available</option></select><small>Only claim confirmed availability if you have verified it for the selected period.</small></div>
    <div class="two-fields" id="grid-fields">${fields('gridStart','Window starts',time(w?.start??Math.min(1439,e.now+60)),'time')}${fields('gridEnd','Window ends',time(Math.min(1439,w?.end??e.now+120)),'time')}</div>
    <p class="form-error" role="alert"></p><div class="form-actions"><button class="button subtle" type="button" data-action="close">Cancel</button><button class="button primary" type="submit">Save &amp; replan</button></div></form>`);
  const select=modal.querySelector('#gridStatus');
  const toggle=()=>{const holder=modal.querySelector('#grid-fields');holder.hidden=select.value==='none';holder.querySelectorAll('input').forEach(i=>i.disabled=holder.hidden);};
  select.addEventListener('change',toggle);toggle();
}
function confirmation(title,description,action,label,extra=''){
  openDialog(title,description,`<p class="form-error" role="alert"></p><div class="form-actions"><button class="button subtle" data-action="close">Cancel</button><button class="button primary" data-action="${action}" ${extra}>${label}</button></div>`);
}
document.addEventListener('click',event=>{
  const target=event.target.closest('[data-action]');if(!target)return;
  const action=target.dataset.action,id=target.dataset.id;
  try{
    if(action==='new')orderDialog();
    else if(action==='edit')orderDialog(state.jobs.find(j=>j.id===id));
    else if(action==='settings')settings();
    else if(action==='close')close();
    else if(action==='finish'){
      const b=result.plan.blocks[0];
      if(canFinish(b))confirmation('Has this job finished?',b.name+' · '+clock(b.start)+'–'+clock(b.end)+' on '+sourceName(b).toLowerCase()+'. We’ll record this work and move the planning clock to '+clock(b.end)+'.','confirm-finish','Yes, record as finished');
    }else if(action==='confirm-finish'){const next=complete(state,result.plan.blocks[0]);close();save(next,'Job finished. The remaining work has been replanned.');}
    else if(action==='arrived'||action==='failed'){
      const w=state.energy.windows.find(w=>w.status==='assumed'&&w.end>state.energy.now);if(!w)return;
      close();confirmation(action==='arrived'?'Has the grid come on?':'Still no grid power?', 'This moves the planning clock to '+clock(Math.max(w.start,state.energy.now))+' and replans all unfinished jobs. Only jobs you marked finished will count as completed.',action==='arrived'?'confirm-arrived':'confirm-failed','Update & replan');
    }else if(action==='confirm-arrived'||action==='confirm-failed'){const next=updateGrid(state,action==='confirm-arrived'?'confirmed':'unavailable');close();save(next,action==='confirm-arrived'?'Grid window confirmed. Plan updated.':'Grid unavailable. The remaining work has been replanned.');}
    else if(action==='delete'){const j=state.jobs.find(j=>j.id===id);if(!j)return;close();confirmation('Remove this job?','Remove '+j.name+' from the pending queue and recalculate the plan.','confirm-delete','Remove job',`data-id="${esc(id)}"`);}
    else if(action==='confirm-delete'){close();save({...state,jobs:state.jobs.filter(j=>j.id!==id)},'Job removed. Plan updated.');}
    else if(action==='reset')confirmation('Start the example again?','This clears your current changes and restores the three original sample jobs.','confirm-reset','Reset example');
    else if(action==='confirm-reset'){close();loadedProblem=false;save(seed(),'Sample restored.');}
  }catch(e){if(modal.open)error(e.message);else announce(e.message);}
});
modal.addEventListener('submit',event=>{
  event.preventDefault();const form=event.target,data=new FormData(form);
  try{
    if(form.id==='order-form'){
      const id=form.dataset.id||(globalThis.crypto?.randomUUID?.()??'job-'+Date.now()+'-'+Math.random().toString(36).slice(2));
      const job={id,name:String(data.get('name')).trim(),minutes:Number(data.get('duration')),ready:minutes(data.get('ready')),due:minutes(data.get('due'))};
      const exists=state.jobs.some(j=>j.id===id);
      const next={...state,jobs:exists?state.jobs.map(j=>j.id===id?job:j):[...state.jobs,job]};
      validate(next);close();save(next,exists?'Job updated. Plan recalculated.':'Job added. Your plan is ready.');
    }else if(form.id==='settings-form'){
      const status=data.get('gridStatus');
      const windows=status==='none'?[]:[{start:minutes(data.get('gridStart')),end:minutes(data.get('gridEnd')),status}];
      const next={...state,energy:{now:minutes(data.get('now')),end:minutes(data.get('end')),generator:data.has('generator'),generatorRate:Math.round(Number(data.get('generatorRate'))*100),gridRate:Math.round(Number(data.get('gridRate'))*100),windows}};
      validate(next);close();save(next,'Power settings saved. Plan updated.');
    }
  }catch(e){error(e.message);}
});
modal.addEventListener('click',event=>{if(event.target===modal)close();});
render();
