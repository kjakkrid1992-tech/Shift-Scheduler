import { openDatabase, localTransport } from './database.mjs';
import { exportBackup, readBackup, restoreBackup } from './backup.mjs';

const byId = (id) => document.getElementById(id);
const message = byId('message');
const workspace = byId('workspace');
const exportButton = byId('exportBackup');
const importButton = byId('importBackup');
const input = byId('backupFile');
const status = byId('backupStatus');
const database = 'shift-scheduler-v8-local-v1';

function showError(error) {
  message.classList.add('error');
  message.textContent = error.message || 'เปิดพื้นที่เก็บข้อมูลในเบราว์เซอร์ไม่สำเร็จ';
}

function wireBackup(db) {
  async function run(operation) {
    if (!window.canRestoreV8()) {
      status.textContent = 'กรุณาบันทึกหรือปิดรายการที่กำลังแก้ไขก่อน';
      return;
    }
    workspace.inert = true;
    try {
      await operation();
    } catch (error) {
      status.textContent = 'ดำเนินการไม่สำเร็จ: ' + error.message;
    } finally {
      workspace.inert = false;
    }
  }

  exportButton.onclick = () => run(async () => {
    const file = await exportBackup(db);
    const url = URL.createObjectURL(file);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'shift-scheduler-v8-' + new Date().toISOString().slice(0, 10) + '.json';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    status.textContent = 'ส่งออกไฟล์สำรองแล้ว';
  });

  importButton.onclick = () => input.click();
  input.onchange = () => {
    const [file] = input.files;
    input.value = '';
    if (!file) return;
    run(async () => {
      const tables = await readBackup(file);
      if (!confirm('แทนที่ข้อมูล V8 ในเบราว์เซอร์นี้ด้วยไฟล์สำรองที่เลือกหรือไม่?')) return;
      status.textContent = 'กำลังกู้คืนข้อมูล…';
      await restoreBackup(db, tables);
      // Flush restored relations to IndexedDB before discarding this database instance.
      await db.exec('checkpoint');
      await db.close();
      sessionStorage.setItem(database + '-restored', '1');
      location.reload();
    });
  };
}

async function boot() {
  message.textContent = 'กำลังเปิดข้อมูลในเบราว์เซอร์…';
  if (!navigator.locks || !window.indexedDB) {
    throw Error('กรุณาเปิดผ่าน HTTPS ด้วยเบราว์เซอร์ที่รองรับ IndexedDB และ Web Locks');
  }
  // An exclusive lock prevents two PGlite instances from writing to the same IndexedDB files.
  await navigator.locks.request(database, { ifAvailable: true }, async (lock) => {
    if (!lock) throw Error('V8 เปิดอยู่ในแท็บอื่น กรุณาใช้แท็บเดิม หรือปิดแท็บเดิมแล้วโหลดหน้านี้ใหม่');
    const db = await openDatabase('idb://' + database);
    if (!await window.startV8(localTransport(db))) {
      await db.close();
      return;
    }
    wireBackup(db);
    if (sessionStorage.getItem(database + '-restored')) {
      sessionStorage.removeItem(database + '-restored');
      byId('localBackup').open = true;
      status.textContent = 'กู้คืนข้อมูลจากไฟล์สำรองแล้ว';
    }
    // Keep the lock until the document is discarded.
    await new Promise(() => {});
  });
}

boot().catch(showError);
