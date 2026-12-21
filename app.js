const API = '../backend/api.php';
const app = document.getElementById('app');
const pageTitle = document.getElementById('page-title');
const pageSubtitle = document.getElementById('page-subtitle');
const topbarActions = document.getElementById('topbar-actions');
const sidebar = document.getElementById('sidebar');
const backdrop = document.getElementById('backdrop');
const toastRoot = document.getElementById('toast-root');

const rp = n => 'Rp' + (Number(n) || 0).toLocaleString('id-ID');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const todayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const addDaysISO = (iso, days) => {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d + days);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
};
const fmtDate = iso => {
  if (!iso) return '—';
  const [y, m, d] = String(iso).split('-').map(Number);
  if (!y || !m || !d) return esc(iso);
  return new Date(y, m - 1, d).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
};

document.getElementById('today-label').textContent = new Date().toLocaleDateString('id-ID', {
  weekday: 'short', day: 'numeric', month: 'short', year: 'numeric'
});

let charts = [];
let pendingPrefill = null;

// Mobile drawer handlers
const toggleNav = open => {
  sidebar.classList.toggle('open', open);
  backdrop.hidden = !open;
};
document.getElementById('open-nav').onclick = () => toggleNav(true);
document.getElementById('close-nav').onclick = () => toggleNav(false);
backdrop.onclick = () => toggleNav(false);

function toast(msg, type = 'success') {
  const el = document.createElement('div');
  el.className = `toast toast--${type}`;
  el.textContent = msg;
  toastRoot.appendChild(el);
  setTimeout(() => el.remove(), 3400);
}

function askConfirm(title, text) {
  return new Promise(resolve => {
    const modal = document.getElementById('confirm-modal');
    const okBtn = document.getElementById('confirm-ok');
    const cancelBtn = document.getElementById('confirm-cancel');
    document.getElementById('confirm-title').textContent = title;
    document.getElementById('confirm-text').textContent = text;
    modal.hidden = false;

    const cleanup = ans => {
      modal.hidden = true;
      okBtn.onclick = null;
      cancelBtn.onclick = null;
      modal.onclick = null;
      document.removeEventListener('keydown', onKey);
      resolve(ans);
    };
    const onKey = e => { if (e.key === 'Escape') cleanup(false); };
    okBtn.onclick = () => cleanup(true);
    cancelBtn.onclick = () => cleanup(false);
    modal.onclick = e => { if (e.target === modal) cleanup(false); };
    document.addEventListener('keydown', onKey);
  });
}

const META = {
  dashboard: ['Dashboard', 'Ringkasan operasional, status kamar hari ini & grafik pendapatan'],
  reservasi: ['Reservasi', 'Kelola pemesanan kamar, check-in, check-out, dan kalkulasi tarif'],
  pembayaran: ['Pembayaran', 'Catat pelunasan tagihan tamu berdasarkan metode pembayaran'],
  tamu: ['Data Tamu', 'Daftar identitas tamu hotel untuk kebutuhan reservasi'],
  kamar: ['Data Kamar', 'Atur nomor kamar, tipe kamar, dan kondisi kesiapan kamar'],
  tipe_kamar: ['Tipe Kamar', 'Master kategori kamar beserta tarif per malam dan kapasitas'],
};

const MENU = {
  tipe_kamar: [
    'Tipe Kamar',
    [
      ['nama', 'Nama Tipe', 'text', { placeholder: 'cth. Executive Suite' }],
      ['harga', 'Harga per Malam (Rp)', 'number', { min: 1, placeholder: '500000' }],
      ['kapasitas', 'Kapasitas (Orang)', 'number', { min: 1, placeholder: '2' }],
    ],
  ],
  kamar: [
    'Kamar',
    [
      ['no_kamar', 'Nomor Kamar', 'text', { placeholder: 'cth. 103' }],
      ['tipe_id', 'Tipe Kamar', { ref: 'tipe_kamar', teks: x => `${x.nama} (${rp(x.harga)}/mlm)` }],
      ['kondisi', 'Kondisi', ['Siap', 'Perbaikan']],
    ],
  ],
  tamu: [
    'Tamu',
    [
      ['nik', 'NIK / No. Identitas', 'text', { placeholder: '16 digit NIK' }],
      ['nama', 'Nama Lengkap', 'text', { placeholder: 'cth. Andi Wijaya' }],
      ['no_hp', 'No. HP / WhatsApp', 'text', { placeholder: '08xxxxxxxxxx' }],
      ['email', 'Email', 'email', { optional: true, placeholder: 'opsional@email.com' }],
    ],
  ],
  reservasi: [
    'Reservasi',
    [
      ['tamu_id', 'Tamu', { ref: 'tamu', teks: x => `${x.nama} (${x.nik})` }],
      ['kamar_id', 'Kamar', {
        ref: 'kamar',
        extra: ['tipe_kamar'],
        teks: (x, ex) => {
          const tp = ex.tipe_kamar?.[x.tipe_id];
          const labelHarga = tp ? `${tp.nama} · ${rp(tp.harga)}/mlm` : '';
          const tag = x.kondisi === 'Perbaikan' ? ' [Perbaikan]' : '';
          return `Kamar ${x.no_kamar}${labelHarga ? ' — ' + labelHarga : ''}${tag}`;
        },
      }],
      ['checkin', 'Check-in', 'date'],
      ['checkout', 'Check-out', 'date'],
      ['status', 'Status', ['Booking', 'Check-in', 'Selesai', 'Batal']],
    ],
  ],
  pembayaran: [
    'Pembayaran',
    [
      ['reservasi_id', 'Reservasi', {
        ref: 'reservasi',
        extra: ['tamu', 'kamar'],
        teks: (x, ex) => {
          const nama = ex.tamu?.[x.tamu_id]?.nama || `Tamu #${x.tamu_id}`;
          const kmr = ex.kamar?.[x.kamar_id]?.no_kamar || x.kamar_id;
          const sisa = Math.max(0, Number(x.total) - Number(x.sudah_bayar || 0));
          return `#${x.id} — ${nama} (Kamar ${kmr}) · Sisa ${rp(sisa)}`;
        },
      }],
      ['tanggal', 'Tanggal Bayar', 'date'],
      ['jumlah', 'Jumlah Bayar (Rp)', 'number', { min: 1, placeholder: 'Nominal pembayaran' }],
      ['metode', 'Metode', ['Tunai', 'Transfer', 'QRIS']],
    ],
  ],
};

async function panggil(url, opt) {
  const res = await fetch(API + url, {
    headers: opt?.body ? { 'Content-Type': 'application/json' } : undefined,
    ...opt,
  });
  let data = {};
  try { data = await res.json(); } catch { data = {}; }
  if (!res.ok) throw new Error(data.error || `Error server (${res.status})`);
  return data;
}

const badgeClass = val => ({
  Booking: 'badge--booking',
  'Check-in': 'badge--checkin',
  Selesai: 'badge--selesai',
  Batal: 'badge--batal',
  Siap: 'badge--siap',
  Perbaikan: 'badge--perbaikan',
  Kosong: 'badge--kosong',
  Terisi: 'badge--terisi',
  Tunai: 'badge--metode',
  Transfer: 'badge--metode',
  QRIS: 'badge--metode',
}[val] || '');

const renderBadge = val => `<span class="badge ${badgeClass(val)}">${esc(val)}</span>`;

async function dashboard() {
  const s = await panggil('?r=stats');
  const k = s.kartu;

  topbarActions.innerHTML = `<a href="#reservasi" class="btn btn-primary">+ Reservasi Baru</a>`;

  const kartu = [
    ['Kamar Siap Hari Ini', `${k.kamar_tersedia} / ${k.kamar}`, `${k.kamar_terisi} terisi · ${k.kamar_perbaikan} perbaikan`, 'kpi-icon--success',
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M2 4v16M2 8h18a2 2 0 0 1 2 2v10M2 17h20M6 8v9"/></svg>'],
    ['Total Tamu Terdaftar', k.tamu, 'Profil tamu aktif di sistem', 'kpi-icon--info',
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/></svg>'],
    ['Reservasi Aktif', k.reservasi_aktif, `${k.reservasi} total riwayat reservasi`, '',
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>'],
    ['Total Pendapatan', rp(k.pendapatan), k.piutang > 0 ? `Sisa tagihan: ${rp(k.piutang)}` : 'Semua tagihan lunas', 'kpi-icon--gold',
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg>'],
  ];

  const grafik = [
    ['bulan', 'bar', 'Pendapatan per Bulan'],
    ['tipe', 'doughnut', 'Reservasi per Tipe Kamar'],
    ['status', 'pie', 'Distribusi Status Reservasi'],
  ];

  app.innerHTML = `
    <section class="kpi-grid">
      ${kartu.map(([label, val, sub, cls, icon]) => `
        <article class="kpi-card">
          <div class="kpi-top">
            <span>${label}</span>
            <div class="kpi-icon ${cls}">${icon}</div>
          </div>
          <div class="kpi-value">${val}</div>
          <div class="kpi-sub">${sub}</div>
        </article>
      `).join('')}
    </section>

    <section class="card">
      <div class="card-head">
        <h3>Papan Status Kamar Hari Ini</h3>
        <div class="filter-pills" id="board-filters">
          ${['Semua', 'Kosong', 'Terisi', 'Perbaikan'].map((st, idx) =>
            `<button type="button" class="pill-btn ${idx === 0 ? 'active' : ''}" data-filter="${st}">${st}</button>`
          ).join('')}
        </div>
      </div>
      <div class="card-body">
        <div class="room-board" id="room-board">
          ${s.papan.map(p => `
            <div class="room-tile ${p.status}" data-status="${p.status}" data-kamar-id="${p.id}">
              <div class="room-tile-head">
                <span class="room-num">${esc(p.no_kamar)}</span>
                ${renderBadge(p.status)}
              </div>
              <div class="room-type">${esc(p.tipe)} · ${rp(p.harga)}</div>
              <div class="room-meta">
                ${p.status === 'Terisi'
                  ? `Tamu: <strong>${esc(p.tamu_nama)}</strong><br>Check-out: ${fmtDate(p.checkout)}`
                  : p.status === 'Perbaikan'
                    ? 'Sedang perawatan kamar'
                    : `Kapasitas ${p.kapasitas} orang · Siap huni`}
              </div>
              ${p.status === 'Kosong' ? '<div class="room-cta">Klik untuk pesan kamar →</div>' : ''}
            </div>
          `).join('')}
        </div>
      </div>
    </section>

    <section class="chart-grid">
      ${grafik.map(([id, , judul]) => `
        <article class="card">
          <div class="card-head"><h3>${judul}</h3></div>
          <div class="card-body">
            ${typeof Chart !== 'undefined'
              ? `<div class="chart-wrap"><canvas id="${id}"></canvas></div>`
              : `<div class="chart-fallback">Grafik tidak dapat dimuat (CDN Chart.js offline). Data tabel & KPI tetap aktif.</div>`}
          </div>
        </article>
      `).join('')}
    </section>

    <section class="card table-card">
      <div class="card-head">
        <h3>Reservasi Terbaru</h3>
        <a href="#reservasi" class="btn btn-ghost btn-sm">Lihat Semua</a>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>ID</th><th>Tamu</th><th>Kamar</th><th>Menginap</th><th>Status</th><th>Total & Pelunasan</th>
            </tr>
          </thead>
          <tbody>
            ${s.terbaru.length ? s.terbaru.map(r => {
              const sisa = Math.max(0, Number(r.total) - Number(r.sudah_bayar));
              return `
                <tr>
                  <td>#${r.id}</td>
                  <td><strong>${esc(r.tamu_nama)}</strong></td>
                  <td>Kamar ${esc(r.no_kamar)} <span style="color:var(--text-muted)">(${esc(r.tipe_kamar)})</span></td>
                  <td>${fmtDate(r.checkin)} → ${fmtDate(r.checkout)}</td>
                  <td>${renderBadge(r.status)}</td>
                  <td>
                    <strong>${rp(r.total)}</strong>
                    ${r.status === 'Batal' ? '' : sisa === 0
                      ? ' <span class="badge badge--lunas">Lunas</span>'
                      : ` <span class="badge badge--belum">Sisa ${rp(sisa)}</span>`}
                  </td>
                </tr>`;
            }).join('') : `<tr><td colspan="6" class="empty-state">Belum ada data reservasi.</td></tr>`}
          </tbody>
        </table>
      </div>
    </section>
  `;

  // Filter papan kamar
  const boardFilters = document.getElementById('board-filters');
  boardFilters.onclick = e => {
    const btn = e.target.closest('[data-filter]');
    if (!btn) return;
    const f = btn.dataset.filter;
    boardFilters.querySelectorAll('.pill-btn').forEach(b => b.classList.toggle('active', b === btn));
    document.querySelectorAll('#room-board .room-tile').forEach(tile => {
      tile.hidden = f !== 'Semua' && tile.dataset.status !== f;
    });
  };

  // Klik kamar kosong -> langsung ke form reservasi dengan kamar terpilih
  document.getElementById('room-board').onclick = e => {
    const tile = e.target.closest('.room-tile.Kosong');
    if (!tile) return;
    pendingPrefill = { route: 'reservasi', values: { kamar_id: tile.dataset.kamarId } };
    location.hash = '#reservasi';
  };

  if (typeof Chart !== 'undefined') {
    const palette = ['#0ea5e9', '#f97316', '#10b981', '#6366f1', '#ec4899'];
    charts = grafik.map(([id, type]) => new Chart(document.getElementById(id), {
      type,
      data: {
        labels: s[id].map(x => x.label),
        datasets: [{
          label: id === 'bulan' ? 'Pendapatan' : 'Jumlah',
          data: s[id].map(x => x.nilai),
          backgroundColor: type === 'bar' ? ['#0ea5e9', '#6366f1', '#10b981', '#f97316', '#ec4899'] : palette,
          borderRadius: type === 'bar' ? 8 : 0,
          borderWidth: type === 'bar' ? 0 : 2,
          borderColor: '#ffffff',
        }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: type !== 'bar', position: 'bottom' },
          tooltip: id === 'bulan' ? {
            callbacks: { label: ctx => ` ${rp(ctx.parsed.y)}` }
          } : undefined,
        },
        scales: type === 'bar' ? {
          y: {
            beginAtZero: true,
            ticks: { callback: v => 'Rp' + Number(v).toLocaleString('id-ID') },
          },
        } : undefined,
      },
    }));
  }
}

async function halaman(r) {
  const [judul, kolom] = MENU[r];
  topbarActions.innerHTML = '';

  const data = await panggil('?r=' + r);

  // Muat tabel relasi yang dibutuhkan dropdown & tampilan
  const refs = {};
  const rawRefs = {};
  const extraTables = new Set();
  for (const [, , t] of kolom) {
    if (t?.ref) {
      extraTables.add(t.ref);
      (t.extra || []).forEach(ex => extraTables.add(ex));
    }
  }
  await Promise.all([...extraTables].map(async tbl => {
    const rows = await panggil('?r=' + tbl);
    rawRefs[tbl] = Object.fromEntries(rows.map(x => [String(x.id), x]));
  }));
  for (const [k, , t] of kolom) {
    if (t?.ref) {
      const list = Object.values(rawRefs[t.ref]);
      refs[k] = Object.fromEntries(list.map(x => [String(x.id), t.teks(x, rawRefs)]));
    }
  }

  const inputField = ([k, label, t = 'text', opts = {}]) => {
    const optTag = opts.optional ? ' <span class="opt">(opsional)</span>' : '';
    if (Array.isArray(t) || t?.ref) {
      const ops = Array.isArray(t) ? t.map(v => [v, v]) : Object.entries(refs[k]);
      return `
        <div class="field">
          <label for="f-${k}">${label}${optTag}</label>
          <select id="f-${k}" name="${k}" required>
            ${ops.length ? ops.map(([v, x]) => `<option value="${esc(v)}">${esc(x)}</option>`).join('') : '<option value="">— Belum ada data —</option>'}
          </select>
        </div>`;
    }
    const attrs = [
      `id="f-${k}"`,
      `name="${k}"`,
      `type="${t}"`,
      opts.optional ? '' : 'required',
      opts.min ? `min="${opts.min}"` : '',
      opts.placeholder ? `placeholder="${esc(opts.placeholder)}"` : '',
    ].filter(Boolean).join(' ');
    return `<div class="field"><label for="f-${k}">${label}${optTag}</label><input ${attrs}></div>`;
  };

  const tampil = (row, k) => {
    if (refs[k]) {
      // Ringkas tampilan referensi pada tabel agar tetap rapi
      if (r === 'reservasi' && k === 'kamar_id') {
        const kmr = rawRefs.kamar?.[String(row[k])];
        const tp = kmr ? rawRefs.tipe_kamar?.[String(kmr.tipe_id)] : null;
        return kmr ? `<strong>Kamar ${esc(kmr.no_kamar)}</strong>${tp ? ` <span style="color:var(--text-muted)">(${esc(tp.nama)})</span>` : ''}` : esc(row[k]);
      }
      if (r === 'reservasi' && k === 'tamu_id') {
        const tm = rawRefs.tamu?.[String(row[k])];
        return tm ? `<strong>${esc(tm.nama)}</strong>` : esc(row[k]);
      }
      return esc(refs[k][String(row[k])] ?? row[k]);
    }
    if (['harga', 'jumlah', 'total'].includes(k)) return `<strong>${rp(row[k])}</strong>`;
    if (['checkin', 'checkout', 'tanggal'].includes(k)) return fmtDate(row[k]);
    if (['status', 'kondisi', 'metode'].includes(k)) return renderBadge(row[k]);
    if (row[k] === null || row[k] === '') return '<span style="color:var(--text-muted)">—</span>';
    return esc(row[k]);
  };

  const head = [['id', 'ID'], ...kolom, ...(r === 'reservasi' ? [['total', 'Total & Tagihan']] : [])];
  const filterStatuses = r === 'reservasi'
    ? ['Semua', 'Booking', 'Check-in', 'Selesai', 'Batal']
    : r === 'kamar' ? ['Semua', 'Siap', 'Perbaikan'] : [];

  app.innerHTML = `
    <section class="card">
      <div class="card-head">
        <h3 id="form-heading">Tambah ${judul}</h3>
        <span id="form-mode" class="badge badge--mode">Mode Tambah</span>
      </div>
      <div class="card-body">
        <div id="pesan" class="alert alert-error" hidden></div>
        <form id="crud-form">
          <div class="form-grid">${kolom.map(inputField).join('')}</div>
          <div class="form-footer">
            <div id="form-summary"></div>
            <div class="form-actions">
              <button type="reset" class="btn btn-ghost">Reset / Batal</button>
              <button id="simpan" type="submit" class="btn btn-primary">Tambah ${judul}</button>
            </div>
          </div>
        </form>
      </div>
    </section>

    <section class="card table-card">
      <div class="card-head">
        <div class="toolbar" style="width:100%">
          <div class="search-box">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
            <input id="cari" type="search" placeholder="Cari ${judul.toLowerCase()}...">
          </div>
          ${filterStatuses.length ? `
            <div class="filter-pills" id="status-filters">
              ${filterStatuses.map((st, idx) => `<button type="button" class="pill-btn ${idx === 0 ? 'active' : ''}" data-st="${st}">${st}</button>`).join('')}
            </div>
          ` : ''}
          <span id="count-info" style="font-size:12.5px;color:var(--text-muted);font-weight:600">${data.length} data</span>
        </div>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>${head.map(h => `<th>${h[1]}</th>`).join('')}<th>Aksi</th></tr>
          </thead>
          <tbody id="tbody-data">
            ${data.length ? data.map(row => {
              const statusVal = row.status || row.kondisi || '';
              let quickBtns = '';
              if (r === 'reservasi') {
                if (row.status === 'Booking') {
                  quickBtns += `<button type="button" class="btn btn-sm btn-soft-success" data-status-id="${row.id}" data-next="Check-in">Check-in</button>`;
                } else if (row.status === 'Check-in') {
                  quickBtns += `<button type="button" class="btn btn-sm btn-soft-info" data-status-id="${row.id}" data-next="Selesai">Check-out</button>`;
                }
                const sisa = Math.max(0, Number(row.total) - Number(row.sudah_bayar || 0));
                if (row.status !== 'Batal' && sisa > 0) {
                  quickBtns += `<button type="button" class="btn btn-sm btn-ghost" data-bayar="${row.id}">Bayar</button>`;
                }
              }

              return `
                <tr class="baris" data-id="${row.id}" data-st="${esc(statusVal)}">
                  ${head.map(([k]) => {
                    if (r === 'reservasi' && k === 'total') {
                      const sisa = Math.max(0, Number(row.total) - Number(row.sudah_bayar || 0));
                      const tag = row.status === 'Batal' ? '' : sisa === 0
                        ? '<span class="badge badge--lunas">Lunas</span>'
                        : `<span class="badge badge--belum">Sisa ${rp(sisa)}</span>`;
                      return `<td><strong>${rp(row.total)}</strong> ${tag}</td>`;
                    }
                    return `<td>${k === 'id' ? `#${row.id}` : tampil(row, k)}</td>`;
                  }).join('')}
                  <td>
                    <div class="row-actions">
                      ${quickBtns}
                      <button type="button" class="btn btn-sm btn-ghost" data-edit="${row.id}">Ubah</button>
                      <button type="button" class="btn btn-sm btn-soft-danger" data-hapus="${row.id}">Hapus</button>
                    </div>
                  </td>
                </tr>`;
            }).join('') : `<tr><td colspan="${head.length + 1}" class="empty-state">Belum ada data ${judul.toLowerCase()}.</td></tr>`}
          </tbody>
        </table>
      </div>
    </section>
  `;

  const form = document.getElementById('crud-form');
  const pesan = document.getElementById('pesan');
  const simpan = document.getElementById('simpan');
  const formHeading = document.getElementById('form-heading');
  const formMode = document.getElementById('form-mode');
  const formSummary = document.getElementById('form-summary');
  const tbody = document.getElementById('tbody-data');
  let id = 0;

  const setPesan = msg => {
    pesan.textContent = msg || '';
    pesan.hidden = !msg;
  };

  const applyDefaults = () => {
    if (r === 'reservasi') {
      form.elements.checkin.value = todayISO();
      form.elements.checkout.value = addDaysISO(todayISO(), 1);
    }
    if (r === 'pembayaran') {
      form.elements.tanggal.value = todayISO();
      prefillPaymentAmount();
    }
    updateSummary();
  };

  const prefillPaymentAmount = () => {
    if (r !== 'pembayaran' || id !== 0) return;
    const resId = form.elements.reservasi_id?.value;
    const resObj = rawRefs.reservasi?.[String(resId)];
    if (resObj) {
      const sisa = Math.max(0, Number(resObj.total) - Number(resObj.sudah_bayar || 0));
      form.elements.jumlah.value = sisa > 0 ? sisa : '';
    }
  };

  const updateSummary = () => {
    if (r === 'reservasi') {
      const kmr = rawRefs.kamar?.[String(form.elements.kamar_id?.value)];
      const tp = kmr ? rawRefs.tipe_kamar?.[String(kmr.tipe_id)] : null;
      const ci = form.elements.checkin?.value;
      const co = form.elements.checkout?.value;
      if (ci && co && co > ci && tp) {
        const nights = Math.round((new Date(co) - new Date(ci)) / 86400000);
        formSummary.innerHTML = `<div class="summary-box">Estimasi: <strong>${nights} malam × ${rp(tp.harga)} = ${rp(nights * Number(tp.harga))}</strong></div>`;
        return;
      }
      formSummary.innerHTML = '<div class="summary-box">Pilih kamar & tanggal valid untuk menghitung total tarif</div>';
    } else if (r === 'pembayaran') {
      const resObj = rawRefs.reservasi?.[String(form.elements.reservasi_id?.value)];
      if (resObj) {
        const sisa = Math.max(0, Number(resObj.total) - Number(resObj.sudah_bayar || 0));
        formSummary.innerHTML = `<div class="summary-box">Total tagihan: <strong>${rp(resObj.total)}</strong> · Sisa belum dibayar: <strong>${rp(sisa)}</strong></div>`;
        return;
      }
      formSummary.innerHTML = '';
    } else {
      formSummary.innerHTML = '';
    }
  };

  if (r === 'reservasi') {
    ['kamar_id', 'checkin', 'checkout'].forEach(f => form.elements[f]?.addEventListener('change', updateSummary));
  }
  if (r === 'pembayaran') {
    form.elements.reservasi_id?.addEventListener('change', () => {
      prefillPaymentAmount();
      updateSummary();
    });
  }

  applyDefaults();

  // Baca prefill dari portal awal (root index.html) jika ada
  if (!pendingPrefill) {
    try {
      const saved = sessionStorage.getItem('grandstay_prefill');
      if (saved) {
        pendingPrefill = JSON.parse(saved);
        sessionStorage.removeItem('grandstay_prefill');
      }
    } catch {}
  }

  // Terapkan prefill lintas halaman (mis. klik kamar kosong / tombol bayar)
  if (pendingPrefill && pendingPrefill.route === r) {
    Object.entries(pendingPrefill.values).forEach(([k, v]) => {
      if (form.elements[k]) form.elements[k].value = v;
    });
    pendingPrefill = null;
    if (r === 'pembayaran') prefillPaymentAmount();
    updateSummary();
  }

  form.onreset = () => {
    setTimeout(() => {
      id = 0;
      setPesan('');
      simpan.textContent = `Tambah ${judul}`;
      formHeading.textContent = `Tambah ${judul}`;
      formMode.textContent = 'Mode Tambah';
      tbody.querySelectorAll('tr.editing-row').forEach(tr => tr.classList.remove('editing-row'));
      applyDefaults();
    }, 0);
  };

  form.onsubmit = async e => {
    e.preventDefault();
    setPesan('');
    const wasEdit = id > 0;
    try {
      await panggil(`?r=${r}&id=${id}`, {
        method: 'POST',
        body: JSON.stringify(Object.fromEntries(new FormData(form))),
      });
      toast(wasEdit ? `Perubahan ${judul.toLowerCase()} berhasil disimpan` : `${judul} baru berhasil ditambahkan`);
      await halaman(r);
    } catch (err) {
      setPesan(err.message);
      toast(err.message, 'error');
    }
  };

  tbody.onclick = async e => {
    const editBtn = e.target.closest('[data-edit]');
    const hapusBtn = e.target.closest('[data-hapus]');
    const statusBtn = e.target.closest('[data-status-id]');
    const bayarBtn = e.target.closest('[data-bayar]');

    if (editBtn) {
      const editId = editBtn.dataset.edit;
      const row = data.find(x => String(x.id) === String(editId));
      if (!row) return;
      kolom.forEach(([k]) => {
        if (form.elements[k]) form.elements[k].value = row[k] ?? '';
      });
      id = Number(editId);
      setPesan('');
      simpan.textContent = 'Simpan Perubahan';
      formHeading.textContent = `Ubah ${judul} #${id}`;
      formMode.textContent = `Mengubah #${id}`;
      tbody.querySelectorAll('tr.editing-row').forEach(tr => tr.classList.remove('editing-row'));
      editBtn.closest('tr')?.classList.add('editing-row');
      updateSummary();
      form.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }

    if (statusBtn) {
      const targetId = statusBtn.dataset.statusId;
      const nextStatus = statusBtn.dataset.next;
      try {
        await panggil(`?r=reservasi&aksi=status&id=${targetId}`, {
          method: 'POST',
          body: JSON.stringify({ status: nextStatus }),
        });
        toast(`Reservasi #${targetId} diubah ke ${nextStatus}`);
        await halaman(r);
      } catch (err) {
        setPesan(err.message);
        toast(err.message, 'error');
      }
    }

    if (bayarBtn) {
      pendingPrefill = { route: 'pembayaran', values: { reservasi_id: bayarBtn.dataset.bayar } };
      location.hash = '#pembayaran';
    }

    if (hapusBtn) {
      const hapusId = hapusBtn.dataset.hapus;
      const ok = await askConfirm(`Hapus ${judul} #${hapusId}?`, 'Data yang sudah dihapus tidak dapat dikembalikan.');
      if (!ok) return;
      try {
        await panggil(`?r=${r}&id=${hapusId}&hapus=1`, { method: 'POST' });
        toast(`${judul} #${hapusId} telah dihapus`);
        await halaman(r);
      } catch (err) {
        setPesan(err.message);
        toast(err.message, 'error');
      }
    }
  };

  // Pencarian & filter status tabel
  let activeSt = 'Semua';
  const cariInput = document.getElementById('cari');
  const countInfo = document.getElementById('count-info');
  const applyFilter = () => {
    const q = cariInput.value.toLowerCase().trim();
    let shown = 0;
    tbody.querySelectorAll('.baris').forEach(tr => {
      const matchText = tr.textContent.toLowerCase().includes(q);
      const matchSt = activeSt === 'Semua' || tr.dataset.st === activeSt;
      const vis = matchText && matchSt;
      tr.hidden = !vis;
      if (vis) shown++;
    });
    countInfo.textContent = `${shown} dari ${data.length} data`;
  };
  cariInput.oninput = applyFilter;
  document.getElementById('status-filters')?.addEventListener('click', e => {
    const btn = e.target.closest('[data-st]');
    if (!btn) return;
    activeSt = btn.dataset.st;
    document.querySelectorAll('#status-filters .pill-btn').forEach(b => b.classList.toggle('active', b === btn));
    applyFilter();
  });
}

async function buka() {
  const raw = location.hash.slice(1) || 'dashboard';
  const route = MENU[raw] ? raw : 'dashboard';
  const [title, subtitle] = META[route];
  pageTitle.textContent = title;
  pageSubtitle.textContent = subtitle;

  document.querySelectorAll('.nav-list a').forEach(a => {
    a.classList.toggle('aktif', a.dataset.route === route);
  });
  toggleNav(false);

  charts.forEach(c => c.destroy());
  charts = [];
  app.innerHTML = '<div class="card"><div class="card-body">Memuat data...</div></div>';

  try {
    await (MENU[route] ? halaman(route) : dashboard());
  } catch (err) {
    topbarActions.innerHTML = '';
    app.innerHTML = `
      <div class="card">
        <div class="card-body">
          <div class="alert alert-error" style="margin-bottom:0">
            Gagal memuat data: ${esc(err.message)}. Pastikan Apache/Laragon dan MySQL menyala serta database <code>hotel_db</code> sudah diimport.
          </div>
        </div>
      </div>`;
  }
}

onhashchange = buka;
buka();
