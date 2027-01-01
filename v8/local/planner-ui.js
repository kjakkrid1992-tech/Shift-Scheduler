document.addEventListener('DOMContentLoaded', () => {
    // ---- CONFIG & STATE ----
    const now = new Date();
    const monthNames = ["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน", "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"];
    const shortMonthNames = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
    const dayNames = ['อาทิตย์','จันทร์','อังคาร','พุธ','พฤหัสบดี','ศุกร์','เสาร์'];

    // ✨ 1. MASTER DATA: ควบคุมจำนวนกะ เวลา และชั่วโมงทำงานจากจุดเดียว
    const shiftTemplates = [
        { id: 'shift_morn', name: 'เช้า', timeText: '06.30 - 15.30 น.', workHours: 8 },
        { id: 'shift_aft', name: 'บ่าย', timeText: '12.00 - 21.00 น.', workHours: 8 }
        // หากเทศกาลลูกค้าเยอะ สามารถ uncomment บรรทัดล่างเพื่อเพิ่มกะได้ทันที
        // ,{ id: 'shift_night', name: 'ดึก', timeText: '21.00 - 06.00 น.', workHours: 8 }
    ];

    const shiftIcons = ['☀️', '🌙', '🌟', '⏰'];

    let currentYear = now.getFullYear();
    let currentMonth = now.getMonth();
    let scheduleData = [];
    let isDirty = false; // มีการแก้ไขที่ยังไม่บันทึกหรือไม่


    let employees = [];

    // ---- DOM ELEMENTS ----
    const monthSelect = document.getElementById('month-select');
    const yearSelect = document.getElementById('year-select');
    const employeePanelsContainer = document.getElementById('employee-panels-container');
    const salaryDetailsContainer = document.getElementById('salary-details-container');
    const salaryToggle = document.getElementById('toggle-salary-card');
    const salaryCard = document.getElementById('salary-summary-card');
    const saveScheduleBtn = document.getElementById('save-schedule-btn');
    const saveStatus = document.getElementById('save-status');
    const calendarBody = document.getElementById('calendar-body');
    const clearScheduleBtn = document.getElementById('clear-schedule-btn');
    const autoScheduleBtn = document.getElementById('auto-schedule-btn');
    const printScheduleBtn = document.getElementById('print-schedule-btn');
    const scheduleWarnings = document.getElementById('schedule-warnings');

    const focusEmpSelect = document.getElementById('focus-emp-select');
    const dynamicLegend = document.getElementById('dynamic-legend');

    const staffModal = document.getElementById('staff-modal');
    const manageStaffBtn = document.getElementById('manage-staff-btn');
    const closeStaffModal = document.getElementById('close-staff-modal');
    const staffEditList = document.getElementById('staff-edit-list');
    const addNewStaffBtn = document.getElementById('add-new-staff-btn');
    const saveStaffBtn = document.getElementById('save-staff-btn');

    // ---- THEME (ซิงก์ธีมเดียวกับหน้าหลัก Preset-Chat style) ----
    const THEME_KEY = 'pt_theme';
    function applyTheme(theme) {
        document.documentElement.dataset.theme = theme;
        const btn = document.getElementById('theme-toggle');
        if (btn) btn.textContent = theme === 'dark' ? '☀️ โหมดสว่าง' : '🌙 โหมดมืด';
    }
    window.applyPlannerTheme = applyTheme;
    const parentTheme = (() => {
        try { return window.parent?.document?.documentElement?.dataset?.theme; } catch { return ''; }
    })();
    applyTheme(parentTheme || document.documentElement.dataset.theme || 'light');
    document.getElementById('theme-toggle').addEventListener('click', () => {
        const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
        if (window.parent?.setV8Theme) window.parent.setV8Theme(next);
        else {
            localStorage.setItem(THEME_KEY, next);
            applyTheme(next);
        }
    });
    // ปรับตามแสงรอบตัว (ค่าระบบ) อัตโนมัติ หากผู้ใช้ยังไม่เคยเลือกเอง
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', (e) => {
        if (!localStorage.getItem(THEME_KEY)) applyTheme(e.matches ? 'dark' : 'light');
    });

    // ---- INITIALIZATION ----
    const planner = window.MainScheduleDB;
    const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, character =>
        ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[character]);
    let loaded = false;
    let loading = false;
    let readOnly = false;
    const reviewButton = document.getElementById('review-schedule');
    const modeSelect = document.getElementById('auto-schedule-mode');
    const rotation = window.V8Rotation;
    let currentVersion;
    function canAssign() {
        return employees.some(e => scheduleData.some(day => rotation.available(e, day)));
    }
    window.scheduleWorkspaceState = () => ({busy:loading,dirty:isDirty});
    function updatePlannerControls() {
        [saveScheduleBtn, clearScheduleBtn, autoScheduleBtn, manageStaffBtn].forEach(btn => {
            btn.disabled = loading || !loaded || readOnly;
        });
        calendarBody.inert = loading || !loaded || readOnly || !employees.length;
        reviewButton.disabled = loading || !loaded || readOnly || !employees.length;
        autoScheduleBtn.disabled ||= !canAssign();
        modeSelect.disabled = autoScheduleBtn.disabled;
        manageStaffBtn.disabled ||= !employees.length;
        saveScheduleBtn.disabled ||= !employees.length && !currentVersion;
        clearScheduleBtn.disabled ||= !employees.length && !currentVersion;
        document.getElementById('unsaved-save-btn').disabled = saveScheduleBtn.disabled;
        for (const id of ['prev-month-btn','next-month-btn','today-btn']) document.getElementById(id).disabled = loading;
        document.getElementById('schedule-history-btn').disabled = loading;
        monthSelect.disabled = yearSelect.disabled = loading;
        document.getElementById('planner-department').disabled = loading;
    }
    async function init() {
        const departmentSelect = document.getElementById('planner-department');
        departmentSelect.replaceChildren(...planner.departments.map(d => new Option(d.name, d.id)));
        const preferred = planner.departments.find(d => d.id === planner.selection?.department) ||
            planner.departments.find(d => d.id === planner.defaultDepartment) ||
            planner.departments[0];
        if (preferred) departmentSelect.value = preferred.id;
        let department = departmentSelect.value;
        departmentSelect.onchange = () => {
            if (!confirmLeaveUnsaved()) { departmentSelect.value = department; return; }
            department = departmentSelect.value;
            updateCalendar(currentYear, currentMonth);
        };
        currentYear = planner.selection?.year ?? planner.periodYear;
        currentMonth = planner.selection?.month ?? planner.periodMonth;
        populateSelectors();
        renderLegend();
        updateFocusDropdown();
        renderEmployeePanels();
        updateCalendar(currentYear, currentMonth);
    }


    function updateSaveStatus(statusText, isSaved = false) {
        if (isSaved) {
            const timeString = new Date().toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' });
            saveStatus.textContent = `บันทึกร่างแล้ว · ยังไม่ยืนยัน · วันนี้ ${timeString}`;
            saveStatus.className = 'save-status ok';
        } else {
            saveStatus.textContent = statusText;
            saveStatus.className = 'save-status warn';
        }
        setDirty(!isSaved);
    }

    function setDirty(dirty) {
        isDirty = dirty;
        document.getElementById('unsaved-bar').classList.toggle('hidden', !dirty);
    }

    // ถ้ามีการแก้ไขค้างอยู่ ให้ถามยืนยันก่อนเปลี่ยนรอบเดือน
    function confirmLeaveUnsaved() {
        return !isDirty || confirm('มีการเปลี่ยนแปลงที่ยังไม่ได้บันทึก หากเปลี่ยนแผนกหรือรอบ ข้อมูลที่แก้ไขจะหายไป\nต้องการดำเนินการต่อหรือไม่?');
    }

    function showToast(message, type = 'success') {
        const container = document.getElementById('toast-container');
        const toast = document.createElement('div');
        toast.className = `toast toast-${type}`;
        toast.textContent = message;
        container.appendChild(toast);
        requestAnimationFrame(() => toast.classList.add('show'));
        setTimeout(() => {
            toast.classList.remove('show');
            setTimeout(() => toast.remove(), 350);
        }, 3000);
    }

    // หา template ของกะ (รองรับข้อมูลเก่าที่ไม่มี templateId โดยเทียบจากชื่อกะ)
    function getTemplateForShift(shift) {
        return shiftTemplates.find(t => shift.templateId === t.id || (!shift.templateId && shift.slotName && shift.slotName.startsWith(t.name))) || null;
    }

    function populateSelectors() {
        monthNames.forEach((name, index) => monthSelect.appendChild(new Option(name, index)));
        for (let year = Math.min(currentYear,now.getFullYear()-1); year <= Math.max(currentYear,now.getFullYear()+2); year++) {
            yearSelect.appendChild(new Option(year + 543, year));
        }
        monthSelect.value = currentMonth;
        yearSelect.value = currentYear;
    }

    function renderLegend() {
        dynamicLegend.innerHTML = shiftTemplates.map((t, i) => `<span class="chip">${shiftIcons[i] || '🔸'} <strong>${t.name}:</strong>&nbsp;${t.timeText}</span>`).join('') + `<span class="chip chip-accent">เกิน 8 ชม. คิด OT</span>`;
    }

    function updateFocusDropdown() {
        const currentVal = focusEmpSelect.value;
        focusEmpSelect.innerHTML = '<option value="all">-- ดูทุกคน (ตารางรวม) --</option>';
        employees.forEach(emp => {
            focusEmpSelect.appendChild(new Option(`👤 ของ: ${emp.name}`, emp.id));
        });
        if (employees.some(e => e.id === currentVal)) focusEmpSelect.value = currentVal;
        else focusEmpSelect.value = 'all';
    }

    focusEmpSelect.addEventListener('change', () => { renderEmployeePanels(); renderCalendarForPeriod(); });

    function autoSchedule() {
        if (!loaded || loading || readOnly || !canAssign()) return;
        const mode = modeSelect.value;
        if (mode !== 'balance-pay' && employees.length < Number(mode)) {
            alert('รูปแบบนี้ต้องมีพนักงานอย่างน้อย ' + mode + ' คน ลองเลือก “เกลี่ยกะและรายได้”');
            return;
        }
        const result = rotation.generate(scheduleData, employees, shiftTemplates, mode);
        if (!result.filled) {
            alert('จัดกะไม่ได้ในรอบนี้ กรุณาตรวจวันที่จ้าง วันลา และวันหยุด หรือเปลี่ยนรูปแบบจัดกะ');
            return;
        }
        const missing = result.total - result.filled;
        const notes = [];
        if (missing) notes.push('จัดได้ ' + result.filled + ' จาก ' + result.total + ' กะหลัก ยังขาด ' + missing +
            ' กะ หลังตรวจวันลา วันหยุด และการทำงานไม่เกิน 6 วันติดกัน');
        if (scheduleData.some(d => d.shifts.some(s => s.isExtra || s.empId !== 'none' ||
                s.hrs !== getTemplateForShift(s).workHours))) notes.push('การจัดใหม่จะแทนที่กะเดิมทั้งหมด รวมทั้งกะเสริมและชั่วโมงที่แก้ไข');
        if (notes.length && !confirm(notes.join('\n') + '\nต้องการใช้ผลนี้ในร่างหรือไม่?')) return;
        scheduleData.forEach((day, i) => { day.shifts = result.shifts[i]; });
        renderCalendarForPeriod();
        updateSaveStatus(missing ? 'ยังไม่ได้บันทึกร่าง · บันทึกร่างไว้ก่อนได้ แล้วจึงจัดให้ครบเพื่อยืนยัน'
            : 'จัดครบ ' + result.total + ' กะหลัก · ยังไม่ได้บันทึกร่าง');
    }

    // ---- PAY RATE HELPERS (รองรับรายชั่วโมง / รายวัน / รายเดือน และเปลี่ยนเรทระหว่างรอบ) ----
    const payUnitText = { hourly: 'บ./ชม.', daily: 'บ./วัน', monthly: 'บ./เดือน' };
    function rateOn(emp, isoDate) {
        const list = emp.rates || [];
        if (list.length) {
            const matched = list.find(r => r.effectiveFrom <= isoDate);
            if (matched) return matched;
        }
        return { baseRate: Number(emp.baseRate ?? emp.hourlyRate ?? 0), otRate: Number(emp.otRate ?? 0) };
    }
    function rateSummaryText(emp) {
        const unit = payUnitText[emp.payType] || 'บ./ชม.';
        const list = emp.rates || [];
        const startIso = scheduleData[0]?.date;
        const endIso = scheduleData[scheduleData.length - 1]?.date;
        const inRange = startIso && endIso
            ? list.filter(r => r.effectiveFrom <= endIso)
            : list;
        const startRate = startIso ? inRange.find(r => r.effectiveFrom <= startIso) : inRange[inRange.length - 1];
        const endRate = inRange[0] || startRate;
        if (!startRate && !endRate) return 'ยังไม่ได้ตั้งเรทค่าแรง';
        const baseA = Number((startRate || endRate).baseRate || 0);
        const baseB = Number((endRate || startRate).baseRate || 0);
        const otA = Number((startRate || endRate).otRate || 0);
        const otB = Number((endRate || startRate).otRate || 0);
        const baseLabel = baseA !== baseB ? `${baseA.toLocaleString()}→${baseB.toLocaleString()} ${unit} (เปลี่ยนเรทระหว่างรอบ)` : `${baseB.toLocaleString()} ${unit}`;
        const otLabel = otA !== otB ? `${otA.toLocaleString()}→${otB.toLocaleString()} บ./ชม.` : `${otB.toLocaleString()} บ./ชม.`;
        return `เรท ${baseLabel} · OT ${otLabel}`;
    }
    function computeDailyPay(emp, isoDate, normalHrs, otHrs) {
        const r = rateOn(emp, isoDate);
        const otPay = otHrs * r.otRate;
        if (emp.payType === 'monthly') return { normalPay: 0, otPay, total: otPay, rate: r, partialDaily: false };
        if (emp.payType === 'daily') {
            const partialDaily = normalHrs > 0 && normalHrs < 8;
            const normalPay = normalHrs >= 8 ? r.baseRate : (r.baseRate * normalHrs) / 8;
            return { normalPay, otPay, total: normalPay + otPay, rate: r, partialDaily };
        }
        const normalPay = normalHrs * r.baseRate;
        return { normalPay, otPay, total: normalPay + otPay, rate: r, partialDaily: false };
    }
    function formatMoney(v) {
        return Number(v || 0).toLocaleString('th-TH', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
    }

    // ---- UI RENDERERS ----
    function renderEmployeePanels() {
        employeePanelsContainer.innerHTML = '';
        salaryDetailsContainer.innerHTML = '';
        const focusedId = focusEmpSelect.value;

        employees.forEach((emp, index) => {
            const colorClass = `color-${index % 5}`;
            const isFocused = focusedId === emp.id;
            const leaveBadge = (emp.leaveRequests && emp.leaveRequests.length > 0)
                ? `<span class="stat stat-leave">🏖️ ลา ${emp.leaveRequests.length} วัน</span>` : '';

            // Super-Widget: การ์ดพนักงานกดเพื่อไฮไลท์ตารางรายคนได้ทันที
            const panel = document.createElement('div');
            panel.className = `emp-card ${isFocused ? 'active' : ''}`;
            panel.style.setProperty('--i', index);
            panel.setAttribute('role', 'button');
            panel.setAttribute('aria-pressed', isFocused);
            panel.innerHTML = `
                <div class="emp-stripe ${colorClass}"></div>
                <div class="flex items-center justify-between gap-2">
                    <div class="flex items-center gap-3 min-w-0">
                        <span class="emp-avatar ${colorClass}">${escapeHTML((emp.name || '?').charAt(0))}</span>
                        <div class="min-w-0">
                            <div class="emp-name truncate">${escapeHTML(emp.name)}</div>
                            <div class="emp-role">${escapeHTML(emp.role || 'ทั่วไป')}</div>
                        </div>
                    </div>
                    <span class="emp-off">${emp.prefOffDay == -1 ? 'ไม่มีวันหยุดประจำ' : 'หยุด' + dayNames[emp.prefOffDay]}</span>
                </div>
                <div class="emp-stats">
                    ${shiftTemplates.map((t, i) => `<span class="stat">${shiftIcons[i] || '🔸'} ${t.name} <strong id="summary-tpl-${emp.id}-${t.id}">0</strong> กะ</span>`).join('')}
                    <span class="stat stat-total">รวม <strong id="summary-work-${emp.id}">0</strong> กะ</span>
                    <span class="stat stat-ot">OT <strong id="summary-ot-${emp.id}">0</strong> ชม.</span>
                    ${leaveBadge}
                </div>
                <div class="emp-hint">${isFocused ? '👁 กำลังไฮไลท์ตารางของคนนี้ — แตะอีกครั้งเพื่อยกเลิก' : 'แตะเพื่อดูเฉพาะตารางของคนนี้'}</div>
            `;
            panel.addEventListener('click', () => {
                focusEmpSelect.value = (focusEmpSelect.value === emp.id) ? 'all' : emp.id;
                renderEmployeePanels();
                renderCalendarForPeriod();
            });
            employeePanelsContainer.appendChild(panel);

            const salaryDiv = document.createElement('div');
            salaryDiv.className = 'pay-card';
            salaryDiv.style.setProperty('--i', index);
            salaryDiv.innerHTML = `
                <div>
                    <div class="flex items-center gap-2 mb-1">
                        <span class="emp-avatar sm ${colorClass}">${escapeHTML((emp.name || '?').charAt(0))}</span>
                        <strong>${escapeHTML(emp.name)}</strong>
                    </div>
                    <div class="pay-rate mb-2">${escapeHTML(rateSummaryText(emp))}</div>
                    <ul class="pay-lines">
                        <li id="salary-shifts-${emp.id}">เข้ากะ: -</li>
                        <li id="salary-normal-${emp.id}">ค่าแรงปกติ: 0 บาท</li>
                        <li id="salary-ot-${emp.id}">ค่า OT: 0 บาท</li>
                        <li id="salary-total-${emp.id}" class="pay-total-line">รวม: 0 บาท</li>
                    </ul>
                </div>
                <button type="button" class="btn btn-ghost btn-sm w-full">📋 แจกแจงรายวัน (กันข้อโต้แย้ง)</button>
            `;
            salaryDiv.querySelector('button').addEventListener('click', () => window.openPayslip(emp.id));
            salaryDetailsContainer.appendChild(salaryDiv);
        });
    }

    async function updateCalendar(year, month, versionId) {
        const endDate = new Date(year, month, 25);
        const startDate = new Date(year, month, 26);
        startDate.setMonth(startDate.getMonth() - 1);

        const formattedStart = `${startDate.getDate()} ${shortMonthNames[startDate.getMonth()]} ${startDate.getFullYear() + 543}`;
        const formattedEnd = `${endDate.getDate()} ${shortMonthNames[endDate.getMonth()]} ${endDate.getFullYear() + 543}`;
        document.getElementById('month-name').textContent = `รอบวันที่ ${formattedStart} - ${formattedEnd}`;

        setDirty(false);

        loading = true;
        loaded = false;
        updatePlannerControls();
        saveStatus.textContent = 'กำลังโหลดตารางจากฐานข้อมูล…';
        renderSkeleton(startDate, endDate);
        try {
            const data = await planner.load(year, month, document.getElementById('planner-department').value, versionId);
            employees = data.employees;
            initializeScheduleForPeriod(startDate, endDate);
            for (const day of scheduleData) day.shifts = data.shifts.get(day.date) || day.shifts;
            readOnly = data.readOnly;
            currentVersion = data.schedule;
            planner.remember({year,month,department:departmentSelect.value});
            loaded = true;
            updateFocusDropdown();
            renderEmployeePanels();
            renderCalendarForPeriod();
            saveStatus.className = 'save-status' + (readOnly ? ' ok' : '');
            saveStatus.textContent = readOnly
                ? 'ยืนยันแล้ว · ดูได้อย่างเดียว · หากต้องการแก้ไข ให้สร้างร่างจากประวัติตาราง'
                : currentVersion ? 'บันทึกร่างแล้ว · รอตรวจและยืนยันก่อนนำไปอ้างอิงลงเวลา'
                : 'ร่างใหม่ · ยังไม่ได้บันทึก';
        } catch (error) {
            calendarBody.replaceChildren();
            saveStatus.textContent = error.message;
            showToast(error.message, 'error');
        } finally {
            loading = false;
            updatePlannerControls();
        }
    }

    function renderSkeleton(startDate, endDate) {
        calendarBody.innerHTML = '';
        const firstDayOfWeek = startDate.getDay();
        for (let i = 0; i < firstDayOfWeek; i++) {
            calendarBody.insertAdjacentHTML('beforeend', '<div class="calendar-cell empty-cell"></div>');
        }
        let d = new Date(startDate);
        while (d <= endDate) {
            const bars = shiftTemplates.map(() => '<div class="sk-bar"></div>').join('<div class="shift-divider"></div>');
            calendarBody.insertAdjacentHTML('beforeend', `<div class="calendar-cell sk-cell"><div class="sk-dot"></div>${bars}<div class="sk-bar short"></div></div>`);
            d.setDate(d.getDate() + 1);
        }
    }

    function initializeScheduleForPeriod(startDate, endDate) {
        scheduleData = [];
        let currentDate = new Date(startDate);
        while (currentDate <= endDate) {

            // ✨ 3. Build Shifts Dynamically from Master Data
            let dailyShifts = shiftTemplates.map((template, idx) => {
                return {
                    id: `s_${idx}_${Date.now()}`,
                    templateId: template.id,
                    slotName: template.name + ':',
                    empId: 'none',
                    hrs: template.workHours,
                    isExtra: false
                };
            });

            scheduleData.push({
                date: `${currentDate.getFullYear()}-${String(currentDate.getMonth() + 1).padStart(2, '0')}-${String(currentDate.getDate()).padStart(2, '0')}`,
                day: currentDate.getDate(),
                month: currentDate.getMonth(),
                fullDate: new Date(currentDate),
                shifts: dailyShifts
            });
            currentDate.setDate(currentDate.getDate() + 1);
        }
    }

    function renderCalendarForPeriod() {
        calendarBody.innerHTML = '';
        if (scheduleData.length === 0) return;

        const startDate = scheduleData[0].fullDate;
        const firstDayOfWeek = startDate.getDay();
        const focusedEmpId = focusEmpSelect.value;
        const isFocusedMode = focusedEmpId !== 'all';

        for (let i = 0; i < firstDayOfWeek; i++) {
            calendarBody.insertAdjacentHTML('beforeend', '<div class="calendar-cell empty-cell"></div>');
        }

        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const report = rotation.review(scheduleData,employees);

        scheduleData.forEach((dayData, dayIndex) => {
            const isToday = dayData.fullDate.getTime() === today.getTime();
            const cell = document.createElement('div');
            cell.className = 'calendar-cell';
            cell.style.setProperty('--i', dayIndex);
            if (dayData.month !== currentMonth) cell.classList.add('other-month');
            if ([0, 6].includes(dayData.fullDate.getDay())) cell.classList.add('weekend-cell');

            const dateStrTH = `${dayData.day}/${dayData.month+1}`;
            cell.innerHTML = `<div class="day-number ${isToday ? 'today' : ''}">
                <span class="md:hidden text-[10px] mr-1 opacity-70">${dayNames[dayData.fullDate.getDay()]}</span>
                ${dayData.day}
            </div>`;

            let hasShiftToday = false;
            if (isFocusedMode) {
                hasShiftToday = dayData.shifts.some(s => s.empId === focusedEmpId);
                if (!hasShiftToday) {
                    cell.classList.add('cell-off');
                    const watermark = document.createElement('div');
                    watermark.className = 'watermark-off';
                    watermark.textContent = '🌴 หยุด';
                    cell.appendChild(watermark);
                }
            }

            let peopleOnLeave = employees.filter(emp => (emp.leaveRequests || []).includes(dayData.date));
            if(peopleOnLeave.length > 0) {
                if(isFocusedMode) peopleOnLeave = peopleOnLeave.filter(emp => emp.id === focusedEmpId);
                if(peopleOnLeave.length > 0) {
                    const leaveBanner = document.createElement('div');
                    leaveBanner.className = 'cell-leave print:hidden';
                    leaveBanner.textContent = `🛑 ลา: ${peopleOnLeave.map(p=>p.name).join(',')}`;
                    cell.appendChild(leaveBanner);
                }
            }

            const assigned = dayData.shifts.filter(s => s.empId !== 'none').map(s => s.empId);
            if (new Set(assigned).size < assigned.length) cell.classList.add('cell-conflict');

            // ✨ 4. Render UI Dynamically based on shiftTemplates
            shiftTemplates.forEach((template, tIdx) => {
                const sectionShifts = dayData.shifts.filter(s => s.templateId === template.id || (!s.templateId && s.slotName.startsWith(template.name)));

                const section = document.createElement('div');
                section.className = 'shift-section flex-1';

                sectionShifts.forEach(shift => {
                    section.appendChild(createShiftRow(dayData.date, shift, dayData.shifts.indexOf(shift), focusedEmpId));
                });

                const addBtn = document.createElement('button');
                addBtn.type = 'button';
                addBtn.className = 'add-shift-btn print:hidden relative z-20';
                addBtn.textContent = '+';
                addBtn.title = `เพิ่มกะ${template.name}`;
                addBtn.setAttribute('aria-label', addBtn.title + ' ' + dayData.date);
                addBtn.onclick = () => {
                    dayData.shifts.push({ id: 's'+Date.now(), templateId: template.id, slotName: `${template.name}เสริม:`, empId: 'none', hrs: template.workHours, isExtra: true });
                    renderCalendarForPeriod(); updateSaveStatus('ยังไม่บันทึก');
                };
                section.appendChild(addBtn);
                cell.appendChild(section);

                if (tIdx < shiftTemplates.length - 1) {
                    cell.appendChild(Object.assign(document.createElement('div'), {className: 'shift-divider'}));
                }
            });

            calendarBody.appendChild(cell);
        });

        // Keep team-wide blockers visible even when a manager highlights one person.
        const warningsList = report.conflicts.slice();
        for (const person of report.over)
            warningsList.push(person.name + ' ทำงานติดกัน ' + person.longest + ' วัน · ' +
                (person.firstOver.includes('/') ? 'เกิน 6 วันตั้งแต่ ' : '') + person.firstOver);
        scheduleWarnings.textContent = warningsList.join('  •  ');
        scheduleWarnings.classList.toggle('hidden', !warningsList.length);
        const info = document.getElementById('empty-slot-info');
        info.classList.toggle('hidden', !report.missing);
        info.textContent = !employees.length ? 'แผนกนี้ไม่มีพนักงานในรอบนี้ เลือกแผนกอื่นหรือเพิ่มพนักงานที่ทะเบียนพนักงาน'
            : !canAssign() ? 'ไม่มีพนักงานที่ลงกะได้ในรอบนี้ ตรวจวันหยุดและวันลา หรือเปลี่ยนแผนก'
            : 'จัดแล้ว ' + (report.total - report.missing) + '/' + report.total + ' กะหลัก · ยังขาด ' + report.missing + ' กะ';
        if (report.missing && employees.length && !readOnly) {
            const next = document.createElement('button');
            next.type = 'button';
            next.textContent = 'ไปยังกะว่างแรก';
            next.onclick = () => {
                if (focusEmpSelect.value !== 'all') {
                    focusEmpSelect.value = 'all';
                    focusEmpSelect.dispatchEvent(new Event('change'));
                }
                const gap = calendarBody.querySelector('.shift-select.is-empty[data-main]');
                gap?.scrollIntoView({block:'center'});
                gap?.focus({preventScroll:true});
            };
            info.append(next);
        }
        validateAndSummarize();
    }

    function createShiftRow(dateString, shift, index, focusedEmpId) {
        const wrapper = document.createElement('div');
        wrapper.className = 'shift-assignment relative z-20 transition-opacity duration-300';

        if (focusedEmpId !== 'all' && shift.empId !== focusedEmpId) {
            wrapper.classList.add('opacity-30');
            wrapper.style.pointerEvents = 'none';
        }

        let slotLabelHtml = `<span class="shift-label">${shift.slotName}</span>`;
        if(shift.isExtra) {
            slotLabelHtml = `<span class="shift-label cursor-pointer hover:underline font-bold print:hidden" data-v8-danger title="ลบกะ" data-remove-shift>ลบ(x)</span>`;
        }
        wrapper.innerHTML = slotLabelHtml;
        wrapper.querySelector('[data-remove-shift]')?.addEventListener('click', () => window.removeShift(dateString, index));

        const select = document.createElement('select');
        select.className = 'shift-select';
        if (!shift.isExtra) select.dataset.main = '';
        select.setAttribute('aria-label', shift.slotName + ' ' + dateString);
        select.appendChild(new Option('--- ว่าง ---', 'none'));

        let isEmpExist = false;
        employees.filter(emp => emp.id === shift.empId || planner.eligible(emp, dateString)).forEach(emp => {
            const free = rotation.available(emp, scheduleData.find(d => d.date === dateString));
            const opt = new Option(emp.name + (free ? '' : ' (ไม่ว่าง)'), emp.id);
            opt.disabled = !free && shift.empId !== emp.id;
            if(emp.id === shift.empId) { opt.selected = true; isEmpExist = true; }
            select.appendChild(opt);
        });

        if (!isEmpExist && shift.empId !== 'none') { shift.empId = 'none'; select.value = 'none'; }
        updateSelectColor(select, shift.empId);

        const hrsInput = document.createElement('input');
        hrsInput.type = 'number'; hrsInput.step = '0.5'; hrsInput.className = 'shift-hours';
        hrsInput.value = shift.hrs; hrsInput.title = 'ชั่วโมง';
        hrsInput.setAttribute('aria-label', 'ชั่วโมง ' + shift.slotName + ' ' + dateString);

        select.addEventListener('change', (e) => {
            shift.empId = e.target.value; updateSelectColor(e.target, shift.empId);
            renderCalendarForPeriod();
            updateSaveStatus('มีการเปลี่ยนแปลงยังไม่บันทึก');
        });
        hrsInput.addEventListener('change', (e) => {
            shift.hrs = parseFloat(e.target.value) || 0;
            validateAndSummarize(); updateSaveStatus('มีการเปลี่ยนแปลงยังไม่บันทึก');
        });

        wrapper.appendChild(select); wrapper.appendChild(hrsInput);
        return wrapper;
    }

    window.removeShift = function(dateString, index) {
        const dayData = scheduleData.find(d => d.date === dateString);
        if(dayData) {
            dayData.shifts.splice(index, 1);
            renderCalendarForPeriod(); updateSaveStatus('มีการเปลี่ยนแปลงยังไม่บันทึก');
        }
    }

    function updateSelectColor(selectElement, empId) {
        selectElement.className = selectElement.className.replace(/\bcolor-\S+/g, '');
        selectElement.classList.remove('is-empty');
        const empIndex = employees.findIndex(e => e.id === empId);
        if (empId === 'none' || empIndex === -1) selectElement.classList.add('color-none', 'is-empty');
        else selectElement.classList.add(`color-${empIndex % 5}`);
    }

    function validateAndSummarize() {
        const stats = {};
        const empById = new Map(employees.map(e => [e.id, e]));
        employees.forEach(e => stats[e.id] = { workShifts: 0, normalHrs: 0, otHrs: 0, normalPay: 0, otPay: 0, totalPay: 0, byTemplate: {} });

        scheduleData.forEach(day => {
            const dailyHrsByEmp = {};
            day.shifts.forEach(shift => {
                if (shift.empId !== 'none' && stats[shift.empId]) {
                    dailyHrsByEmp[shift.empId] = (dailyHrsByEmp[shift.empId] || 0) + shift.hrs;
                    stats[shift.empId].workShifts += 1;
                    const tpl = getTemplateForShift(shift);
                    if (tpl) stats[shift.empId].byTemplate[tpl.id] = (stats[shift.empId].byTemplate[tpl.id] || 0) + 1;
                }
            });
            for (let empId in dailyHrsByEmp) {
                const totalDailyHrs = dailyHrsByEmp[empId];
                const dayNormHrs = totalDailyHrs > 8 ? 8 : totalDailyHrs;
                const dayOtHrs = totalDailyHrs > 8 ? totalDailyHrs - 8 : 0;
                stats[empId].normalHrs += dayNormHrs;
                stats[empId].otHrs += dayOtHrs;
                const emp = empById.get(empId);
                if (emp) {
                    const calc = computeDailyPay(emp, day.date, dayNormHrs, dayOtHrs);
                    stats[empId].normalPay += calc.normalPay;
                    stats[empId].otPay += calc.otPay;
                }
            }
        });

        const periodEndIso = scheduleData[scheduleData.length - 1]?.date || '';
        employees.forEach(emp => {
            const stat = stats[emp.id];
            if (emp.payType === 'monthly') {
                stat.normalPay = periodEndIso ? rateOn(emp, periodEndIso).baseRate : Number(emp.baseRate || 0);
            }
            stat.totalPay = stat.normalPay + stat.otPay;

            const summaryWork = document.getElementById(`summary-work-${emp.id}`);
            const summaryOt = document.getElementById(`summary-ot-${emp.id}`);
            if(summaryWork) summaryWork.textContent = stat.workShifts;
            if(summaryOt) summaryOt.textContent = stat.otHrs;

            // อัปเดตจำนวนกะแยกตามประเภท (เช้า/บ่าย)
            shiftTemplates.forEach(t => {
                const el = document.getElementById(`summary-tpl-${emp.id}-${t.id}`);
                if (el) el.textContent = stat.byTemplate[t.id] || 0;
            });
            const salShiftsText = document.getElementById(`salary-shifts-${emp.id}`);
            if (salShiftsText) salShiftsText.textContent = 'เข้ากะ: ' + shiftTemplates.map(t => `${t.name} ${stat.byTemplate[t.id] || 0} กะ`).join(' | ') + ` (รวม ${stat.workShifts} กะ)`;

            const salNormalText = document.getElementById(`salary-normal-${emp.id}`);
            const salOtText = document.getElementById(`salary-ot-${emp.id}`);
            const salTotalText = document.getElementById(`salary-total-${emp.id}`);
            if(salNormalText) salNormalText.textContent = emp.payType === 'monthly'
                ? `ฐานเงินเดือนประจำ: ${formatMoney(stat.normalPay)} บ.`
                : `ค่าแรงปกติ: ${formatMoney(stat.normalPay)} บ.`;
            if(salOtText) salOtText.textContent = `ค่า OT: ${formatMoney(stat.otPay)} บ.`;
            if(salTotalText) salTotalText.textContent = `รวมประมาณการ: ${formatMoney(stat.totalPay)} บ.`;
        });
    }

    async function saveSchedule() {
        if (!loaded || loading || readOnly || saveScheduleBtn.disabled) return;
        loading = true;
        updatePlannerControls();
        try {
            currentVersion = await planner.save(scheduleData, employees);
            updateSaveStatus('', true);
            showToast('บันทึกร่างแล้ว', 'success');
        } catch (error) {
            saveStatus.textContent = error.message;
            showToast(error.message, 'error');
        } finally {
            loading = false;
            updatePlannerControls();
        }
    }
    // ---- STAFF MANAGEMENT MODAL ----
    manageStaffBtn.addEventListener('click', () => { renderStaffEditList(); staffModal.classList.remove('hidden'); });
    closeStaffModal.addEventListener('click', () => staffModal.classList.add('hidden'));
    staffModal.addEventListener('click', (e) => { if (e.target === staffModal) staffModal.classList.add('hidden'); });

    function renderStaffEditList() {
        staffEditList.innerHTML = '';
        addNewStaffBtn.disabled = true;
        const roleChoices = [...new Set(employees.map(employee => employee.role))];

        employees.forEach((emp, index) => {
            let offOptions = `<option value="-1">ไม่มี</option>`;
            dayNames.forEach((d, dIdx) => offOptions += `<option value="${dIdx}" ${emp.prefOffDay == dIdx ? 'selected' : ''}>หยุด${d}</option>`);

            let roleOptions = roleChoices.map(r => `<option value="${escapeHTML(r)}" ${emp.role === r ? 'selected' : ''}>${escapeHTML(r)}</option>`).join('');
            let leaveStr = (emp.leaveRequests || []).join(', ');
            const displayBase = Number(emp.baseRate ?? emp.hourlyRate ?? 0);
            const displayOt = Number(emp.otRate ?? 0);
            const unitLabel = payUnitText[emp.payType] || 'บ./ชม.';

            const row = document.createElement('div');
            row.className = 'staff-row grid grid-cols-1 lg:grid-cols-12 gap-2 p-3 items-center';
            row.innerHTML = `
                <div class="col-span-1 lg:col-span-3"><label class="lg:hidden text-xs muted-t">ชื่อ:</label><input type="text" class="control-input w-full text-sm emp-name-edit" value="${escapeHTML(emp.name)}" placeholder="ชื่อ"></div>
                <div class="col-span-1 lg:col-span-2"><label class="lg:hidden text-xs muted-t">ตำแหน่ง:</label><select class="control-input w-full text-sm emp-role-edit">${roleOptions}</select></div>
                <div class="col-span-1 lg:col-span-1"><label class="lg:hidden text-xs muted-t">เรทปกติ (${escapeHTML(unitLabel)}):</label><input type="number" class="control-input w-full text-sm emp-rate-edit" value="${displayBase}" title="เรทปกติ (${escapeHTML(unitLabel)})" placeholder="ปกติ"></div>
                <div class="col-span-1 lg:col-span-1"><label class="lg:hidden text-xs muted-t">เรท OT:</label><input type="number" class="control-input w-full text-sm emp-ot-edit" value="${displayOt}" title="OT ต่อชั่วโมง" placeholder="OT"></div>
                <div class="col-span-1 lg:col-span-2"><label class="lg:hidden text-xs muted-t">วันหยุดประจำ:</label><select class="control-input w-full text-sm emp-off-edit">${offOptions}</select></div>
                <div class="col-span-1 lg:col-span-2"><label class="lg:hidden text-xs muted-t">วันลา (คั่นด้วยลูกน้ำ):</label><input type="text" class="control-input w-full text-sm emp-leave-edit" value="${escapeHTML(leaveStr)}" placeholder="เช่น 10/01/2027 หรือ 2027-01-10"></div>
                <div class="col-span-1 lg:col-span-1 text-right lg:text-center mt-2 lg:mt-0"><button class="btn btn-danger btn-sm w-full lg:w-auto" type="button">ลบ</button></div>
            `;
            row.querySelectorAll('.emp-name-edit,.emp-role-edit,.emp-rate-edit,.emp-ot-edit,button').forEach(control => { control.disabled = true; });
            staffEditList.appendChild(row);
        });
    }

    function normalizeLeaveToken(raw) {
        const value = raw.trim();
        const dmy = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value);
        if (dmy) return `${dmy[3]}-${dmy[2]}-${dmy[1]}`;
        return value;
    }

    function syncStaffInputs() {
        const names = document.querySelectorAll('.emp-name-edit'), roles = document.querySelectorAll('.emp-role-edit');
        const rates = document.querySelectorAll('.emp-rate-edit'), ots = document.querySelectorAll('.emp-ot-edit');
        const offs = document.querySelectorAll('.emp-off-edit'), leaves = document.querySelectorAll('.emp-leave-edit');

        names.forEach((input, i) => {
            const off = parseInt(offs[i].value);
            if (employees[i].prefOffDay !== off) employees[i].offDays = off < 0 ? [] : [off];
            employees[i].prefOffDay = off;
            employees[i].leaveRequests = leaves[i].value.split(',').map(normalizeLeaveToken).filter(s => s.length > 0);
        });
    }

    addNewStaffBtn.addEventListener('click', () => {
        syncStaffInputs();
        employees.push({ id: 'emp_' + Date.now(), name: 'พนักงานใหม่', role: 'ทั่วไป', hourlyRate: 50, otRate: 75, prefOffDay: -1, leaveRequests: [] });
        renderStaffEditList();
    });

    window.removeEmpInModal = function(index) {
        if(confirm('ยืนยันลบพนักงานนี้?\n(กะเดิมจะถูกเปลี่ยนเป็น "ว่าง" หลังบันทึก)')) {
            syncStaffInputs(); employees.splice(index, 1); renderStaffEditList();
        }
    }

    saveStaffBtn.addEventListener('click', () => {
        syncStaffInputs();
        updateSaveStatus('มีการเปลี่ยนแปลงยังไม่บันทึก');
        staffModal.classList.add('hidden');
        updateFocusDropdown();
        renderEmployeePanels(); renderCalendarForPeriod();
        updatePlannerControls();
        showToast('อัปเดตวันหยุดและวันลาแล้ว · กดบันทึกร่างเพื่อเก็บการเปลี่ยนแปลง', 'success');
    });

    // ---- DETAILED PAYSLIP LOGIC ----
    window.openPayslip = function(empId) {
        const emp = employees.find(e => e.id === empId);
        if(!emp) return;

        document.getElementById('payslip-emp-name').textContent = `(${escapeHTML(emp.name)})`;
        document.getElementById('payslip-emp-name').dataset.empName = emp.name;

        const modeNote = emp.payType === 'monthly'
            ? 'เงินเดือนประจำ + OT ตามจริงแต่ละวัน'
            : emp.payType === 'daily'
                ? 'รายวันตามเรทที่มีผลในแต่ละวัน · เกิน 8 ชม./วัน คิด OT'
                : 'รายชั่วโมงตามเรทที่มีผลในแต่ละวัน · เกิน 8 ชม./วัน คิด OT';

        let html = `
            <div class="pay-cond">
                <strong>เงื่อนไข:</strong> ${escapeHTML(rateSummaryText(emp))} (${modeNote})
            </div>
            <table class="pay-table min-w-[500px]">
                <thead>
                    <tr>
                        <th>วันที่</th>
                        <th>กะที่ทำงาน</th>
                        <th class="text-center">ชม. ปกติ</th>
                        <th class="text-center">ชม. OT</th>
                        <th class="text-right">รายรับประมาณ (บาท)</th>
                    </tr>
                </thead>
                <tbody>
        `;

        let totalNormHrs = 0, totalOtHrs = 0, grandTotalPay = 0, totalOtPay = 0;
        let countByTemplate = {}, totalShiftCount = 0;

        scheduleData.forEach(day => {
            let myShifts = day.shifts.filter(s => s.empId === emp.id);
            let totalDailyHrs = myShifts.reduce((sum, s) => sum + s.hrs, 0);

            if (totalDailyHrs > 0) {
                myShifts.forEach(s => {
                    const tpl = getTemplateForShift(s);
                    if (tpl) countByTemplate[tpl.id] = (countByTemplate[tpl.id] || 0) + 1;
                    totalShiftCount++;
                });
                let dailyNormHrs = totalDailyHrs > 8 ? 8 : totalDailyHrs;
                let dailyOtHrs = totalDailyHrs > 8 ? totalDailyHrs - 8 : 0;
                const calc = computeDailyPay(emp, day.date, dailyNormHrs, dailyOtHrs);

                totalNormHrs += dailyNormHrs;
                totalOtHrs += dailyOtHrs;
                totalOtPay += calc.otPay;
                grandTotalPay += calc.total;

                let shiftsStr = myShifts.map(s => `${s.slotName.replace(':','')} (${s.hrs} ชม.)`).join(', ');
                const payCell = emp.payType === 'monthly'
                    ? (calc.otPay > 0 ? `OT ${formatMoney(calc.otPay)}` : 'รวมในเงินเดือน')
                    : formatMoney(calc.total) + (calc.partialDaily ? ' *' : '');

                html += `
                    <tr>
                        <td>${day.day} ${shortMonthNames[day.month]} ${day.fullDate.getFullYear() + 543}</td>
                        <td class="c-muted">${shiftsStr}</td>
                        <td class="text-center">${dailyNormHrs}</td>
                        <td class="text-center ${dailyOtHrs > 0 ? 'c-danger font-bold' : 'c-muted'}">${dailyOtHrs > 0 ? dailyOtHrs : '-'}</td>
                        <td class="text-right c-primary font-medium">${payCell}</td>
                    </tr>
                `;
            }
        });

        const periodEndIso = scheduleData[scheduleData.length - 1]?.date || '';
        const monthlyBase = emp.payType === 'monthly'
            ? (periodEndIso ? rateOn(emp, periodEndIso).baseRate : Number(emp.baseRate || 0))
            : 0;
        if (emp.payType === 'monthly') grandTotalPay = monthlyBase + totalOtPay;

        if (totalNormHrs === 0 && emp.payType !== 'monthly') {
            html += `<tr><td colspan="5" class="text-center c-muted" data-v8-padded>ไม่มีข้อมูลการเข้าทำงานในรอบบิลนี้</td></tr>`;
        } else {
            if (emp.payType === 'monthly') {
                html += `
                    <tr>
                        <td colspan="4" class="text-right c-muted">ฐานเงินเดือนประจำรอบนี้:</td>
                        <td class="text-right font-medium">${formatMoney(monthlyBase)} บาท</td>
                    </tr>
                `;
            }
            html += `
                <tr class="pay-trow">
                    <td colspan="2" class="text-right">ยอดรวมประมาณการ (รอบเดือน):</td>
                    <td class="text-center c-primary">${totalNormHrs} ชม.</td>
                    <td class="text-center c-danger">${totalOtHrs} ชม.</td>
                    <td class="text-right c-success">${formatMoney(grandTotalPay)} บาท</td>
                </tr>
            `;
        }

        html += `</tbody></table>`;

        if (totalShiftCount > 0) {
            const countStr = shiftTemplates.map((t, i) => `${shiftIcons[i] || '🔸'} ${t.name} ${countByTemplate[t.id] || 0} กะ`).join(' | ');
            html += `<div class="pay-sum"><strong>สรุปจำนวนกะ:</strong> ${countStr} (รวมทั้งหมด ${totalShiftCount} กะ)</div>`;
        }

        document.getElementById('payslip-content').innerHTML = html;
        document.getElementById('payslip-modal').classList.remove('hidden');
    };

    const payslipModal = document.getElementById('payslip-modal');
    document.getElementById('print-schedule-payslip').addEventListener('click', () => window.printPayslip());
    document.getElementById('close-payslip-modal').addEventListener('click', () => { payslipModal.classList.add('hidden'); });
    payslipModal.addEventListener('click', (e) => { if (e.target === payslipModal) payslipModal.classList.add('hidden'); });
    document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;
        if (!payslipModal.classList.contains('hidden')) payslipModal.classList.add('hidden');
        else if (!staffModal.classList.contains('hidden')) staffModal.classList.add('hidden');
    });

    window.printPayslip = function() {
        const empName = document.getElementById('payslip-emp-name').dataset.empName;
        const content = document.getElementById('payslip-content').innerHTML;
        const printWindow = window.open('', '', 'height=600,width=800');

        printWindow.document.write('<html><head><title>แจ้งรายละเอียดค่าแรง - ' + escapeHTML(empName) + '</title>');
        printWindow.document.write('<style> body { font-family: "Anuphan", "Sarabun", sans-serif; padding: 20px; color: #333; } table { width: 100%; border-collapse: collapse; margin-top: 15px; font-size: 14px; } th, td { border: 1px solid #999; padding: 8px; text-align: left; } th { background-color: #eee; } .text-center { text-align: center; } .text-right { text-align: right; } .pay-trow { background-color: #f3f4f6; font-weight: bold; } .c-primary { color: #2563eb; } .c-danger { color: #dc2626; } .c-success { color: #16a34a; } .c-muted { color: #666; } .pay-cond, .pay-sum { background: #f3f4f6; padding: 8px 12px; border-radius: 6px; display: inline-block; margin-top: 10px; font-size: 14px; } </style></head><body>');
        printWindow.document.write('<h2>ใบแจ้งรายละเอียดชั่วโมงทำงานและค่าแรง: ' + escapeHTML(empName) + '</h2>');
        printWindow.document.write(content);
        printWindow.document.write('</body></html>');

        printWindow.document.close();
        setTimeout(() => { printWindow.print(); }, 500);
    };

    // ---- EVENT LISTENERS ----
    monthSelect.addEventListener('change', () => {
        if (!confirmLeaveUnsaved()) { monthSelect.value = currentMonth; return; }
        currentMonth = parseInt(monthSelect.value); updateCalendar(currentYear, currentMonth);
    });
    yearSelect.addEventListener('change', () => {
        if (!confirmLeaveUnsaved()) { yearSelect.value = currentYear; return; }
        currentYear = parseInt(yearSelect.value); updateCalendar(currentYear, currentMonth);
    });

    // ปุ่มเลื่อนรอบเดือน ◀ ▶ และกลับรอบปัจจุบัน
    function shiftPeriod(delta) {
        if (!confirmLeaveUnsaved()) return;
        let newMonth = currentMonth + delta, newYear = currentYear;
        if (newMonth < 0) { newMonth = 11; newYear--; }
        if (newMonth > 11) { newMonth = 0; newYear++; }
        if (![...yearSelect.options].some(o => parseInt(o.value) === newYear)) return; // เกินช่วงปีที่รองรับ
        currentMonth = newMonth; currentYear = newYear;
        monthSelect.value = currentMonth; yearSelect.value = currentYear;
        updateCalendar(currentYear, currentMonth);
    }
    document.getElementById('prev-month-btn').addEventListener('click', () => shiftPeriod(-1));
    document.getElementById('next-month-btn').addEventListener('click', () => shiftPeriod(1));
    document.getElementById('today-btn').addEventListener('click', () => {
        if (!confirmLeaveUnsaved()) return;
        currentYear = planner.periodYear; currentMonth = planner.periodMonth;
        monthSelect.value = currentMonth; yearSelect.value = currentYear;
        updateCalendar(currentYear, currentMonth);
    });

    const historyDialog = document.getElementById('schedule-history');
    const historyStatus = document.getElementById('schedule-history-status');
    const historyList = document.getElementById('schedule-history-list');
    const departmentSelect = document.getElementById('planner-department');
    const historyTime = new Intl.DateTimeFormat('th-TH',{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',timeZone:'Asia/Bangkok'});

    function setHistoryBusy(busy) {
        historyList.inert = busy;
        historyDialog.querySelector('form button').disabled = busy;
    }
    historyDialog.addEventListener('cancel', event => {
        if (historyList.inert) event.preventDefault();
    });

    function historyButton(label, callback) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'btn btn-ghost btn-sm';
        button.textContent = label;
        button.addEventListener('click', callback);
        return button;
    }

    async function showHistory() {
        const department = departmentSelect.value;
        if (!department) return;
        if (!historyDialog.open) historyDialog.showModal();
        document.getElementById('schedule-history-scope').textContent =
            departmentSelect.selectedOptions[0].textContent + ' · ' + document.getElementById('month-name').textContent;
        historyList.replaceChildren();
        historyStatus.textContent = 'กำลังโหลดประวัติ…';
        try {
            const versions = await planner.history(currentYear,currentMonth,department);
            if (!historyDialog.open || department !== departmentSelect.value) return;
            historyStatus.textContent = versions.length ? '' : 'ยังไม่มีตารางที่บันทึกในรอบนี้';
            versions.forEach((version,index) => {
                const item = document.createElement('li');
                const caption = document.createElement('span');
                const draft = version.status === 'draft';
                caption.textContent = 'V' + version.version + ' · ' + (draft ? 'ร่าง' : 'ยืนยันแล้ว') + ' · ' + historyTime.format(new Date(version.updated_at));
                const actions = document.createElement('div');
                actions.append(historyButton(draft ? 'เปิดแก้ไข' : 'เปิดดู', () => {
                    if (!confirmLeaveUnsaved()) return;
                    historyDialog.close();
                    updateCalendar(currentYear,currentMonth,version.id);
                }));
                if (draft) actions.append(historyButton('ลบร่าง', async () => {
                    if (!confirmLeaveUnsaved() || !confirm('ลบร่าง V' + version.version + ' และรายการกะในร่างนี้?')) return;
                    setHistoryBusy(true);
                    historyStatus.textContent = 'กำลังลบร่าง…';
                    try {
                        await planner.deleteDraft(version);
                        await updateCalendar(currentYear,currentMonth);
                        showToast('ลบร่างแล้ว','success');
                        if (historyDialog.open) await showHistory();
                    } catch (error) { historyStatus.textContent = error.message; }
                    finally { setHistoryBusy(false); }
                }));
                if (draft) actions.append(historyButton('ตรวจและยืนยัน', async () => {
                    if (!confirmLeaveUnsaved()) return;
                    historyDialog.close();
                    await updateCalendar(currentYear,currentMonth,version.id);
                    if (loaded) await reviewSchedule();
                }));
                if (!draft && index === 0) actions.append(historyButton('สร้างร่างแก้ไข', async () => {
                    if (!confirmLeaveUnsaved()) return;
                    setHistoryBusy(true);
                    historyStatus.textContent = 'กำลังสร้างร่าง…';
                    try {
                        const id = await planner.revise(currentYear,currentMonth,department,version.id);
                        historyDialog.close();
                        await updateCalendar(currentYear,currentMonth,id);
                    } catch (error) { historyStatus.textContent = error.message; }
                    finally { setHistoryBusy(false); }
                }));
                item.append(caption,actions);
                historyList.append(item);
            });
        } catch (error) { historyStatus.textContent = error.message; }
    }

    document.getElementById('schedule-history-btn').addEventListener('click',showHistory);
    async function reviewSchedule() {
        if (!loaded || loading || readOnly) return;
        const report = rotation.review(scheduleData, employees);
        const title = departmentSelect.selectedOptions[0].textContent + ' · ' + document.getElementById('month-name').textContent;
        const needsSave = isDirty || !currentVersion;
        const decision = await window.parent.reviewRoster(title, report, needsSave);
        if (!decision) return;
        loading = true;
        updatePlannerControls();
        try {
            if (needsSave) {
                currentVersion = await planner.save(scheduleData, employees);
                updateSaveStatus('', true);
            }
            await planner.confirmDraft(currentVersion);
            await updateCalendar(currentYear, currentMonth, currentVersion.id);
        } catch (error) {
            saveStatus.className = 'save-status warn';
            saveStatus.textContent = 'ยังไม่ยืนยัน · ' + error.message;
        } finally {
            loading = false;
            updatePlannerControls();
        }
    }
    reviewButton.addEventListener('click', reviewSchedule);
    saveScheduleBtn.addEventListener('click', saveSchedule);
    document.getElementById('unsaved-save-btn').addEventListener('click', saveSchedule);
    printScheduleBtn.addEventListener('click', () => window.print());
    salaryToggle.addEventListener('change', () => salaryCard.classList.toggle('hidden', !salaryToggle.checked));
    autoScheduleBtn.addEventListener('click', autoSchedule);
    clearScheduleBtn.addEventListener('click', () => {
        if(confirm('ล้างตารางทั้งหมดในรอบนี้?')) {
            const end = new Date(currentYear, currentMonth, 25); const start = new Date(currentYear, currentMonth, 26); start.setMonth(start.getMonth() - 1);
            scheduleData.forEach(day => { day.shifts = day.shifts.filter(shift => !shift.isExtra).map(shift => ({...shift, empId:'none', hrs:getTemplateForShift(shift).workHours})); }); renderCalendarForPeriod(); updateSaveStatus('ยังไม่บันทึก');
            showToast('ล้างตารางแล้ว (ยังไม่ได้บันทึก)', 'info');
        }
    });

    // กด Ctrl+S / Cmd+S เพื่อบันทึกตาราง
    document.addEventListener('keydown', (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); saveSchedule(); }
    });

    // เตือนก่อนปิด/รีเฟรชหน้า หากยังไม่ได้บันทึก
    window.addEventListener('beforeunload', (e) => {
        if (isDirty) { e.preventDefault(); e.returnValue = ''; }
    });

    if (planner) init();
});
