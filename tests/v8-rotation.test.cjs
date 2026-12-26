const assert = require('node:assert/strict');
const {test} = require('node:test');
const {V8Rotation: roster} = require('../v8/local/rotation.js');

const templates = ['morning','afternoon'].map(id => ({id, name:id, workHours:8}));
const staff = n => Array.from({length:n}, (_,i) => ({
  id:String(i), name:'Staff ' + i, start:'2026-01-01', offDays:[], leaveRequests:[], hourlyRate:0,
}));
const month = () => Array.from({length:31}, (_,i) => ({
  date:'2026-12-' + String(i+1).padStart(2,'0'), fullDate:new Date(2026,11,i+1), shifts:[],
}));
function simulate(people, mode) {
  const days = month();
  const {shifts, filled, total} = roster.generate(days, people, templates, mode);
  days.forEach((day,i) => { day.shifts=shifts[i]; });
  const result = roster.review(days,people);
  assert.equal(total,62);
  assert.equal(result.missing, total-filled);
  assert.deepEqual(result.conflicts,[]);
  assert.deepEqual(result.over,[]);
  return {days, ...result};
}

test('empty department cannot report a complete roster', () => {
  const result = simulate([], 'balance-pay');
  assert.equal(result.missing,62);
  assert.ok(result.errors.length);
});
for (const mode of ['2','balance-pay']) test(mode + ' leaves gaps when two people need breaks', () => {
  const result = simulate(staff(2),mode);
  assert.ok(result.missing >= 8 && result.missing <= 10);
  assert.ok(result.stats.every(s => s.off >= 4 && s.longest <= 6));
  assert.ok(result.days.every(day => day.shifts.some(s => s.empId !== 'none')));
});
for (const mode of ['3','balance-pay']) test(mode + ' covers 62 slots with three regulars', () => {
  const result = simulate(staff(3), mode);
  assert.equal(result.missing,0);
  assert.ok(result.stats.every(s => s.worked >= 20 && s.worked <= 21));
});
for (const mode of ['2','3','balance-pay']) test(mode + ' respects hire dates, leave, days off and adjacent confirmed periods', () => {
  const people = staff(3);
  Object.assign(people[0], {before:6, after:6, offDays:[0,2]});
  Object.assign(people[1], {start:'2026-12-05',end:'2026-12-22'});
  people[2].leaveRequests = ['2026-12-09','2026-12-10'];
  const {days} = simulate(people,mode);
  for (const [index,day] of days.entries()) {
    const ids = day.shifts.map(s => s.empId);
    if (index === 0 || index === 30 || [0,2].includes(day.fullDate.getDay())) assert.ok(!ids.includes('0'));
    if (index < 4 || index > 21) assert.ok(!ids.includes('1'));
    if (index === 8 || index === 9) assert.ok(!ids.includes('2'));
  }
});
test('review counts work days once, detects edits and includes both adjacent rounds', () => {
  const people = staff(2);
  people[0].before = 4;
  people[1].after = 5;
  const {days} = simulate(people,'2');
  days.forEach(day => day.shifts.forEach((s,i) => { s.empId=String(i); }));
  const result = roster.review(days,people);
  assert.deepEqual(result.over.map(p => p.longest), [35,36]);
  assert.deepEqual(result.stats.map(p => p.off), [0,0]);
  days[0].shifts.push({...days[0].shifts[0],isExtra:true});
  days[1].shifts[1].hrs=0;
  people[0].leaveRequests=['2026-12-03'];
  const edited = roster.review(days,people);
  assert.equal(edited.conflicts.length,3);
  assert.equal(edited.stats[0].worked,31);
  assert.equal(edited.total,62);
});
test('incomparable hourly rates do not starve the hourly worker', () => {
  const people = staff(3);
  people[0].hourlyRate=100;
  const result=simulate(people,'balance-pay');
  assert.ok(result.stats.every(s => s.worked>=20));
});
