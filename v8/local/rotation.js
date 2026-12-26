// Automatic assignments and the pre-confirmation review share the same day rules.
(function (root) {
  'use strict';
  const limit = 6;
  const available = (e, day) => e.start <= day.date && (!e.end || day.date <= e.end) &&
    !(e.offDays || [e.prefOffDay]).includes(day.fullDate.getDay()) && !e.leaveRequests.includes(day.date);
  const dateLabel = day => day.date.slice(8) + '/' + day.date.slice(5, 7);

  function generate(days, employees, templates, mode) {
    const pool = mode === 'balance-pay' ? employees : employees.slice(0, Number(mode));
    // The planner only has comparable pay estimates for staff with hourly rates.
    const comparePay = pool.every(e => e.hourlyRate > 0);
    const trackers = pool.map((e, i) => ({
      e, i, run: e.before || 0, last: e.lastShift, count: 0, pay: 0,
    }));
    const total = days.length * templates.length;
    let filled = 0;
    const shifts = days.map((day, index) => {
      const finalDay = index === days.length - 1;
      const used = new Set();
      const candidates = trackers.filter(t => available(t.e, day) &&
        t.run + 1 + (finalDay ? t.e.after || 0 : 0) <= limit);
      // With just two regulars, stagger forced breaks rather than leaving both shifts empty.
      if (trackers.length === 2 && candidates.length === 2 &&
          candidates.every(t => t.run === limit - 1) && !finalDay &&
          candidates.every(t => available(t.e, days[index + 1]))) {
        candidates.pop();
      }
      const result = templates.map((template, slot) => {
        const options = candidates.filter(t => !used.has(t) &&
          !(mode === 'balance-pay' && slot === 0 && t.last === templates.at(-1).id));
        const start = (index * (mode === '3' ? 2 : 1) + slot) % trackers.length;
        const rank = t => (t.i - start + trackers.length) % trackers.length;
        options.sort((a, b) => mode === 'balance-pay'
          ? (comparePay ? a.pay - b.pay : 0) || a.count - b.count || a.run - b.run || a.i - b.i
          : rank(a) - rank(b));
        const pick = options[0];
        if (pick) {
          used.add(pick);
          pick.last = template.id;
          pick.count++;
          pick.pay += template.workHours * pick.e.hourlyRate;
          filled++;
        }
        return {
          id: 'base-' + day.date + '-' + slot, templateId: template.id,
          slotName: template.name + ':', empId: pick?.e.id || 'none',
          hrs: template.workHours, isExtra: false,
        };
      });
      for (const t of trackers) {
        if (used.has(t)) t.run++;
        else { t.run = 0; t.last = null; }
      }
      return result;
    });
    return { shifts, filled, total };
  }

  function review(days, employees) {
    let missing = 0, total = 0;
    const errors = new Set();
    const stats = employees.map(e => {
      let run = e.before || 0, longest = 0, worked = 0, eligible = 0, firstOver = '';
      for (const day of days) {
        if (e.start <= day.date && (!e.end || day.date <= e.end)) eligible++;
        const assigned = day.shifts.filter(s => s.empId === e.id);
        if (!assigned.length) { run = 0; continue; }
        const label = e.name + ' · ' + dateLabel(day);
        if (!available(e, day)) errors.add(label + ' ตรงกับวันหยุด วันลา หรืออยู่นอกช่วงจ้าง');
        if (assigned.length > 1) errors.add(label + ' มีกะซ้อนกัน');
        if (assigned.some(s => !(s.hrs > 0))) errors.add(label + ' ต้องระบุชั่วโมงทำงาน');
        worked++;
        run++;
        longest = Math.max(longest, run);
        if (run > limit && !firstOver) firstOver = dateLabel(day);
      }
      if (run && e.after) {
        longest = Math.max(longest, run + e.after);
        if (longest > limit && !firstOver) firstOver = 'ต่อเนื่องถึงรอบถัดไป';
      }
      return { name: e.name, worked, off: Math.max(0, eligible - worked), longest, firstOver };
    });
    for (const day of days) for (const shift of day.shifts) {
      if (shift.isExtra) continue;
      total++;
      if (shift.empId === 'none') missing++;
    }
    const conflicts = [...errors];
    if (missing) errors.add('ยังขาดคน ' + missing + ' กะหลัก กรุณาจัดให้ครบก่อนยืนยัน');
    return { stats, missing, total, conflicts, errors: [...errors], over: stats.filter(s => s.firstOver) };
  }
  root.V8Rotation = { generate, review, available, limit };
})(typeof window === 'undefined' ? module.exports : window);
