import test from 'node:test';
import assert from 'node:assert/strict';
import {seed,compare,optimize,complete,updateGrid,validate,costNaira} from '../src/planner.js';

const cost = p=>costNaira(p.cost);
function assertValidPlan(state,p) {
  for(let i=0;i<p.blocks.length;i++){
    const b=p.blocks[i],j=state.jobs.find(j=>j.id===b.id);
    assert.ok(j && b.start>=Math.max(j.ready,state.energy.now) && b.end<=state.energy.end);
    if(i) assert.ok(p.blocks[i-1].end<=b.start);
    if(b.source==='grid')assert.ok(state.energy.windows.some(w=>w.start<=b.start&&w.end>=b.end&&w.status===b.status));
    else assert.ok(state.energy.generator);
    assert.equal(b.onTime,b.end<=j.due);
  }
  assert.equal(new Set(p.blocks.map(b=>b.id)).size,p.blocks.length);
  assert.equal(p.blocks.length+p.unscheduled.length,state.jobs.length);
}

test('sample shop: three deadlines protected while conditional energy cost drops',()=>{
  const state=seed(), {plan,immediate,safe,comparable,saving}=compare(state);
  assertValidPlan(state,plan);assertValidPlan(state,immediate);
  assert.equal(plan.onTime,3);assert.equal(cost(plan),1200);assert.equal(cost(immediate),2700);
  assert.equal(costNaira(saving),1500);assert.equal(plan.gen,30);assert.equal(immediate.gen,90);
  assert.equal(comparable,true);assert.equal(plan.conditional,true);
  assert.equal(cost(safe),2700);assert.equal(safe.conditional,false);
});
test('grid failure replans only unfinished work and preserves spent energy',()=>{
  let state=seed();state=complete(state,compare(state).plan.blocks[0]);
  const completed=structuredClone(state.completed);
  state=updateGrid(state,'unavailable');
  const {plan,immediate,saving}=compare(state);
  assertValidPlan(state,plan);assert.deepEqual(state.completed,completed);
  assert.equal(state.energy.now,660);assert.equal(plan.blocks.length,2);assert.equal(plan.onTime,3);
  assert.equal(cost(plan),2700);assert.equal(cost(immediate),2700);assert.equal(saving,0);assert.equal(plan.conditional,false);
});
test('confirmed grid window permits completion, but an assumed window does not',()=>{
  let state=seed();state=complete(state,compare(state).plan.blocks[0]);
  assert.throws(()=>complete(state,compare(state).plan.blocks[0]));
  state=updateGrid(state,'confirmed');
  const p=compare(state).plan;assert.equal(p.blocks[0].source,'grid');assert.equal(p.blocks[0].status,'confirmed');
  state=complete(state,p.blocks[0]);assert.equal(state.completed.length,2);
});
test('when there is no power, unmet jobs are visible rather than falsely on time',()=>{
  const state=seed();state.energy.generator=false;state.energy.windows=[];
  const {plan}=compare(state);assert.equal(plan.blocks.length,0);assert.equal(plan.unscheduled.length,3);assert.equal(plan.onTime,0);
});
test('a new urgent order and release times never create overlapping work or invented delivery',()=>{
  const state=seed();state.jobs.push({id:'d',name:'Urgent forms',minutes:45,ready:550,due:580});
  const {plan}=compare(state);assertValidPlan(state,plan);
  const urgent=plan.blocks.find(b=>b.id==='d');assert.ok(!urgent||!urgent.onTime);
  assert.ok(plan.onTime<4);assert.equal(plan.total,4);
});
test('costlier grid does not make the optimizer choose a more expensive equivalent plan',()=>{
  const state=seed();state.energy.gridRate=400000;
  const {plan,immediate}=compare(state);assert.equal(plan.onTime,3);assert.equal(cost(plan),2700);assert.equal(plan.cost,immediate.cost);
  assert.ok(plan.blocks.every(b=>b.source==='generator'));
});
test('short grid window cannot power a longer contiguous job, and an impossible deadline is flagged',()=>{
  const state=seed();state.energy.generator=false;state.energy.windows=[{start:660,end:680,status:'confirmed'}];
  state.jobs=[{id:'x',name:'Long job',minutes:40,ready:540,due:690},{id:'y',name:'Overdue job',minutes:15,ready:540,due:620}];
  const p=optimize(state);assertValidPlan(state,p);assert.deepEqual(p.unscheduled.map(j=>j.id),['x']);assert.equal(p.onTime,0);assert.equal(p.late[0].id,'y');
});
test('reject invalid job and power inputs, while retaining valid overdue work',()=>{
  const state=seed();state.jobs[0].minutes=0;assert.throws(()=>validate(state));
  const bad=seed();bad.energy.gridRate=-1;assert.throws(()=>validate(bad));
  const overdue=seed();overdue.energy.now=630;assert.doesNotThrow(()=>validate(overdue));assert.equal(optimize(overdue).onTime,2);
});
