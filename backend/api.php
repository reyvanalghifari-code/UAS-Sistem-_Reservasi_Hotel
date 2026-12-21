<?php
header('Content-Type: application/json; charset=utf-8');

$db = null;
function out($d, $c = 200) {
  global $db;
  if ($c >= 400 && $db instanceof PDO && $db->inTransaction()) {
    $db->rollBack();
  }
  http_response_code($c);
  echo json_encode($d, JSON_UNESCAPED_UNICODE);
  exit;
}

function q($sql, $p = []) {
  global $db;
  $s = $db->prepare($sql);
  $s->execute($p);
  return $s;
}

function valid_date($s) {
  if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $s)) return false;
  $d = DateTime::createFromFormat('Y-m-d', $s);
  return $d && $d->format('Y-m-d') === $s;
}

try {
  require __DIR__ . '/config.php';

  // Whitelist tabel dan kolom yang boleh diakses
  $tabel = [
    'tipe_kamar' => ['nama', 'harga', 'kapasitas'],
    'kamar' => ['no_kamar', 'tipe_id', 'kondisi'],
    'tamu' => ['nik', 'nama', 'no_hp', 'email'],
    'reservasi' => ['tamu_id', 'kamar_id', 'checkin', 'checkout', 'status'],
    'pembayaran' => ['reservasi_id', 'tanggal', 'jumlah', 'metode'],
  ];

  $r = $_GET['r'] ?? '';
  $id = (int)($_GET['id'] ?? 0);

  if ($r === 'stats') {
    $papan = q("
      SELECT
        k.id,
        k.no_kamar,
        t.nama AS tipe,
        t.harga,
        t.kapasitas,
        k.kondisi,
        IF(
          k.kondisi = 'Perbaikan',
          'Perbaikan',
          IF(aktif.id IS NOT NULL, 'Terisi', 'Kosong')
        ) AS status,
        aktif.id AS reservasi_id,
        aktif.tamu_nama,
        aktif.checkin,
        aktif.checkout
      FROM kamar k
      JOIN tipe_kamar t ON t.id = k.tipe_id
      LEFT JOIN (
        SELECT r.id, r.kamar_id, tm.nama AS tamu_nama, r.checkin, r.checkout
        FROM reservasi r
        JOIN tamu tm ON tm.id = r.tamu_id
        WHERE r.status IN ('Booking', 'Check-in')
          AND CURDATE() >= r.checkin
          AND CURDATE() < r.checkout
      ) aktif ON aktif.kamar_id = k.id
      ORDER BY k.no_kamar
    ")->fetchAll();

    $terisi = count(array_filter($papan, fn($x) => $x['status'] === 'Terisi'));
    $perbaikan = count(array_filter($papan, fn($x) => $x['status'] === 'Perbaikan'));
    $tersedia = count($papan) - $terisi - $perbaikan;

    $kartu = q("
      SELECT
        (SELECT COUNT(*) FROM kamar) AS kamar,
        (SELECT COUNT(*) FROM tamu) AS tamu,
        (SELECT COUNT(*) FROM reservasi) AS reservasi,
        (SELECT COUNT(*) FROM reservasi WHERE status IN ('Booking', 'Check-in')) AS reservasi_aktif,
        (SELECT COALESCE(SUM(jumlah), 0) FROM pembayaran) AS pendapatan,
        (SELECT GREATEST(
          COALESCE((SELECT SUM(total) FROM reservasi WHERE status <> 'Batal'), 0) -
          COALESCE((SELECT SUM(p.jumlah) FROM pembayaran p JOIN reservasi r ON r.id = p.reservasi_id WHERE r.status <> 'Batal'), 0),
          0
        )) AS piutang
    ")->fetch();
    $kartu['kamar_tersedia'] = $tersedia;
    $kartu['kamar_terisi'] = $terisi;
    $kartu['kamar_perbaikan'] = $perbaikan;
    $kartu['pendapatan'] = (int)$kartu['pendapatan'];
    $kartu['piutang'] = (int)$kartu['piutang'];

    $bulan = array_map(
      fn($x) => ['label' => $x['label'], 'nilai' => (int)$x['nilai']],
      q("SELECT DATE_FORMAT(tanggal, '%Y-%m') AS label, SUM(jumlah) AS nilai FROM pembayaran GROUP BY label ORDER BY label")->fetchAll()
    );
    $tipe = array_map(
      fn($x) => ['label' => $x['label'], 'nilai' => (int)$x['nilai']],
      q("SELECT t.nama AS label, COUNT(r.id) AS nilai FROM tipe_kamar t LEFT JOIN kamar k ON k.tipe_id = t.id LEFT JOIN reservasi r ON r.kamar_id = k.id AND r.status <> 'Batal' GROUP BY t.id, t.nama ORDER BY t.id")->fetchAll()
    );
    $status = array_map(
      fn($x) => ['label' => $x['label'], 'nilai' => (int)$x['nilai']],
      q("SELECT status AS label, COUNT(*) AS nilai FROM reservasi GROUP BY status")->fetchAll()
    );

    $terbaru = q("
      SELECT
        r.id, r.checkin, r.checkout, r.status, r.total,
        tm.nama AS tamu_nama,
        k.no_kamar,
        t.nama AS tipe_kamar,
        COALESCE((SELECT SUM(p.jumlah) FROM pembayaran p WHERE p.reservasi_id = r.id), 0) AS sudah_bayar
      FROM reservasi r
      JOIN tamu tm ON tm.id = r.tamu_id
      JOIN kamar k ON k.id = r.kamar_id
      JOIN tipe_kamar t ON t.id = k.tipe_id
      ORDER BY r.id DESC
      LIMIT 6
    ")->fetchAll();

    out([
      'kartu' => $kartu,
      'bulan' => $bulan,
      'tipe' => $tipe,
      'status' => $status,
      'papan' => $papan,
      'terbaru' => $terbaru,
    ]);
  }

  if (!isset($tabel[$r])) {
    out(['error' => 'Data tidak dikenal'], 404);
  }

  if ($_SERVER['REQUEST_METHOD'] === 'GET') {
    if ($r === 'reservasi') {
      $rows = q("
        SELECT r.*, COALESCE((SELECT SUM(p.jumlah) FROM pembayaran p WHERE p.reservasi_id = r.id), 0) AS sudah_bayar
        FROM reservasi r
        ORDER BY r.id DESC
      ")->fetchAll();
      out($rows);
    }
    out(q("SELECT * FROM $r ORDER BY id DESC")->fetchAll());
  }

  if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    out(['error' => 'Metode tidak diizinkan'], 405);
  }

  if (isset($_GET['hapus'])) {
    if ($id <= 0) out(['error' => 'ID data tidak valid'], 422);
    $del = q("DELETE FROM $r WHERE id = ?", [$id]);
    if ($del->rowCount() === 0) out(['error' => 'Data tidak ditemukan'], 404);
    out(['ok' => true]);
  }

  $in = json_decode(file_get_contents('php://input'), true);
  if (!is_array($in)) out(['error' => 'Payload JSON tidak valid'], 400);

  // Aksi cepat ubah status reservasi
  if ($r === 'reservasi' && ($_GET['aksi'] ?? '') === 'status') {
    if ($id <= 0) out(['error' => 'ID reservasi tidak valid'], 422);
    $statusBaru = trim((string)($in['status'] ?? ''));
    if (!in_array($statusBaru, ['Booking', 'Check-in', 'Selesai', 'Batal'], true)) {
      out(['error' => 'Status reservasi tidak valid'], 422);
    }

    $db->beginTransaction();
    $lama = q("SELECT * FROM reservasi WHERE id = ? FOR UPDATE", [$id])->fetch();
    if (!$lama) out(['error' => 'Reservasi tidak ditemukan'], 404);

    $kamar = q("SELECT kondisi FROM kamar WHERE id = ? FOR UPDATE", [$lama['kamar_id']])->fetch();
    if ($kamar && $kamar['kondisi'] === 'Perbaikan' && in_array($statusBaru, ['Booking', 'Check-in'], true)) {
      out(['error' => 'Kamar sedang dalam perbaikan'], 422);
    }
    if ($statusBaru !== 'Batal' && q(
      "SELECT COUNT(*) FROM reservasi WHERE kamar_id = ? AND id <> ? AND status <> 'Batal' AND checkin < ? AND checkout > ?",
      [$lama['kamar_id'], $id, $lama['checkout'], $lama['checkin']]
    )->fetchColumn() > 0) {
      out(['error' => 'Kamar sudah dipesan di tanggal tersebut'], 422);
    }

    q("UPDATE reservasi SET status = ? WHERE id = ?", [$statusBaru, $id]);
    $db->commit();
    out(['ok' => true]);
  }

  // Label ramah untuk pesan validasi
  $labels = [
    'nama' => 'Nama',
    'harga' => 'Harga per malam',
    'kapasitas' => 'Kapasitas',
    'no_kamar' => 'Nomor kamar',
    'tipe_id' => 'Tipe kamar',
    'kondisi' => 'Kondisi kamar',
    'nik' => 'NIK',
    'no_hp' => 'No. HP',
    'email' => 'Email',
    'tamu_id' => 'Tamu',
    'kamar_id' => 'Kamar',
    'checkin' => 'Tanggal check-in',
    'checkout' => 'Tanggal check-out',
    'status' => 'Status',
    'reservasi_id' => 'Reservasi',
    'tanggal' => 'Tanggal pembayaran',
    'jumlah' => 'Jumlah pembayaran',
    'metode' => 'Metode pembayaran',
  ];

  $maxLen = [
    'tipe_kamar.nama' => 50,
    'kamar.no_kamar' => 10,
    'tamu.nik' => 16,
    'tamu.nama' => 100,
    'tamu.no_hp' => 20,
    'tamu.email' => 100,
  ];

  $data = [];
  foreach ($tabel[$r] as $k) {
    $v = trim((string)($in[$k] ?? ''));
    $lbl = $labels[$k] ?? $k;
    if ($v === '' && $k !== 'email') {
      out(['error' => "$lbl wajib diisi"], 422);
    }
    if (in_array($k, ['harga', 'kapasitas', 'jumlah'], true)) {
      if (!ctype_digit($v) || (int)$v <= 0) {
        out(['error' => "$lbl harus berupa angka lebih dari 0"], 422);
      }
      $v = (int)$v;
    }
    if (isset($maxLen["$r.$k"]) && mb_strlen($v) > $maxLen["$r.$k"]) {
      out(['error' => "$lbl maksimal {$maxLen["$r.$k"]} karakter"], 422);
    }
    if ($k === 'email') {
      if ($v !== '' && !filter_var($v, FILTER_VALIDATE_EMAIL)) {
        out(['error' => 'Format email tidak valid'], 422);
      }
      $v = $v === '' ? null : $v;
    }
    $data[$k] = $v;
  }

  // Validasi khusus per resource
  if ($r === 'kamar') {
    if (!in_array($data['kondisi'], ['Siap', 'Perbaikan'], true)) {
      out(['error' => 'Kondisi kamar tidak valid'], 422);
    }
    if (!q("SELECT 1 FROM tipe_kamar WHERE id = ?", [$data['tipe_id']])->fetchColumn()) {
      out(['error' => 'Tipe kamar tidak ditemukan'], 422);
    }
  }

  if ($r === 'reservasi') {
    if (!valid_date($data['checkin']) || !valid_date($data['checkout'])) {
      out(['error' => 'Format tanggal check-in / check-out tidak valid'], 422);
    }
    if ($data['checkout'] <= $data['checkin']) {
      out(['error' => 'Tanggal check-out harus setelah check-in'], 422);
    }
    if (!in_array($data['status'], ['Booking', 'Check-in', 'Selesai', 'Batal'], true)) {
      out(['error' => 'Status reservasi tidak valid'], 422);
    }
    if (!q("SELECT 1 FROM tamu WHERE id = ?", [$data['tamu_id']])->fetchColumn()) {
      out(['error' => 'Data tamu tidak ditemukan'], 422);
    }

    $db->beginTransaction(); // kunci baris kamar agar tidak dobel booking
    $kamar = q("SELECT k.kondisi, t.harga FROM kamar k JOIN tipe_kamar t ON t.id = k.tipe_id WHERE k.id = ? FOR UPDATE", [$data['kamar_id']])->fetch();
    if (!$kamar) {
      out(['error' => 'Data kamar tidak ditemukan'], 422);
    }
    if ($kamar['kondisi'] === 'Perbaikan' && in_array($data['status'], ['Booking', 'Check-in'], true)) {
      out(['error' => 'Kamar sedang dalam perbaikan'], 422);
    }
    if ($data['status'] !== 'Batal' && q(
      "SELECT COUNT(*) FROM reservasi WHERE kamar_id = ? AND id <> ? AND status <> 'Batal' AND checkin < ? AND checkout > ?",
      [$data['kamar_id'], $id, $data['checkout'], $data['checkin']]
    )->fetchColumn() > 0) {
      out(['error' => 'Kamar sudah dipesan di rentang tanggal tersebut'], 422);
    }

    $lama = $id ? q("SELECT * FROM reservasi WHERE id = ?", [$id])->fetch() : null;
    if ($id && !$lama) {
      out(['error' => 'Data reservasi tidak ditemukan'], 404);
    }
    $sama = $lama && (int)$lama['kamar_id'] === (int)$data['kamar_id'] && $lama['checkin'] === $data['checkin'] && $lama['checkout'] === $data['checkout'];
    $malam = (new DateTime($data['checkin']))->diff(new DateTime($data['checkout']))->days;
    $data['total'] = $sama ? (int)$lama['total'] : $malam * (int)$kamar['harga'];
  }

  if ($r === 'pembayaran') {
    if (!valid_date($data['tanggal'])) {
      out(['error' => 'Format tanggal pembayaran tidak valid'], 422);
    }
    if (!in_array($data['metode'], ['Tunai', 'Transfer', 'QRIS'], true)) {
      out(['error' => 'Metode pembayaran tidak valid'], 422);
    }

    $db->beginTransaction();
    $res = q("SELECT id, total, status FROM reservasi WHERE id = ? FOR UPDATE", [$data['reservasi_id']])->fetch();
    if (!$res) {
      out(['error' => 'Data reservasi tidak ditemukan'], 422);
    }
    if ($res['status'] === 'Batal') {
      out(['error' => 'Tidak dapat mencatat pembayaran untuk reservasi berstatus Batal'], 422);
    }
    $sudah = (int)q("SELECT COALESCE(SUM(jumlah), 0) FROM pembayaran WHERE reservasi_id = ? AND id <> ?", [$data['reservasi_id'], $id])->fetchColumn();
    $sisa = max(0, (int)$res['total'] - $sudah);
    if ($data['jumlah'] > $sisa) {
      out(['error' => 'Jumlah melebihi sisa tagihan (sisa: Rp' . number_format($sisa, 0, ',', '.') . ')'], 422);
    }
  }

  $kol = array_keys($data);
  if ($id) {
    $exists = q("SELECT 1 FROM $r WHERE id = ?", [$id])->fetchColumn();
    if (!$exists) out(['error' => 'Data yang akan diubah tidak ditemukan'], 404);
    q("UPDATE $r SET " . implode(',', array_map(fn($k) => "$k = ?", $kol)) . " WHERE id = ?", [...array_values($data), $id]);
  } else {
    q("INSERT INTO $r (" . implode(',', $kol) . ") VALUES (" . implode(',', array_fill(0, count($kol), '?')) . ")", array_values($data));
  }

  if ($db->inTransaction()) $db->commit();
  out(['ok' => true]);
} catch (PDOException $e) {
  if ($e->getCode() == '23000') {
    out(['error' => isset($_GET['hapus']) ? 'Data tidak dapat dihapus karena masih digunakan oleh data lain' : 'Data duplikat atau referensi tidak valid'], 409);
  }
  out(['error' => 'Error database, cek config.php dan pastikan hotel_db sudah diimport'], 500);
} catch (Throwable $e) {
  out(['error' => 'Input tidak valid'], 400);
}
