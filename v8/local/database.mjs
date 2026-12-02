import { PGlite } from './vendor/pglite/index.js';
import { btree_gist } from './vendor/pglite/contrib/btree_gist.js';

const migrations = [
  'bootstrap.sql',
  '20261126000100_foundation.sql',
  '20261126000200_compensation_role_guard.sql',
  '20261126000300_scheduler.sql',
  '20261126000400_scheduler_alias_fix.sql',
  '20261126000500_attendance.sql',
  '20261126000600_cash_advance.sql',
  '20261126001500_v8_attendance_workspace.sql',
  'workspace.sql',
];
const tables = new Set([
  'employees', 'departments', 'employment_records', 'compensation_history', 'pay_periods',
  'shift_schedules', 'shift_assignments', 'attendance_records', 'cash_advances',
  'manual_pay_slips', 'manual_pay_slip_periods',
]);
const writable = new Set(['employees', 'employment_records', 'compensation_history', 'manual_pay_slips']);
const rpc = {
  create_staff: ['p_code', 'p_first', 'p_last', 'p_nickname', 'p_phone', 'p_payment_channel',
    'p_department', 'p_position', 'p_pay_type', 'p_start', 'p_status'],
  open_shift_schedule: ['p_department', 'p_month', 'p_revise'],
  save_shift_schedule: ['p_schedule', 'p_revision', 'p_rows', 'p_preferences', 'p_confirm', 'p_ack_overlap'],
  delete_shift_schedule_draft: ['p_schedule', 'p_revision'],
  save_attendance_period: ['p_month', 'p_department', 'p_mode', 'p_rows'],
  save_cash_advance: ['p_id', 'p_employment', 'p_date', 'p_revision', 'p_amount_satang', 'p_note'],
};
const relations = new Map([
  ['employees.employment_records', ['employee_id', 'id', true]],
  ['employment_records.compensation_history', ['employment_id', 'id', true]],
  ['employment_records.employees', ['id', 'employee_id']],
  ['shift_schedules.pay_periods', ['id', 'period_id']],
  ['attendance_records.pay_periods', ['id', 'period_id']],
  ['attendance_records.employment_records', ['id', 'employment_id']],
  ['manual_pay_slips.pay_periods', ['id', 'period_id']],
]);

function identifier(name) {
  if (typeof name !== 'string' || !/^[a-z_][a-z_0-9]*$/.test(name)) {
    throw Error('ชื่อฟิลด์ข้อมูลไม่ถูกต้อง');
  }
  return `"${name}"`;
}

function projection(table, columns = '*', depth = 0) {
  const tokens = columns.match(/[a-z_][a-z_0-9]*|[(),*]/g);
  if (!tokens || tokens.join('') !== columns.replace(/\s/g, '')) throw Error('ฟิลด์ข้อมูลไม่ถูกต้อง');
  let index = 0;
  function parse(source, level) {
    const alias = 'r' + level;
    const fields = [];
    do {
      if (fields.length) index++;
      const field = tokens[index++];
      if (field === '*') {
        fields.push(alias + '.*');
      } else if (tokens[index] === '(') {
        const relation = relations.get(source + '.' + field);
        if (!relation) throw Error('ความสัมพันธ์ข้อมูลไม่ถูกต้อง');
        const [foreign, local, many] = relation;
        index++;
        const nested = parse(field, level + 1);
        if (tokens[index++] !== ')') throw Error('ฟิลด์ข้อมูลไม่ครบ');
        const next = 'r' + (level + 1);
        const query = `select ${nested} from public.${identifier(field)} ${next}
          where ${next}.${identifier(foreign)} = ${alias}.${identifier(local)}`;
        const expression = many
          ? `coalesce(jsonb_agg(to_jsonb(related)), '[]'::jsonb)`
          : 'to_jsonb(related)';
        fields.push(`(select ${expression} from (${query}) related) as ${identifier(field)}`);
      } else {
        fields.push(alias + '.' + identifier(field));
      }
    } while (tokens[index] === ',');
    return fields.join(', ');
  }
  const fields = parse(table, depth);
  if (index !== tokens.length) throw Error('ฟิลด์ข้อมูลไม่ถูกต้อง');
  return fields;
}

async function query(db, { table, columns, operation, filters, values, order, limit, single }) {
  if (!tables.has(table) || (operation !== 'select' && !writable.has(table))) {
    throw Error('คำสั่งข้อมูลไม่รองรับ');
  }
  const name = 'public.' + identifier(table);
  const params = [];
  const parameter = (v) => '$' + params.push(v);
  const operators = new Map([['eq', '='], ['gte', '>='], ['lte', '<=']]);
  const clauses = filters.map(({ field, op, value }) => {
    const column = 'r0.' + identifier(field);
    if (op === 'not-null') return column + ' is not null';
    if (op === 'end-after') return `(${column} is null or ${column} >= ${parameter(value)})`;
    if (op === 'in') return value.length
      ? `${column} in (${value.map(parameter).join(', ')})`
      : 'false';
    if (!operators.has(op)) throw Error('ตัวกรองข้อมูลไม่รองรับ');
    return `${column} ${operators.get(op)} ${parameter(value)}`;
  });
  const where = clauses.length ? ' where ' + clauses.join(' and ') : '';
  const sort = order.length ? ' order by ' + order.map(({ field, descending }) =>
    `r0.${identifier(field)} ${descending ? 'desc' : 'asc'}`).join(', ') : '';
  const cap = limit === null ? '' : ' limit ' + parameter(limit);
  const fields = projection(table, columns);
  let source = name + ' r0' + where + sort + cap;
  let cte = '';
  if (operation !== 'select') {
    const entries = Object.entries(values);
    const bound = entries.map(([, v]) => parameter(v));
    const keys = entries.map(([key]) => identifier(key));
    let mutation;
    if (operation === 'insert') {
      mutation = `insert into ${name} (${keys.join(', ')}) values (${bound.join(', ')})`;
    } else if (operation === 'update' && clauses.length) {
      mutation = `update ${name} r0 set ${keys.map((key, i) => key + ' = ' + bound[i]).join(', ')}${where}`;
    } else {
      throw Error('คำสั่งบันทึกข้อมูลไม่รองรับ');
    }
    cte = `with changed as (${mutation} returning *) `;
    source = 'changed r0';
  }
  const { rows } = await db.query(`${cte}select to_jsonb(item) as data from (select ${fields} from ${source}) item`, params);
  if (!single) return rows.map(({ data }) => data);
  if (rows.length === 1) return rows[0].data;
  if (single === 'maybe' && rows.length === 0) return null;
  throw Error('ข้อมูลรายการนี้เปลี่ยนไป กรุณาโหลดใหม่');
}

export async function openDatabase(path, readSql = async (name) => {
  const response = await fetch(new URL('./sql/' + name, import.meta.url));
  if (!response.ok) throw Error('โหลดไฟล์ฐานข้อมูลไม่สำเร็จ');
  return response.text();
}) {
  const db = await PGlite.create(path, { extensions: { btree_gist } });
  try {
    await db.transaction(async (tx) => {
      const { rows: [schema] } = await tx.query("select to_regclass('public.v8_local_schema') as version");
      if (schema.version) return;
      for (const name of migrations) {
        const sql = (await readSql(name)).replace(/^\s*(?:begin|commit);[ \t]*$/gim, '');
        // Each source migration remains intact except for its transaction boundary.
        await tx.exec(sql);
      }
      await tx.exec('create table public.v8_local_schema (version integer not null); insert into public.v8_local_schema values (1)');
    });
    return db;
  } catch (error) {
    await db.close();
    throw error;
  }
}

export function localTransport(db) {
  return async (request) => {
    try {
      const data = await db.transaction(async (tx) => {
        await tx.exec('set local role authenticated');
        if (request.type === 'query') return query(tx, request);
        if (request.type !== 'rpc' || !Object.hasOwn(rpc, request.name)) {
          throw Error('คำสั่งนี้ไม่รองรับ');
        }
        const keys = rpc[request.name];
        const args = keys.map((key) => request.args[key]);
        const placeholders = keys.map((key, i) => `${identifier(key)} => $${i + 1}`);
        const { rows: [row] } = await tx.query(
          `select public.${identifier(request.name)}(${placeholders.join(', ')}) as data`, args,
        );
        return row.data ?? null;
      });
      return { data, error: null };
    } catch (error) {
      return { data: null, error: { message: error.message, code: error.code } };
    }
  };
}
