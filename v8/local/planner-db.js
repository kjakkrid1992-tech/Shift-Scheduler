'use strict';

(() => {
  const context = window.parent.mainScheduleContext?.();
  if (!context) return;
  const { db, staff, departments, today, selection, remember } = context;
  const templates = new Map([
    ['เช้า', 'shift_morn'],
    ['บ่าย', 'shift_aft'],
  ]);
  const iso = (date) =>
    [
      date.getFullYear(),
      String(date.getMonth() + 1).padStart(2, '0'),
      String(date.getDate()).padStart(2, '0'),
    ].join('-');
  const period = new Date(
    Number(today.slice(0, 4)),
    Number(today.slice(5, 7)) - (Number(today.slice(8)) < 26 ? 1 : 0),
    1,
  );
  const unwrap = ({ data, error }) => {
    if (error?.message === 'Invalid planned minutes')
      throw new Error('ชั่วโมงทำงานรวมเวลาพักต้องไม่เกินช่วงเวลาของกะ');
    if (error?.message === 'Invalid leave date')
      throw new Error('กรุณาตรวจวันที่ลาและระบุวันที่ในรอบนี้ในรูปแบบ YYYY-MM-DD');
    if (error) throw new Error(error.message);
    return data;
  };
  const baseKey = (day, template) => day + '/' + template;
  const eligible = (employee, day) => employee.start <= day && (!employee.end || employee.end >= day);
  const minutes = (hours) => {
    const value = Number(hours) * 60;
    if (!Number.isInteger(value) || value < 0) throw new Error('กรุณากรอกชั่วโมงให้มีค่าเป็นนาทีเต็ม');
    return value;
  };
  let scope;

  async function readRows(id) {
    return unwrap(
      await db
        .from('shift_assignments')
        .select(
          'id,work_date,shift_template_id,shift_name,planned_minutes,employment_id,is_extra,is_locked',
        )
        .eq('schedule_id', id)
        .order('work_date')
        .order('is_extra')
        .order('id'),
    );
  }

  async function load(year, month, department, versionId) {
    scope = null;
    if (!department) throw new Error('กรุณาเลือกแผนก');
    const start = iso(new Date(year, month - 1, 26));
    const end = iso(new Date(year, month, 25));
    const monthKey = iso(new Date(year, month, 1));
    const payPeriod = unwrap(
      await db.from('pay_periods').select('id').eq('start_date', start).maybeSingle(),
    );
    let schedule = null;
    if (payPeriod) {
      let query = db
        .from('shift_schedules')
        .select('id,status,revision,preferences')
        .eq('period_id', payPeriod.id)
        .eq('department_id', department);
      if (versionId) query = query.eq('id', versionId);
      schedule = unwrap(await query.order('version', { ascending: false }).limit(1).maybeSingle());
    }
    if (versionId && !schedule) throw new Error('ไม่พบตารางฉบับที่เลือก');
    const rows = schedule ? await readRows(schedule.id) : [];
    const assigned = new Set(rows.map((row) => row.employment_id).filter(Boolean));
    const employees = staff.flatMap((person) =>
      (person.employment_records || [])
        .filter(
          (job) =>
            assigned.has(job.id) ||
            (job.department_id === department &&
              job.start_date <= end &&
              (!job.end_date || job.end_date >= start)),
        )
        .map((job) => {
          const sortedRates = [...(job.compensation_history || [])]
            .filter((item) => item.effective_from <= end)
            .sort((a, b) => b.effective_from.localeCompare(a.effective_from));
          const initialRate =
            sortedRates.find((item) => item.effective_from <= start) ||
            sortedRates[sortedRates.length - 1] ||
            sortedRates[0];
          const pref = schedule?.preferences?.[job.id];
          return {
            id: job.id,
            name: person.nickname || [person.first_name, person.last_name].filter(Boolean).join(' '),
            role: job.position,
            payType: job.employment_type,
            start: job.start_date,
            end: job.end_date,
            rates: sortedRates.map((item) => ({
              effectiveFrom: item.effective_from,
              baseRate: Number(item.base_rate || 0),
              otRate: Number(item.ot_rate || 0),
            })),
            baseRate: Number(initialRate?.base_rate || 0),
            hourlyRate: job.employment_type === 'hourly' ? Number(initialRate?.base_rate || 0) : 0,
            otRate: Number(initialRate?.ot_rate || 0),
            prefOffDay: Number(pref?.off_days?.[0] ?? -1),
            offDays: (pref?.off_days || []).map(Number),
            leaveRequests: pref?.leave_dates ?? [],
          };
        }),
    );
    const shifts = new Map();
    for (const row of rows) {
      const templateId = templates.get(row.shift_name);
      if (!templateId) throw new Error('ตารางนี้มีประเภทกะที่หน้าเดิมไม่รองรับ');
      const list = shifts.get(row.work_date) || [];
      list.push({
        id: row.id,
        templateId,
        slotName: row.shift_name + (row.is_extra ? 'เสริม:' : ':'),
        empId: row.employment_id || 'none',
        hrs: row.planned_minutes / 60,
        isExtra: row.is_extra,
      });
      shifts.set(row.work_date, list);
    }
    // Check the edges against the most recent confirmed version, never an unfinished revision.
    for (const offset of [-1, 1]) {
      const versions = await history(year, month + offset, department);
      const adjacent = versions.find(v => v.status === 'confirmed');
      if (!adjacent) continue;
      const assignments = await readRows(adjacent.id);
      for (const employee of employees) {
        const worked = new Map(assignments.filter(row => row.employment_id === employee.id)
          .map(row => [row.work_date, templates.get(row.shift_name)]));
        const edge = new Date(year, month + (offset < 0 ? -1 : 0), offset < 0 ? 25 : 26);
        if (offset < 0) employee.lastShift = worked.get(iso(edge));
        let count = 0;
        while (worked.has(iso(edge))) {
          count++;
          edge.setDate(edge.getDate() + offset);
        }
        employee[offset < 0 ? 'before' : 'after'] = count;
      }
    }
    scope = { department, monthKey, start, end, schedule, rows };
    return { employees, shifts, schedule, readOnly: schedule?.status === 'confirmed' };
  }

  async function save(days, employees) {
    if (!scope || scope.schedule?.status === 'confirmed') throw new Error('ตารางนี้แก้ไขไม่ได้');
    let { schedule, rows } = scope;
    const preferences = structuredClone(schedule?.preferences || {});
    const normalizeLeave = (raw) => {
      const value = String(raw || '').trim();
      const dmy = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value);
      if (dmy) return `${dmy[3]}-${dmy[2]}-${dmy[1]}`;
      return value;
    };
    for (const employee of employees) {
      const leave = [...new Set(employee.leaveRequests.map(normalizeLeave).filter(Boolean))];
      if (
        leave.some((day) => !/^\d{4}-\d{2}-\d{2}$/.test(day) || day < scope.start || day > scope.end)
      ) {
        throw new Error('กรุณาระบุวันลาในรอบที่เลือกเป็น DD/MM/YYYY หรือ YYYY-MM-DD');
      }
      employee.leaveRequests = leave;
      const previousOff = preferences[employee.id]?.off_days || [];
      const off =
        employee.prefOffDay === Number(previousOff[0] ?? -1)
          ? previousOff
          : employee.prefOffDay < 0
            ? []
            : [employee.prefOffDay];
      if (off.length || leave.length) preferences[employee.id] = { off_days: off, leave_dates: leave };
      else delete preferences[employee.id];
    }
    if (!schedule) {
      const id = unwrap(
        await db.rpc('open_shift_schedule', {
          p_department: scope.department,
          p_month: scope.monthKey,
          p_revise: false,
        }),
      );
      schedule = unwrap(
        await db.from('shift_schedules').select('id,status,revision,preferences').eq('id', id).single(),
      );
      if (schedule.status !== 'draft' || schedule.revision !== 0)
        throw new Error('ตารางถูกบันทึกจากอีกหน้าต่างแล้ว กรุณาโหลดรอบใหม่ก่อนแก้ไข');
      rows = await readRows(id);
      Object.assign(scope, { schedule, rows });
    }
    const byId = new Map(rows.map((row) => [row.id, row]));
    const bases = new Map(
      rows
        .filter((row) => !row.is_extra)
        .map((row) => [baseKey(row.work_date, templates.get(row.shift_name)), row]),
    );
    const payload = [];
    const newRows = [];
    for (const day of days)
      for (const shift of day.shifts) {
        const base = bases.get(baseKey(day.date, shift.templateId));
        if (!base) throw new Error('กะในปฏิทินไม่ตรงกับแม่แบบของฐานข้อมูล');
        const existing = shift.isExtra ? byId.get(shift.id) : base;
        const id = existing?.id || crypto.randomUUID();
        const employee = employees.find((person) => person.id === shift.empId);
        if (shift.empId !== 'none' && (!employee || !eligible(employee, day.date)))
          throw new Error('พนักงานไม่พร้อมลงกะวันที่ ' + day.date);
        const row = {
          id,
          work_date: day.date,
          shift_template_id: base.shift_template_id,
          employment_id: employee?.id || null,
          is_extra: !!shift.isExtra,
          is_locked: existing?.is_locked || false,
          planned_minutes: minutes(shift.hrs),
        };
        payload.push(row);
        newRows.push({ shift, row: { ...row, shift_name: base.shift_name } });
      }
    const revision = unwrap(
      await db.rpc('save_shift_schedule', {
        p_schedule: schedule.id,
        p_revision: schedule.revision,
        p_rows: payload,
        p_preferences: preferences,
        p_confirm: false,
        p_ack_overlap: false,
      }),
    );
    for (const { shift, row } of newRows) shift.id = row.id;
    scope.rows = newRows.map((entry) => entry.row);
    Object.assign(schedule, { revision, preferences });
    return schedule;
  }

  async function history(year, month, department) {
    const start = iso(new Date(year, month - 1, 26));
    const period = unwrap(
      await db.from('pay_periods').select('id').eq('start_date', start).maybeSingle(),
    );
    if (!period) return [];
    return unwrap(
      await db
        .from('shift_schedules')
        .select('id,version,status,revision,updated_at')
        .eq('period_id', period.id)
        .eq('department_id', department)
        .order('version', { ascending: false }),
    );
  }

  async function confirmDraft(entry) {
    if (entry.id !== scope?.schedule?.id) throw Error('กรุณาเปิดร่างที่ต้องการยืนยันอีกครั้ง');
    const draft = unwrap(
      await db
        .from('shift_schedules')
        .select('id,status,revision,preferences')
        .eq('id', entry.id)
        .single(),
    );
    if (draft.status !== 'draft' || draft.revision !== entry.revision)
      throw Error('ร่างเปลี่ยนแล้ว กรุณาเปิดประวัติใหม่');
    const rows = await readRows(draft.id);
    if (rows.some((row) => !row.is_extra && !row.employment_id))
      throw Error('จัดคนให้ครบกะหลักก่อนยืนยัน');
    const payload = rows.map(
      ({ id, work_date, shift_template_id, employment_id, is_extra, is_locked, planned_minutes }) => ({
        id,
        work_date,
        shift_template_id,
        employment_id,
        is_extra,
        is_locked,
        planned_minutes,
      }),
    );
    const response = await db.rpc('save_shift_schedule', {
      p_schedule: draft.id,
      p_revision: draft.revision,
      p_rows: payload,
      p_preferences: draft.preferences || {},
      p_confirm: true,
      p_ack_overlap: false,
    });
    if (response.error?.message?.includes('overlap')) throw Error('ตรวจสอบกะซ้อนก่อนยืนยันตาราง');
    return unwrap(response);
  }
  async function deleteDraft(schedule) {
    const { error } = await db.rpc('delete_shift_schedule_draft', {
      p_schedule: schedule.id,
      p_revision: schedule.revision,
    });
    if (
      error?.message === 'Draft changed or no longer exists' ||
      /STALE_SCHEDULE/i.test(error?.message || '')
    )
      throw new Error('ร่างถูกแก้ไขหรือถูกลบแล้ว กรุณาเปิดประวัติใหม่');
    if (error?.message === 'Round has attendance or cash advances')
      throw new Error('รอบนี้มีข้อมูลลงเวลาหรือเงินเบิกแล้ว จึงลบตารางฉบับสุดท้ายไม่ได้');
    if (error?.message === 'Draft is referenced by attendance' || error?.code === '23503')
      throw new Error('ร่างนี้เชื่อมกับข้อมูลลงเวลา จึงลบไม่ได้');
    if (error) throw new Error(error.message);
  }

  async function revise(year, month, department, versionId) {
    const [latest] = await history(year, month, department);
    if (latest?.id !== versionId || latest.status !== 'confirmed')
      throw new Error('มีตารางฉบับใหม่แล้ว กรุณาเปิดประวัติใหม่');
    return unwrap(
      await db.rpc('open_shift_schedule', {
        p_department: department,
        p_month: iso(new Date(year, month, 1)),
        p_revise: true,
      }),
    );
  }

  const activeDepartments = departments.filter((d) => d.active);
  const staffedDeptIds = new Set(
    staff.flatMap((person) =>
      (person.employment_records || [])
        .filter((job) => !job.end_date || job.end_date >= today)
        .map((job) => job.department_id),
    ),
  );
  const defaultDepartment =
    activeDepartments.find((d) => staffedDeptIds.has(d.id))?.id || activeDepartments[0]?.id || '';

  window.MainScheduleDB = {
    departments: activeDepartments,
    defaultDepartment,
    selection, remember,
    periodYear: period.getFullYear(),
    periodMonth: period.getMonth(),
    eligible,
    load,
    save,
    history,
    deleteDraft,
    confirmDraft,
    revise,
  };
  window.addEventListener('DOMContentLoaded', () => {
    const frame = window.frameElement;
    document.body.style.minHeight = '0';
    let lastHeight = 0;
    let rafId = 0;
    const resize = () => {
      rafId = 0;
      const next = Math.max(620, document.body.scrollHeight + 8);
      if (Math.abs(next - lastHeight) >= 2) {
        lastHeight = next;
        frame.style.height = next + 'px';
      }
    };
    const scheduleResize = () => {
      if (!rafId) rafId = requestAnimationFrame(resize);
    };
    new ResizeObserver(scheduleResize).observe(document.body);
    scheduleResize();
  });
})();
