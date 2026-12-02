// Parent tables precede child tables so that the database can validate foreign keys on restore.
const backupTables = [
  'departments', 'employees', 'employment_records', 'wage_rules', 'compensation_history',
  'shift_templates', 'company_settings', 'pay_periods', 'shift_schedules', 'shift_assignments',
  'attendance_records', 'attendance_revisions', 'cash_advances', 'cash_advance_revisions',
  'manual_pay_slips', 'audit_logs',
];
const format = 'shift-scheduler-v8-local';
const version = 1;
const limit = 50 * 1024 * 1024;

export async function exportBackup(db) {
  return db.transaction(async (tx) => {
    const tables = {};
    for (const table of backupTables) {
      const { rows } = await tx.query(`select to_jsonb(record) as record from public.${table} record`);
      tables[table] = rows.map(({ record }) => record);
    }
    const file = new Blob([JSON.stringify({ format, version, exportedAt: new Date().toISOString(), tables })],
      { type: 'application/json' });
    if (file.size > limit) throw Error('ข้อมูลสำรองมีขนาดเกิน 50 MB');
    return file;
  });
}

export async function readBackup(file) {
  if (file.size > limit) throw Error('ไฟล์สำรองมีขนาดเกิน 50 MB');
  const data = JSON.parse(await file.text());
  if (data?.format !== format || data.version !== version || !data.tables ||
      Object.keys(data.tables).length !== backupTables.length ||
      !backupTables.every((table) => Array.isArray(data.tables[table]) &&
        data.tables[table].every((row) => row && typeof row === 'object' && !Array.isArray(row)))) {
    throw Error('ไฟล์นี้ไม่ใช่ไฟล์สำรอง Shift Scheduler V8 รุ่นที่รองรับ');
  }
  return data.tables;
}

export async function restoreBackup(db, tables) {
  await db.transaction(async (tx) => {
    await tx.exec(`truncate ${backupTables.map((table) => 'public.' + table).join(', ')} restart identity`);
    for (const table of backupTables) {
      // Preserve historical rows and audit entries. Foreign keys and constraints still validate.
      await tx.exec(`alter table public.${table} disable trigger user`);
      await tx.query(`insert into public.${table} overriding system value
        select * from jsonb_populate_recordset(null::public.${table}, $1::jsonb)`, [tables[table]]);
      await tx.exec(`alter table public.${table} enable trigger user`);
    }
    for (const table of ['attendance_revisions', 'cash_advance_revisions', 'audit_logs']) {
      await tx.exec(`
        select setval(pg_get_serial_sequence('public.${table}', 'id'),
          greatest(coalesce(max(id), 0), 1), count(*) > 0)
        from public.${table}
      `);
    }
  });
}
