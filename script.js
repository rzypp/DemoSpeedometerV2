/* ==========================================================
   PENGATURAN — ubah di sini saja
   ========================================================== */
const CONFIG = {
    // Animasi "Welcome" saat mesin dinyalakan
    showIntro: true,
    welcomeLabel: 'Welcome,',
    ownerName: 'Mr. McElwee',        // nama yang tampil di animasi Welcome
    vehicleName: 'Sentinel GTS',     // nama model di lencana dan di animasi Welcome
    introDuration: 3600,             // ms

    // Ukuran dasar HUD. 1 = ukuran penuh. Ukuran ikut menyesuaikan resolusi layar secara otomatis.
    baseScale: 0.85,

    // Suara peringatan seatbelt (berulang selama seatbelt belum dipakai).
    // File ini ada di folder yang sama dengan index.html. Kosongkan ('') jika tidak ingin memakai suara.
    seatbeltSound: 'carseatbeltwarning1.mp3',
    seatbeltVolume: 1,

    // true  = kedip merah dan suara hanya aktif kalau mesin hidup
    // false = aktif terus selama seatbelt belum dipakai
    warnOnlyWhenEngineOn: true,

    // ----- Gear -----
    gearMax: 8,                      // gear maju normal (1 sampai gearMax)
    // Kalau server mengirim gear di atas gearMax:
    //   'dynamic'  = angkanya tetap tampil (misal 9, 12) dan huruf mengecil otomatis
    //   'infinity' = langsung tampil tanda tak terhingga
    gearOverflow: 'dynamic',
    gearInfinityFrom: 99,            // di atas angka ini (atau nilai Infinity) selalu tampil tak terhingga
    // Server hanya mengirim "gear 0" untuk netral dan mundur. Kalau gear 0 dan kendaraan
    // bergerak lebih cepat dari angka ini (m/s), yang tampil R. Kalau diam, yang tampil N.
    reverseSpeed: 0.6,
    labels: { drive: 'Drive', neutral: 'Neutral', reverse: 'Reverse', over: 'Overdrive' },

    rpmScaleMax: 9,                  // angka maksimum di skala RPM (x1000)
    redline: 0.8,                    // batas zona merah RPM (0 sampai 1)
    lowFuel: 0.2,                    // di bawah ini bar fuel jadi merah
    lowHealth: 0.3,                  // di bawah ini bar health jadi merah
    startupSweep: true,              // bar RPM dan kecepatan menyapu penuh setelah Welcome
    odometerUnit: 'mi',              // 'mi' atau 'km' (input setOdometer tetap dalam mil)

    // Format input setRPM: 'auto' = nilai 0 sampai 1 dibaca apa adanya, nilai di atas 1.5
    // dianggap RPM asli (misal 2500) dan dibagi (rpmScaleMax x 1000). Bisa juga 'normalized' atau 'raw'.
    rpmInput: 'auto',

    // true = selalu tampilkan panel debug. Di FiveM cukup tambahkan ?debug di akhir URL.
    debug: false
};

/* ========================================================== */

// max = kecepatan yang membuat bar kecepatan penuh (dalam satuan yang ditampilkan)
const SCALES = {
    0: { factor: 3.6,      unit: 'km/h',  max: 300 },
    1: { factor: 2.236936, unit: 'mph',   max: 190 },
    2: { factor: 1.943844, unit: 'knots', max: 165 }
};

// tanda tak terhingga digambar sebagai SVG supaya tidak bergantung pada font
const INF_SVG = '<svg viewBox="0 0 24 12" aria-label="infinity"><path d="M12 6C10 3 7.6 2 5.6 2 3.2 2 1.6 3.8 1.6 6s1.6 4 4 4c2 0 4.4-1 6.4-4 2-3 4.4-4 6.4-4 2.4 0 4 1.8 4 4s-1.6 4-4 4c-2 0-4.4-1-6.4-4z"/></svg>';

// Semua nilai terakhir dari server disimpan di sini, lalu ditampilkan oleh fungsi render.
const data = {
    engine: false,
    seatbelts: false,
    speed: 0,          // m/s
    speedMode: 1,      // 0: KMH, 1: MPH, 2: Knots
    rpm: 0,            // 0 sampai 1
    fuel: 1,
    health: 1,
    gear: 0,
    lights: 0,         // 0: off, 1: on, 2: high beam
    odometer: 0        // mil
};

let ready = false;
let el = {};
let sweepValue = 0;
let introTimer = null;
let outTimer = null;
let bootTimer = null;
let bootFillTimer = null;
let powerTimer = null;
let bootRun = 0;               // penanda putaran animasi boot, supaya putaran lama bisa dibatalkan
let bootFill = 1;              // 0 sampai 1, dipakai saat bar terisi pelan setelah Welcome
let reverseLatched = false;
let prevGearNum = null;        // gear angka sebelumnya, untuk penanda naik atau turun gigi
let lastGearText = null;
let shownSpeed = 0;            // angka yang tampil (bergerak halus menuju nilai asli)
let shownRpm = 0;
let rpmPeak = 0;               // penanda puncak RPM yang turun pelan
let rafOn = false;
let settleTimer = null;
let healthSeen = false;
let lastHealth = 1;
const prevSig = {};
const errors = [];

const clamp01 = n => Math.min(1, Math.max(0, Number(n) || 0));

// Menerima true/false, 1/0, dan teks "true"/"false"/"1"/"0" supaya tidak salah baca.
function toBool(v) {
    if (typeof v === 'string') {
        const t = v.trim().toLowerCase();
        return !(t === '' || t === 'false' || t === '0' || t === 'off' || t === 'null' || t === 'undefined');
    }
    return !!v;
}

function logError(e) {
    const msg = e && e.message ? e.message : String(e);
    errors.push(msg);
    if (errors.length > 5) errors.shift();
    if (window.console) console.error('[speedometer]', e);
}

/* ---------- Ukuran otomatis mengikuti layar ---------- */

function fitScale() {
    const root = document.documentElement;
    const w = window.innerWidth || 1920;
    const h = window.innerHeight || 1080;
    const fullScreen = w >= 1000 && h >= 560;

    // layar penuh: ukuran mengikuti resolusi (acuan 1920x1080)
    const k = fullScreen ? Math.min(1.6, Math.max(0.5, Math.min(w / 1920, h / 1080))) : 1;
    let s = CONFIG.baseScale * k;

    // bingkai kecil: perkecil seperlunya supaya HUD tidak terpotong
    if (540 * s + 52 * k > w || 224 * s + 68 * k > h) {
        s = Math.min(s, (w - 52 * k) / 540, (h - 68 * k) / 224);
    }
    s = Math.max(0.2, s);

    root.style.setProperty('--k', k.toFixed(3));
    root.style.setProperty('--scale', s.toFixed(3));
}

/* ---------- Suara seatbelt ---------- */

let audio = null;
let audioUrl = '-';
let audioError = '';          // alasan terakhir kalau suara gagal (tampil di panel debug)
let alarmWanted = false;
let audioRetryAt = 0;
let audioAttempts = 0;
let lastPlayTry = 0;

function createAudio() {
    if (!CONFIG.seatbeltSound) return null;

    try {
        const a = new Audio();
        a.loop = true;
        a.preload = 'auto';
        a.volume = clamp01(CONFIG.seatbeltVolume);

        a.addEventListener('error', () => {
            const code = a.error ? a.error.code : '?';
            audioError = 'gagal memuat file (kode ' + code + ')';
            if (audio === a) audio = null;            // dibuat ulang pada percobaan berikutnya
            audioRetryAt = Date.now() + 3000;         // coba lagi 3 detik kemudian
        });
        a.addEventListener('playing', () => { audioError = ''; });

        // percobaan ulang memakai ?t= supaya hasil 404 yang tersimpan di cache tidak dipakai
        const bust = audioAttempts > 0 ? (CONFIG.seatbeltSound.indexOf('?') < 0 ? '?' : '&') + 't=' + Date.now() : '';
        audioAttempts++;
        a.src = CONFIG.seatbeltSound + bust;
        audioUrl = a.src;
        return a;
    } catch (e) {
        logError(e);
        return null;
    }
}

function ensureAudio() {
    if (audio || !CONFIG.seatbeltSound) return audio;
    if (Date.now() < audioRetryAt) return null;
    audio = createAudio();
    return audio;
}

function setAlarm(on) {
    alarmWanted = on;
    if (!CONFIG.seatbeltSound) return;

    if (!on) {
        if (audio && !audio.paused) {
            audio.pause();
            audio.currentTime = 0;
        }
        return;
    }

    const a = ensureAudio();
    if (!a || !a.paused) return;

    const now = Date.now();
    if (now - lastPlayTry < 500) return;              // jangan mencoba terus-menerus
    lastPlayTry = now;

    const p = a.play();
    if (p && p.catch) {
        p.catch(err => {
            audioError = 'play ditolak: ' + (err && err.name ? err.name : err);
        });
    }
}

// Selama suara dibutuhkan tapi belum bunyi (file baru aktif, atau browser menolak autoplay),
// coba lagi setiap detik. Sentuhan atau klik pertama juga langsung mencoba memutar.
setInterval(() => { if (alarmWanted) setAlarm(true); }, 1000);
['pointerdown', 'keydown', 'touchstart'].forEach(type => {
    window.addEventListener(type, () => { if (alarmWanted) setAlarm(true); }, { passive: true });
});

/* ---------- Fungsi render (menampilkan data ke layar) ---------- */

// Kilatan singkat pada indikator ketika statusnya berubah (bukan saat pertama kali tampil).
function pingIf(key, elm, sig) {
    if (prevSig[key] === undefined) { prevSig[key] = sig; return; }
    if (prevSig[key] === sig) return;
    prevSig[key] = sig;
    elm.classList.remove('ping');
    void elm.offsetWidth;
    elm.classList.add('ping');
    clearTimeout(elm._pingTimer);
    elm._pingTimer = setTimeout(() => elm.classList.remove('ping'), 700);
}

function renderEngine() {
    if (!ready) return;
    el.hud.classList.toggle('engine-off', !data.engine);
    el.engine.classList.toggle('on', data.engine);
    pingIf('engine', el.engine, data.engine);
}

function renderSeatbelt() {
    if (!ready) return;

    const warnNow = !data.seatbelts && (!CONFIG.warnOnlyWhenEngineOn || data.engine);

    el.seatbelts.classList.toggle('ok', data.seatbelts);
    el.seatbelts.classList.toggle('bad', warnNow);
    el.seatbelts.classList.toggle('warn', !data.seatbelts && !warnNow);
    el.hud.classList.toggle('no-belt', warnNow);
    pingIf('belt', el.seatbelts, data.seatbelts ? 'ok' : (warnNow ? 'bad' : 'warn'));
    setAlarm(warnNow);
}

function renderSpeed() {
    if (!ready) return;
    const sc = SCALES[data.speedMode] || SCALES[1];
    const value = data.speed * sc.factor;

    el.speedUnit.textContent = sc.unit;
    // bar langsung mengikuti nilai asli (atau sapuan animasi kalau lebih tinggi)
    el.spdFill.style.setProperty('--v', Math.max(clamp01(value / sc.max), sweepValue).toFixed(4));
    kick();           // angka bergerak halus menuju nilai asli
    renderGear();     // R atau N bergantung pada kecepatan
}

function renderRpm() {
    if (!ready) return;
    // Saat animasi sapuan, tampilkan yang lebih tinggi antara RPM asli dan sapuan,
    // jadi nilai asli tidak pernah tertutup.
    el.rpmFill.style.setProperty('--v', Math.max(data.rpm, sweepValue).toFixed(4));
    el.hud.classList.toggle('redline', data.engine && data.rpm >= CONFIG.redline);
    kick();
}

function renderMeter(fillEl, valueEl, rowEl, value, lowLimit) {
    const v = clamp01(value);
    fillEl.style.setProperty('--v', (v * bootFill).toFixed(4));
    valueEl.textContent = `${Math.round(v * 100)}%`;
    rowEl.classList.toggle('low', v <= lowLimit);
}

function renderFuel() {
    if (ready) renderMeter(el.fuelFill, el.fuel, el.fuelRow, data.fuel, CONFIG.lowFuel);
}

function renderHealth() {
    if (ready) renderMeter(el.healthFill, el.health, el.healthRow, data.health, CONFIG.lowHealth);
}

function renderLights() {
    if (!ready) return;
    el.headlights.classList.toggle('on', data.lights === 1);
    el.headlights.classList.toggle('high', data.lights === 2);
    pingIf('lights', el.headlights, data.lights);
}

function renderOdometer() {
    if (!ready) return;
    const km = CONFIG.odometerUnit === 'km';
    const value = (km ? data.odometer * 1.609344 : data.odometer) * bootFill;

    el.odometer.textContent = String(Math.floor(value)).padStart(7, '0');
    el.odoUnit.textContent = km ? 'km' : 'mi';
}

function renderAll() {
    renderEngine();
    renderSeatbelt();
    renderSpeed();
    renderRpm();
    renderFuel();
    renderHealth();
    renderGear();
    renderLights();
    renderOdometer();
}

/* ---------- Gear: R, N, 1 sampai gearMax, dan tak terhingga ---------- */

// Menerjemahkan nilai gear dari server menjadi jenis: 'r', 'n0' (gear 0), 'inf', atau angka.
function parseGear(raw) {
    if (typeof raw === 'string') {
        const t = raw.trim().toUpperCase();
        if (t === 'R') return { kind: 'r' };
        if (t === 'N') return { kind: 'n' };
        if (t === '\u221E' || t === 'INF' || t === 'INFINITY') return { kind: 'inf' };
        raw = Number(t);
    }

    let n = Number(raw);
    if (n !== n) n = 0;                              // NaN dianggap 0
    if (n === Infinity) return { kind: 'inf' };
    if (n < 0) return { kind: 'r' };                 // gear negatif dianggap mundur
    return { kind: 'num', n: Math.floor(n) };
}

function gearInfo() {
    const p = parseGear(data.gear);
    const L = CONFIG.labels;

    if (p.kind === 'r') return { key: 'r', text: 'R', label: L.reverse };
    if (p.kind === 'n') return { key: 'n', text: 'N', label: L.neutral };
    if (p.kind === 'inf') return { key: 'o', text: '\u221E', label: L.over, inf: true };

    if (p.n >= 1) {
        reverseLatched = false;
        const over = p.n > CONFIG.gearMax;

        if (over && (CONFIG.gearOverflow === 'infinity' || p.n > CONFIG.gearInfinityFrom)) {
            return { key: 'o', text: '\u221E', label: L.over, inf: true };
        }
        return { key: over ? 'o' : 'd', text: String(p.n), label: over ? L.over : L.drive, num: p.n };
    }

    // gear 0: R kalau kendaraan bergerak, N kalau diam.
    // Jeda kecil supaya tidak berkedip antara R dan N di sekitar batas kecepatan.
    if (data.speed >= CONFIG.reverseSpeed) reverseLatched = true;
    else if (data.speed < CONFIG.reverseSpeed / 3) reverseLatched = false;

    return reverseLatched
        ? { key: 'r', text: 'R', label: L.reverse }
        : { key: 'n', text: 'N', label: L.neutral };
}

function gearMarkup(info) {
    return info.inf ? INF_SVG : info.text;
}

function gearSizeClass(info) {
    if (info.inf) return '';
    const len = info.text.length;
    return len <= 1 ? '' : (len === 2 ? 'l2' : (len === 3 ? 'l3' : 'l4'));
}

// Perpindahan gear: karakter lama keluar dan yang baru masuk (naik dari bawah, turun dari atas).
function rollGear(info, dir) {
    const cur = el.gc;
    const ghost = el.gcGhost;
    const canAnimate = typeof cur.animate === 'function';

    if (canAnimate) {
        ghost.getAnimations().forEach(a => a.cancel());
        cur.getAnimations().forEach(a => a.cancel());
        ghost.innerHTML = cur.innerHTML;
        ghost.className = 'gc ghost ' + (cur._size || '');
    }

    cur.innerHTML = gearMarkup(info);
    cur._size = gearSizeClass(info);
    cur.className = 'gc ' + cur._size;

    if (!canAnimate) return;

    try {
        if (dir === 'up' || dir === 'down') {
            const up = dir === 'up';
            ghost.animate(
                [{ opacity: 1, transform: 'translateY(0)' },
                 { opacity: 0, transform: 'translateY(' + (up ? '-55%' : '55%') + ')' }],
                { duration: 190, easing: 'cubic-bezier(0.4, 0, 0.2, 1)', fill: 'forwards' });
            cur.animate(
                [{ opacity: 0, transform: 'translateY(' + (up ? '55%' : '-55%') + ')' },
                 { opacity: 1, transform: 'translateY(0)' }],
                { duration: 230, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' });
        } else {
            ghost.animate([{ opacity: 0.8, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(1.25)' }],
                { duration: 220, easing: 'ease-out', fill: 'forwards' });
            cur.animate([{ opacity: 0, transform: 'scale(0.78)' }, { opacity: 1, transform: 'scale(1)' }],
                { duration: 240, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' });
        }
    } catch (e) {
        logError(e);
    }
}

function renderGear() {
    if (!ready) return;
    const info = gearInfo();

    el.gearBox.classList.toggle('is-r', info.key === 'r');
    el.gearBox.classList.toggle('is-n', info.key === 'n');
    el.gearBox.classList.toggle('is-over', info.key === 'o');
    if (el.gearState.textContent !== info.label) el.gearState.textContent = info.label;

    const num = info.num !== undefined ? info.num : null;

    if (info.text !== lastGearText) {
        let dir = 'fade';
        if (num !== null && prevGearNum !== null) dir = num > prevGearNum ? 'up' : 'down';

        if (lastGearText === null) {
            // tampilan pertama: tanpa animasi
            el.gc.innerHTML = gearMarkup(info);
            el.gc._size = gearSizeClass(info);
            el.gc.className = 'gc ' + el.gc._size;
        } else {
            rollGear(info, dir);
        }

        // penanda naik atau turun gigi (hanya untuk perpindahan antar angka)
        if (dir === 'up' || dir === 'down') {
            el.gearTrend.className = 'gt';
            void el.gearTrend.offsetWidth;
            el.gearTrend.className = 'gt ' + dir;
            el.gearBox.classList.remove('shift-up', 'shift-down');
            void el.gearBox.offsetWidth;
            el.gearBox.classList.add('shift-' + dir);
            clearTimeout(el.gearBox._shiftTimer);
            el.gearBox._shiftTimer = setTimeout(() => el.gearBox.classList.remove('shift-up', 'shift-down'), 600);
        } else {
            // N, R, atau tak terhingga: bersihkan sisa penanda supaya denyut amber saat mundur tidak tertimpa
            el.gearTrend.className = 'gt';
            el.gearBox.classList.remove('shift-up', 'shift-down');
        }
        lastGearText = info.text;
    }

    prevGearNum = num;
}

/* ---------- Gerak halus: angka kecepatan, angka RPM, dan penanda puncak RPM ---------- */

function currentTargets() {
    const sc = SCALES[data.speedMode] || SCALES[1];
    return {
        speed: data.speed * sc.factor,
        rpm: data.rpm * CONFIG.rpmScaleMax,
        cur: Math.max(data.rpm, sweepValue)
    };
}

function paintMotion(cur) {
    el.speed.textContent = Math.round(shownSpeed);
    el.rpmNum.textContent = shownRpm.toFixed(1);

    el.rpmPeak.style.setProperty('--p', rpmPeak.toFixed(4));
    el.rpmPeak.classList.toggle('on', rpmPeak - cur > 0.03);
}

function tick() {
    rafOn = false;
    const t = currentTargets();
    let again = false;

    if (Math.abs(shownSpeed - t.speed) > 0.45) { shownSpeed += (t.speed - shownSpeed) * 0.4; again = true; }
    else shownSpeed = t.speed;

    if (Math.abs(shownRpm - t.rpm) > 0.03) { shownRpm += (t.rpm - shownRpm) * 0.3; again = true; }
    else shownRpm = t.rpm;

    if (rpmPeak > t.cur) { rpmPeak = Math.max(t.cur, rpmPeak - 0.012); again = true; }
    else rpmPeak = t.cur;

    paintMotion(t.cur);
    if (again) { rafOn = true; requestAnimationFrame(tick); }
}

// Langsung menampilkan nilai akhir (dipakai saat awal dan sebagai pengaman kalau animasi tertahan).
function settle() {
    const t = currentTargets();
    shownSpeed = t.speed;
    shownRpm = t.rpm;
    rpmPeak = t.cur;
    paintMotion(t.cur);
}

function kick() {
    if (!ready) return;
    if (!rafOn) { rafOn = true; requestAnimationFrame(tick); }
    clearTimeout(settleTimer);
    settleTimer = setTimeout(() => { rafOn = false; settle(); }, 1800);
}

/* ---------- Welcome, power on, dan sapuan ---------- */

function sweepBars() {
    if (!CONFIG.startupSweep) return;

    const duration = 1300;
    const start = Date.now();
    el.hud.classList.add('sweeping');

    function step() {
        const t = (Date.now() - start) / duration;
        if (t >= 1) {
            sweepValue = 0;
            renderRpm();
            renderSpeed();
            el.hud.classList.remove('sweeping');
            return;
        }
        sweepValue = t < 0.5 ? t * 2 : (1 - t) * 2;
        renderRpm();
        renderSpeed();
        requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
}

function easeOut(t) { return 1 - Math.pow(1 - t, 3); }

// Urutan "power on" setelah Welcome: panel masuk satu per satu, indikator menyala bergantian,
// bar fuel dan health terisi pelan, odometer menghitung naik, bar RPM dan kecepatan menyapu.
function playBoot() {
    const run = ++bootRun;
    clearTimeout(bootTimer);
    clearTimeout(bootFillTimer);
    el.hud.classList.add('boot');
    bootTimer = setTimeout(() => el.hud.classList.remove('boot'), 2500);

    const start = Date.now();
    const duration = 1200;
    bootFill = 0;
    renderFuel(); renderHealth(); renderOdometer();

    (function step() {
        if (run !== bootRun) return;
        const t = (Date.now() - start) / duration;
        if (t >= 1) {
            bootFill = 1;
            renderFuel(); renderHealth(); renderOdometer();
            return;
        }
        bootFill = easeOut(t);
        renderFuel(); renderHealth(); renderOdometer();
        requestAnimationFrame(step);
    })();

    // pengaman kalau animasi tertahan
    bootFillTimer = setTimeout(() => {
        if (run !== bootRun) return;
        bootFill = 1;
        renderFuel(); renderHealth(); renderOdometer();
    }, duration + 500);

    sweepBars();
}

function playIntro() {
    clearTimeout(introTimer);
    clearTimeout(outTimer);
    clearTimeout(powerTimer);
    el.hud.classList.remove('powerdown');

    if (!CONFIG.showIntro) {
        playBoot();
        return;
    }

    el.hud.classList.remove('intro-out');
    el.hud.classList.add('intro-on');

    // keluar dengan sapuan, lalu power on
    outTimer = setTimeout(() => el.hud.classList.add('intro-out'), Math.max(0, CONFIG.introDuration - 650));
    introTimer = setTimeout(() => {
        el.hud.classList.remove('intro-on', 'intro-out');
        playBoot();
    }, CONFIG.introDuration);
}

function stopIntro() {
    bootRun++;
    clearTimeout(introTimer);
    clearTimeout(outTimer);
    clearTimeout(bootTimer);
    clearTimeout(bootFillTimer);
    if (el.hud) el.hud.classList.remove('intro-on', 'intro-out', 'boot', 'sweeping');
    sweepValue = 0;
    bootFill = 1;
    renderFuel(); renderHealth(); renderOdometer(); renderRpm(); renderSpeed();
}

// Menyusun tulisan Welcome: huruf muncul satu per satu, nama otomatis mengecil kalau terlalu panjang.
function buildWelcome() {
    const label = document.getElementById('wLabel');
    label.textContent = '';
    Array.from(CONFIG.welcomeLabel).forEach((ch, i) => {
        const s = document.createElement('span');
        s.style.setProperty('--i', i);
        s.textContent = ch === ' ' ? '\u00A0' : ch;
        label.appendChild(s);
    });

    const name = document.getElementById('wName');
    let size = 56;
    name.textContent = CONFIG.ownerName;
    name.style.fontSize = size + 'px';
    while (name.offsetWidth > 470 && size > 18) {
        size -= 2;
        name.style.fontSize = size + 'px';
    }

    document.getElementById('wCar').textContent = CONFIG.vehicleName;
    document.getElementById('vehicleName').textContent = CONFIG.vehicleName;
}

function buildTicks() {
    const box = document.getElementById('rpmTicks');
    box.textContent = '';
    for (let i = 0; i <= CONFIG.rpmScaleMax; i++) {
        const b = document.createElement('b');
        b.textContent = i;
        if (i / CONFIG.rpmScaleMax >= CONFIG.redline - 0.001) b.className = 'red';
        box.appendChild(b);
    }
}

/* ---------- Fungsi publik (sama seperti template asli) ---------- */

/**
 * @param {boolean} state - true jika mesin hidup.
 */
function setEngine(on) {
    const was = data.engine;
    data.engine = toBool(on);

    if (ready) {
        if (data.engine && !was) playIntro();
        if (!data.engine && was) {
            stopIntro();
            // efek mesin mati: panel meredup dengan kilatan singkat
            el.hud.classList.remove('powerdown');
            void el.hud.offsetWidth;
            el.hud.classList.add('powerdown');
            clearTimeout(powerTimer);
            powerTimer = setTimeout(() => el.hud.classList.remove('powerdown'), 800);
        }
    }

    renderEngine();
    renderSeatbelt();
    renderRpm();
}

/**
 * @param {number} speed - Kecepatan dalam meter per detik (m/s).
 */
function setSpeed(speed) {
    data.speed = Math.abs(Number(speed) || 0);
    renderSpeed();
}

/**
 * @param {number} rpm - Nilai RPM dari 0 sampai 1.
 */
function setRPM(rpm) {
    const n = Number(rpm) || 0;
    const raw = CONFIG.rpmInput === 'raw' || (CONFIG.rpmInput === 'auto' && n > 1.5);
    data.rpm = clamp01(raw ? n / (CONFIG.rpmScaleMax * 1000) : n);
    renderRpm();
}

/**
 * @param {number} fuel - Level bensin dari 0 sampai 1.
 */
function setFuel(fuel) {
    data.fuel = fuel;
    renderFuel();
}

/**
 * @param {number} health - Kondisi kendaraan dari 0 sampai 1.
 */
function setHealth(health) {
    const v = clamp01(health);
    // kendaraan terkena damage: bar health bergetar sebentar (nilai pertama hanya jadi patokan)
    if (ready && healthSeen && v < lastHealth - 0.015) {
        el.healthRow.classList.remove('hit');
        void el.healthRow.offsetWidth;
        el.healthRow.classList.add('hit');
        clearTimeout(el.healthRow._hitTimer);
        el.healthRow._hitTimer = setTimeout(() => el.healthRow.classList.remove('hit'), 800);
    }
    healthSeen = true;
    lastHealth = v;

    data.health = health;
    renderHealth();
}

/**
 * @param {number|string} gear - Gear saat ini. 0 menjadi N atau R, 1 sampai gearMax tampil sebagai angka,
 *                               di atas itu tampil dinamis atau tak terhingga (lihat CONFIG).
 */
function setGear(gear) {
    data.gear = gear;
    renderGear();
}

/**
 * @param {number} state - 0: Off, 1: On, 2: High Beam.
 */
function setHeadlights(level) {
    data.lights = Number(level) || 0;
    renderLights();
}

/**
 * Sein dan kunci tidak ada di tampilan ini. Dua fungsi ini sengaja dibiarkan kosong supaya server
 * yang masih memanggilnya tidak menimbulkan error pada pemanggilan fungsi lainnya.
 */
function setLeftIndicator() {}
function setRightIndicator() {}

/**
 * @param {boolean} state - true jika seatbelt dipakai.
 */
function setSeatbelts(on) {
    data.seatbelts = toBool(on);
    renderSeatbelt();
}

/**
 * @param {number} mode - 0: KMH, 1: MPH, 2: Knots.
 */
function setSpeedMode(mode) {
    data.speedMode = SCALES[mode] ? Number(mode) : 1;
    renderSpeed();
}

/**
 * @param {number} distance - Jarak dalam mil.
 */
function setOdometer(distance) {
    data.odometer = Math.max(0, Number(distance) || 0);
    renderOdometer();
}

/**
 * Tambahan: tampilkan atau sembunyikan seluruh HUD (suara ikut berhenti saat disembunyikan).
 * @param {boolean} visible
 */
function setVisible(visible) {
    visible = toBool(visible);
    if (ready) el.hud.classList.toggle('hidden', !visible);
    if (!visible) setAlarm(false);
    else renderSeatbelt();
}

/* ---------- Pesan dari server (opsional) dan panel debug ---------- */

const API_NAMES = ['setEngine', 'setSpeed', 'setRPM', 'setFuel', 'setHealth', 'setGear',
    'setHeadlights', 'setLeftIndicator', 'setRightIndicator', 'setSeatbelts',
    'setSpeedMode', 'setOdometer', 'setVisible'];

// Setiap fungsi dibungkus supaya satu error tidak mematikan fungsi lainnya.
API_NAMES.forEach(name => {
    const original = window[name];
    window[name] = function () {
        try {
            return original.apply(this, arguments);
        } catch (e) {
            logError(e);
        }
    };
});

// Jika server mengirim lewat postMessage, contoh: { action: 'setSpeed', value: 25 }
window.addEventListener('message', ev => {
    const d = ev.data;
    if (!d || typeof d !== 'object') return;
    const name = d.action || d.type || d.fn || d.name;
    if (!API_NAMES.includes(name) || typeof window[name] !== 'function') return;
    const args = Array.isArray(d.args) ? d.args : [d.value !== undefined ? d.value : (d.state !== undefined ? d.state : d.data)];
    window[name].apply(window, args);
});

function installDebug() {
    const log = {};
    const messages = [];

    const panel = document.createElement('pre');
    panel.style.cssText = 'position:fixed;top:8px;left:8px;margin:0;padding:8px 10px;z-index:9999;' +
        'background:rgba(0,0,0,.78);color:#8ff0a4;font:12px/1.35 Consolas,monospace;border-radius:6px;' +
        'pointer-events:none;max-width:420px;white-space:pre-wrap';
    document.body.appendChild(panel);

    let queued = false;
    const render = () => {
        if (queued) return;
        queued = true;
        requestAnimationFrame(() => {
            queued = false;
            const rows = API_NAMES.map(n => {
                const e = log[n];
                return e ? `${n.padEnd(18)} ${e.args.map(a => JSON.stringify(a)).join(', ')}  x${e.count}`
                         : `${n.padEnd(18)} (belum dipanggil)`;
            });
            const sound = !CONFIG.seatbeltSound ? 'nonaktif'
                : audioError ? audioError
                : audio ? (audio.paused ? 'siap (belum bunyi)' : 'BUNYI') : 'belum dimuat';
            const root = document.documentElement.style;
            panel.textContent = 'DEBUG\n' + rows.join('\n') +
                `\n\nsuara seatbelt: ${sound}\nURL: ${audioUrl}` +
                `\nlayar: ${window.innerWidth}x${window.innerHeight}  skala: ${root.getPropertyValue('--scale')}` +
                (messages.length ? '\n\nMESSAGE:\n' + messages.join('\n') : '') +
                (errors.length ? '\n\nERROR:\n' + errors.slice(-3).join('\n') : '');
        });
    };

    API_NAMES.forEach(name => {
        const wrapped = window[name];
        window[name] = function () {
            const args = Array.prototype.slice.call(arguments);
            const e = log[name] || (log[name] = { args: args, count: 0 });
            e.args = args;
            e.count++;
            render();
            return wrapped.apply(this, args);
        };
    });

    window.addEventListener('error', ev => { errors.push(ev.message); render(); });
    window.addEventListener('message', ev => {
        let text;
        try { text = JSON.stringify(ev.data); } catch (e) { text = String(ev.data); }
        messages.push(text.slice(0, 110));
        if (messages.length > 4) messages.shift();
        render();
    });
    setInterval(render, 1000);
    render();
}

/* ---------- Inisialisasi ---------- */

function init() {
    if (ready) return;

    el = {
        hud: document.getElementById('hud'),
        engine: document.getElementById('engine'),
        seatbelts: document.getElementById('seatbelts'),
        headlights: document.getElementById('headlights'),
        gearBox: document.getElementById('gearBox'),
        gc: document.getElementById('gc'),
        gcGhost: document.getElementById('gcGhost'),
        gearState: document.getElementById('gearState'),
        gearTrend: document.getElementById('gearTrend'),
        speed: document.getElementById('speed'),
        speedUnit: document.getElementById('speedUnit'),
        spdFill: document.getElementById('spdFill'),
        rpmFill: document.getElementById('rpmFill'),
        rpmPeak: document.getElementById('rpmPeak'),
        rpmNum: document.getElementById('rpmNum'),
        odometer: document.getElementById('odometer'),
        odoUnit: document.getElementById('odoUnit'),
        fuel: document.getElementById('fuel'),
        fuelFill: document.getElementById('fuelFill'),
        fuelRow: document.getElementById('fuelRow'),
        health: document.getElementById('health'),
        healthFill: document.getElementById('healthFill'),
        healthRow: document.getElementById('healthRow')
    };

    fitScale();
    window.addEventListener('resize', fitScale);

    buildTicks();
    buildWelcome();
    ensureAudio();

    ready = true;
    renderAll();      // menampilkan data yang sudah diterima sebelum halaman siap
    settle();

    if (CONFIG.debug || /[?&]debug\b/.test(location.search)) installDebug();
}

// Script ada di akhir body, jadi elemen sudah tersedia dan bisa langsung dipakai.
if (document.getElementById('hud')) {
    init();
} else {
    document.addEventListener('DOMContentLoaded', init);
}
