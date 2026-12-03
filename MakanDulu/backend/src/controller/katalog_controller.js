const jwt = require('jsonwebtoken');
const db = require('../config/db');

// Helper untuk decode token secara opsional (bisa guest atau pembeli login)
const extractUserFromToken = (req) => {
  const header = req.headers.authorization || '';
  const [scheme, token] = header.split(' ');
  if (scheme === 'Bearer' && token) {
    try {
      return jwt.verify(token, process.env.JWT_SECRET);
    } catch {
      return null;
    }
  }
  return null;
};

// Helper parse JSON array dari DB
const parseJsonArray = (val) => {
  if (!val) return [];
  if (Array.isArray(val)) return val;
  try {
    const parsed = JSON.parse(val);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return typeof val === 'string' ? val.split(',').map((s) => s.trim().toLowerCase()) : [];
  }
};

// Helper normalisasi kategori untuk pencocokan fleksibel
const normalizeCategory = (cat) => {
  return String(cat || '')
    .toLowerCase()
    .replace(/[_\s&-]+/g, '');
};

const mapMenuRow = (m) => {
  const rasaList = m.rasaKarakter
    ? m.rasaKarakter.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean)
    : [];

  const stokVal = Number(m.stok !== undefined && m.stok !== null ? m.stok : 10);
  const isAvailable = Boolean(m.statusAktif) && stokVal > 0;

  return {
    id: `menu-${m.idMenu}`,
    idMenu: m.idMenu,
    idPenjual: m.idPenjual,
    name: m.namaMenu,
    restaurant: m.namaToko || 'Mitra MakanDulu',
    restaurantAddress: m.alamatToko || '',
    restaurantPhone: m.nomorTelepon || '',
    distance: '1.2 km',
    price: Number(m.harga),
    originalPrice: m.hargaNormal ? Number(m.hargaNormal) : undefined,
    discountPercentage:
      m.diskonPersen ||
      (m.hargaNormal && Number(m.hargaNormal) > Number(m.harga)
        ? Math.round(((Number(m.hargaNormal) - Number(m.harga)) / Number(m.hargaNormal)) * 100)
        : undefined),
    rating: m.avgRating ? Number(m.avgRating) : 4.8,
    reviewCount: m.totalUlasan && Number(m.totalUlasan) > 0 ? `${m.totalUlasan} ulasan` : '10+ ulasan',
    tag: stokVal === 0 ? 'Stok Habis' : (m.diskonPersen ? `Diskon ${m.diskonPersen}%` : 'Menu Mitra'),
    tasteCategory: rasaList,
    category: m.kategori || 'Makanan Utama',
    description: m.deskripsi || '',
    imageUrl:
      m.fotoUrl ||
      m.foto ||
      'https://images.unsplash.com/photo-1544025162-d76694265947?auto=format&fit=crop&w=600&q=80',
    stok: stokVal,
    isAvailable,
    salesCount: '50+ porsi',
    modifier: m.modifier || undefined,
    createdAt: m.createdAt,
  };
};

const mapTokoRow = (p) => {
  return {
    id: `store-${p.idPenjual}`,
    idPenjual: p.idPenjual,
    name: p.namaToko,
    ownerName: p.namaPemilik || '',
    phone: p.nomorTelepon || '',
    address: p.alamatToko || '',
    tagline: 'Mitra Kuliner Terpercaya Pilihan MakanDulu',
    cuisineType: 'Kuliner Nusantara & Aneka Rasa',
    rating: p.avgRating ? Number(p.avgRating) : 4.8,
    reviewCount: p.totalUlasan && Number(p.totalUlasan) > 0 ? `${p.totalUlasan} ulasan` : '25+ ulasan',
    distance: '1.2 km',
    deliveryTime: '15-25 mnt',
    openingHours: '08:00 - 21:00 WIB',
    bannerUrl:
      'https://images.unsplash.com/photo-1555396273-367ea4eb4db5?auto=format&fit=crop&w=1200&q=80',
    logoUrl:
      'https://images.unsplash.com/photo-1514933651103-005eec06c04b?auto=format&fit=crop&w=300&q=80',
    promoText: 'Menu Segar Dimasak Langsung Saat Dipesan',
    description: `Mitra kuliner resmi MakanDulu: ${p.namaToko}, berlokasi di ${p.alamatToko || 'Indonesia'}.`,
    verified: true,
  };
};

//ambil preferensi pembeli dari Entity PreferensiMakanan
const ambilPreferensiPembeli = async (idPembeli) => {
  if (!idPembeli) {
    return { rasaFavorit: ['pedas', 'gurih'], kategoriFavorit: [], polaMakan: [] };
  }

  try {
    const [rows] = await db.execute(
      `SELECT rasaFavorit, kategoriFavorit, polaMakan
       FROM PreferensiMakanan
       WHERE idPembeli = ?
       LIMIT 1`,
      [idPembeli]
    );

    if (rows.length > 0) {
      return {
        rasaFavorit: parseJsonArray(rows[0].rasaFavorit),
        kategoriFavorit: parseJsonArray(rows[0].kategoriFavorit),
        polaMakan: parseJsonArray(rows[0].polaMakan),
      };
    }
  } catch (err) {
    console.error('[ambilPreferensiPembeli] Error:', err.message);
  }

  return { rasaFavorit: ['pedas', 'gurih'], kategoriFavorit: [], polaMakan: [] };
};

// Helper internal: hitung rekomendasi menu berdasarkan preferensi
const filterMenuRekomendasi = (allMenus, preferensi) => {
  const { rasaFavorit = [], kategoriFavorit = [] } = preferensi;
  const targetTastes = rasaFavorit.map((r) => String(r).toLowerCase());
  const targetCats = kategoriFavorit.map(normalizeCategory);

  const scored = allMenus
    .map((item) => {
      const tasteMatchCount = (item.tasteCategory || []).filter((t) =>
        targetTastes.includes(String(t).toLowerCase())
      ).length;
      const catNorm = normalizeCategory(item.category);
      const catMatch = targetCats.some((c) => c && (catNorm.includes(c) || c.includes(catNorm)));
      const score = (tasteMatchCount > 0 ? 10 + tasteMatchCount : 0) + (catMatch ? 12 : 0);
      return { item, score, matched: tasteMatchCount > 0 || catMatch };
    })
    .filter((entry) => entry.matched)
    .sort((a, b) => {
      if (a.item.isAvailable !== b.item.isAvailable) return a.item.isAvailable ? -1 : 1;
      if (b.score !== a.score) return b.score - a.score;
      return (b.item.rating || 0) - (a.item.rating || 0);
    });

  const matched = scored.map((entry) => entry.item);

  // Jika ada minimal 3 menu cocok, kembalikan langsung; jika sedikit, lengkapi dengan menu populer aktif
  if (matched.length >= 3) {
    return matched;
  }

  const resultIds = new Set(matched.map((m) => m.id));
  const fallback = allMenus.filter((m) => !resultIds.has(m.id) && m.isAvailable);
  return [...matched, ...fallback].slice(0, 6);
};

// Helper Levenshtein Distance untuk menangani salah ketik (contoh: "pysang gorenf")
const hitungLevenshtein = (a, b) => {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost
      );
    }
  }
  return dp[m][n];
};

const evaluasiKecocokanMenu = (menu, queryLower, queryTokens, prefIdSet) => {
  if (!queryLower) {
    return { cocok: true, isFuzzyMatch: false, skor: menu.isAvailable ? 10 : 1 };
  }

  const namaLower = String(menu.name || '').toLowerCase();
  const tokoLower = String(menu.restaurant || '').toLowerCase();
  const katLower = String(menu.category || '').toLowerCase().replace(/[-_]+/g, ' ');
  const rasaLower = (menu.tasteCategory || []).join(' ').toLowerCase();
  const deskripsiLower = String(menu.description || '').toLowerCase();

  const wordsNama = namaLower.split(/[^a-z0-9]+/).filter(Boolean);
  const wordsToko = tokoLower.split(/[^a-z0-9]+/).filter(Boolean);
  const wordsKategori = `${katLower} ${rasaLower}`.split(/[^a-z0-9]+/).filter(Boolean);
  const wordsKandidat = [...wordsNama, ...wordsToko, ...wordsKategori];

  let skor = 0;
  let isExactOrSubstring = false;

  if (namaLower === queryLower) {
    skor += 240;
    isExactOrSubstring = true;
  } else if (namaLower.startsWith(queryLower)) {
    skor += 185;
    isExactOrSubstring = true;
  } else if (namaLower.includes(queryLower)) {
    skor += 155;
    isExactOrSubstring = true;
  } else if (tokoLower.includes(queryLower)) {
    skor += 130;
    isExactOrSubstring = true;
  } else if (katLower.includes(queryLower) || rasaLower.includes(queryLower)) {
    skor += 85;
    isExactOrSubstring = true;
  } else if (deskripsiLower.includes(queryLower)) {
    skor += 55;
    isExactOrSubstring = true;
  }

  let matchedTokenExact = 0;
  let matchedTokenFuzzy = 0;
  let sumBestSim = 0;
  let maxSingleSim = 0;

  for (const tok of queryTokens) {
    let tokenMatched = false;

    if (wordsNama.includes(tok)) {
      skor += 35;
      matchedTokenExact++;
      tokenMatched = true;
      sumBestSim += 1;
      maxSingleSim = Math.max(maxSingleSim, 1);
    } else if (tok.length >= 3 && namaLower.includes(tok)) {
      skor += 25;
      matchedTokenExact++;
      tokenMatched = true;
      sumBestSim += 0.92;
      maxSingleSim = Math.max(maxSingleSim, 0.92);
    } else if (tok.length >= 3 && tokoLower.includes(tok)) {
      skor += 20;
      matchedTokenExact++;
      tokenMatched = true;
      sumBestSim += 0.85;
      maxSingleSim = Math.max(maxSingleSim, 0.85);
    } else if (tok.length >= 3 && (katLower.includes(tok) || rasaLower.includes(tok) || deskripsiLower.includes(tok))) {
      skor += 12;
      matchedTokenExact++;
      tokenMatched = true;
      sumBestSim += 0.72;
      maxSingleSim = Math.max(maxSingleSim, 0.72);
    }

    if (!tokenMatched && tok.length >= 3) {
      let bestSim = 0;
      let bestFromName = false;
      for (const cand of wordsKandidat) {
        if (cand.length < 3) continue;
        const dist = hitungLevenshtein(tok, cand);
        const sim = 1 - dist / Math.max(tok.length, cand.length);
        if (sim > bestSim) {
          bestSim = sim;
          bestFromName = wordsNama.includes(cand) || wordsToko.includes(cand);
        }
      }
      sumBestSim += bestSim;
      maxSingleSim = Math.max(maxSingleSim, bestSim);

      if (bestSim >= 0.65 && bestFromName) {
        matchedTokenFuzzy++;
        skor += Math.round(bestSim * 45);
      } else if (bestSim >= 0.75) {
        matchedTokenFuzzy++;
        skor += Math.round(bestSim * 28);
      }
    }
  }

  const totalMatched = matchedTokenExact + matchedTokenFuzzy;
  const avgSim = queryTokens.length > 0 ? sumBestSim / queryTokens.length : 0;

  let cocok = isExactOrSubstring;
  if (!cocok && queryTokens.length === 1) {
    cocok = matchedTokenFuzzy > 0 || maxSingleSim >= 0.66;
  } else if (!cocok && queryTokens.length > 1) {
    cocok =
      totalMatched === queryTokens.length ||
      (matchedTokenFuzzy > 0 && maxSingleSim >= 0.78 && avgSim >= 0.45);
  }

  if (!cocok) {
    return { cocok: false, isFuzzyMatch: false, skor: 0 };
  }

  // Bonus kesesuaian dengan preferensi pembeli & ketersediaan stok untuk peringkat relevansi
  if (prefIdSet.has(menu.id)) skor += 14;
  if (menu.isAvailable) skor += 10;
  skor += Math.round((menu.rating || 0) * 2);

  return {
    cocok: true,
    isFuzzyMatch: !isExactOrSubstring && matchedTokenExact === 0,
    skor,
  };
};

const getKatalogRekomendasi = async (req, res) => {
  const user = extractUserFromToken(req);
  const idPembeli = user?.role === 'Pembeli' ? user.id : req.query.idPembeli;

  try {
    // 1. ambil_preferensi -> Entity Preferensi_makanan
    const preferensi = await ambilPreferensiPembeli(idPembeli);

    // 2. ambil_menu -> Entity Menu JOIN Penjual & kalkulasi rata-rata rating ulasan
    const [menuRows] = await db.execute(
      `SELECT m.idMenu, m.idPenjual, m.namaMenu, m.harga, m.hargaNormal, m.diskonPersen,
              m.kategori, COALESCE(m.fotoUrl, m.foto) AS fotoUrl, m.deskripsi,
              m.rasaKarakter, m.modifier, m.stok, m.statusAktif, m.createdAt,
              p.namaToko, p.alamatToko, p.nomorTelepon,
              ROUND(AVG(u.rating), 1) AS avgRating,
              COUNT(DISTINCT u.idUlasan) AS totalUlasan
       FROM Menu m
       LEFT JOIN Penjual p ON m.idPenjual = p.idPenjual
       LEFT JOIN DetailPesanan dp ON m.idMenu = dp.idMenu
       LEFT JOIN Ulasan u ON dp.idPesanan = u.idPesanan
       GROUP BY m.idMenu, p.idPenjual
       ORDER BY m.statusAktif DESC, m.idMenu DESC`
    );

    const allMenus = menuRows.map(mapMenuRow);

    // 3. Entity Penjual -> daftar resto mitra yang ada di database beserta rata-rata rating
    const [tokoRows] = await db.execute(
      `SELECT p.idPenjual, p.namaToko, p.namaPemilik, p.alamatToko, p.nomorTelepon,
              ROUND(AVG(u.rating), 1) AS avgRating,
              COUNT(DISTINCT u.idUlasan) AS totalUlasan
       FROM Penjual p
       LEFT JOIN Pesanan pes ON p.idPenjual = pes.idPenjual
       LEFT JOIN Ulasan u ON pes.idPesanan = u.idPesanan
       GROUP BY p.idPenjual
       ORDER BY p.idPenjual ASC`
    );
    const tokoList = tokoRows.map(mapTokoRow);

    // 4. Hitung rekomendasi berdasarkan preferensi
    const rekomendasi = filterMenuRekomendasi(allMenus, preferensi);

    // 5. tampilkan_katalog_rekomendasi -> Boundary halaman_dashboard
    return res.status(200).json({
      success: true,
      data: {
        menus: allMenus,
        rekomendasi,
        tokoList,
        preferensi,
      },
    });
  } catch (error) {
    console.error('[KatalogController.getKatalogRekomendasi] Error:', error);
    return res.status(500).json({
      success: false,
      message: 'Terjadi kesalahan saat memuat katalog hidangan.',
    });
  }
};

const getDetailMenu = async (req, res) => {
  const { idMenu } = req.params;

  try {
    // ambil_detail -> Entity Menu (tetap ambil agar boundary detail bisa tampilkan status Stok Habis jika nonaktif)
    const [rows] = await db.execute(
      `SELECT m.idMenu, m.idPenjual, m.namaMenu, m.harga, m.hargaNormal, m.diskonPersen,
              m.kategori, COALESCE(m.fotoUrl, m.foto) AS fotoUrl, m.deskripsi,
              m.rasaKarakter, m.modifier, m.stok, m.statusAktif, m.createdAt,
              p.namaToko, p.alamatToko, p.nomorTelepon,
              ROUND(AVG(u.rating), 1) AS avgRating,
              COUNT(DISTINCT u.idUlasan) AS totalUlasan
       FROM Menu m
       LEFT JOIN Penjual p ON m.idPenjual = p.idPenjual
       LEFT JOIN DetailPesanan dp ON m.idMenu = dp.idMenu
       LEFT JOIN Ulasan u ON dp.idPesanan = u.idPesanan
       WHERE m.idMenu = ?
       GROUP BY m.idMenu, p.idPenjual`,
      [idMenu]
    );

    if (rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Menu tidak ditemukan.',
      });
    }

    const detailMenu = mapMenuRow(rows[0]);

    // menampilkan_detail_menu() -> Boundary halaman_detail_menu
    return res.status(200).json({
      success: true,
      data: detailMenu,
    });
  } catch (error) {
    console.error('[KatalogController.getDetailMenu] Error:', error);
    return res.status(500).json({
      success: false,
      message: 'Terjadi kesalahan saat mengambil detail menu.',
    });
  }
};

const searchKatalog = async (req, res) => {
  const query = String(req.query.q || req.query.kataKunci || '').trim();
  const kategori = String(req.query.kategori || '').trim();
  const user = extractUserFromToken(req);
  const idPembeli = user?.role === 'Pembeli' ? user.id : req.query.idPembeli;

  try {
    // 1. query menu -> Entity Menu (beserta toko & rating)
    const [allRows] = await db.execute(
      `SELECT m.idMenu, m.idPenjual, m.namaMenu, m.harga, m.hargaNormal, m.diskonPersen,
              m.kategori, COALESCE(m.fotoUrl, m.foto) AS fotoUrl, m.deskripsi,
              m.rasaKarakter, m.modifier, m.stok, m.statusAktif, m.createdAt,
              p.namaToko, p.alamatToko, p.nomorTelepon,
              ROUND(AVG(u.rating), 1) AS avgRating,
              COUNT(DISTINCT u.idUlasan) AS totalUlasan
       FROM Menu m
       LEFT JOIN Penjual p ON m.idPenjual = p.idPenjual
       LEFT JOIN DetailPesanan dp ON m.idMenu = dp.idMenu
       LEFT JOIN Ulasan u ON dp.idPesanan = u.idPesanan
       GROUP BY m.idMenu, p.idPenjual
       ORDER BY m.statusAktif DESC, m.idMenu DESC`
    );
    const allMenus = allRows.map(mapMenuRow);

    // 2. ambil preferensi makanan -> Entity PreferensiMakanan & ambil data menu berdasarkan preferensi
    const preferensi = await ambilPreferensiPembeli(idPembeli);
    const rekomendasiPreferensi = filterMenuRekomendasi(allMenus, preferensi);
    const prefIdSet = new Set(rekomendasiPreferensi.map((m) => m.id));

    // Filter kategori jika dipilih
    const kandidatMenus =
      kategori && kategori !== 'all'
        ? allMenus.filter((m) => normalizeCategory(m.category).includes(normalizeCategory(kategori)))
        : allMenus;

    const queryLower = query.toLowerCase();
    const queryTokens = queryLower.split(/[^a-z0-9]+/).filter(Boolean);

    // 3. cek apakah hasil query ada yang cocok (exact, substring, restoran, atau fuzzy typo seperti "pysang gorenf")
    const hasilBerSkor = kandidatMenus
      .map((menu) => ({
        menu,
        evalRes: evaluasiKecocokanMenu(menu, queryLower, queryTokens, prefIdSet),
      }))
      .filter((entry) => entry.evalRes.cocok)
      .sort((a, b) => {
        if (b.evalRes.skor !== a.evalRes.skor) return b.evalRes.skor - a.evalRes.skor;
        if (a.menu.isAvailable !== b.menu.isAvailable) return a.menu.isAvailable ? -1 : 1;
        return (b.menu.rating || 0) - (a.menu.rating || 0);
      });

    // Ambil daftar restoran yang cocok dengan kata kunci atau memiliki menu cocok
    const [tokoRows] = await db.execute(
      `SELECT p.idPenjual, p.namaToko, p.namaPemilik, p.alamatToko, p.nomorTelepon,
              ROUND(AVG(u.rating), 1) AS avgRating,
              COUNT(DISTINCT u.idUlasan) AS totalUlasan
       FROM Penjual p
       LEFT JOIN Pesanan pes ON p.idPenjual = pes.idPenjual
       LEFT JOIN Ulasan u ON pes.idPesanan = u.idPesanan
       GROUP BY p.idPenjual
       ORDER BY p.idPenjual ASC`
    );
    const allToko = tokoRows.map(mapTokoRow);
    const matchedPenjualIds = new Set(hasilBerSkor.map((e) => e.menu.idPenjual));
    const restoranCocok = queryLower
      ? allToko.filter(
          (toko) =>
            toko.name.toLowerCase().includes(queryLower) ||
            matchedPenjualIds.has(toko.idPenjual)
        )
      : [];

    // jika ada -> tampilkan daftar menu/restoran paling relevan (urut dari skor tertinggi)
    if (hasilBerSkor.length > 0) {
      const hasil = hasilBerSkor.map((e) => e.menu);
      const isFuzzyMatch = hasilBerSkor.every((e) => e.evalRes.isFuzzyMatch);
      return res.status(200).json({
        success: true,
        ditemukan: true,
        isFuzzyMatch,
        kataKunci: query,
        totalHasil: hasil.length,
        data: hasil,
        restoranCocok,
        rekomendasiAlternatif: [],
        preferensi,
      });
    }

    // jika tidak ada -> tampilkan menu rekomendasi makanan sesuai preferensi Pembeli
    return res.status(200).json({
      success: true,
      ditemukan: false,
      isFuzzyMatch: false,
      kataKunci: query,
      message: 'Menu tidak ditemukan',
      data: [],
      restoranCocok: [],
      rekomendasiAlternatif: rekomendasiPreferensi,
      preferensi,
    });
  } catch (error) {
    console.error('[KatalogController.searchKatalog] Error:', error);
    return res.status(500).json({
      success: false,
      message: 'Terjadi kesalahan saat memproses pencarian katalog.',
    });
  }
};

const getDaftarToko = async (req, res) => {
  try {
    const [rows] = await db.execute(
      `SELECT idPenjual, namaToko, namaPemilik, alamatToko, nomorTelepon
       FROM Penjual
       ORDER BY idPenjual ASC`
    );

    return res.status(200).json({
      success: true,
      data: rows.map(mapTokoRow),
    });
  } catch (error) {
    console.error('[KatalogController.getDaftarToko] Error:', error);
    return res.status(500).json({
      success: false,
      message: 'Terjadi kesalahan saat memuat daftar mitra toko.',
    });
  }
};

/**
 * =============================================================================
 * FLOW 3 SEQUENCE DIAGRAM KATALOG:
 * 13. Pembeli -> halaman_detail_menu: "klik tambahkan ke keranjang"
 * 14. halaman_detail_menu -> katalog_controller: "masukan item ke keranjang"
 * 15. katalog_controller -> Menu: "cek stok item"
 * 16. Menu -> katalog_controller: "tersedia"
 * 17. katalog_controller -> Keranjang: "tambahkan item"
 * 18. Keranjang -> katalog_controller: "item ditambahkan"
 * 19. katalog_controller -> halaman_detail_menu: tampilkan pesan "Menu telah ditambahkan ke keranjang"
 * =============================================================================
 */
const masukanItemKeKeranjang = async (req, res) => {
  const user = extractUserFromToken(req);
  const idPembeli = user?.role === 'Pembeli' ? user.id : (req.body.idPembeli || req.query.idPembeli || 1);
  const idMenu = req.body.idMenu || req.params.idMenu;
  const jumlah = Math.max(1, parseInt(req.body.jumlah, 10) || 1);

  if (!idMenu) {
    return res.status(400).json({
      success: false,
      message: 'idMenu wajib disertakan.',
    });
  }

  try {
    // 15. cek stok item -> Entity Menu
    const [menuRows] = await db.execute(
      `SELECT idMenu, idPenjual, namaMenu, harga, stok, statusAktif 
       FROM Menu 
       WHERE idMenu = ?`,
      [idMenu]
    );

    if (menuRows.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Menu tidak ditemukan.',
      });
    }

    const menu = menuRows[0];
    const stokTersedia = Number(menu.stok !== undefined && menu.stok !== null ? menu.stok : 10);

    // 16. ketersediaan stok ("tersedia")
    if (menu.statusAktif === 0 || menu.statusAktif === false || stokTersedia <= 0) {
      return res.status(400).json({
        success: false,
        message: `Menu "${menu.namaMenu}" sedang tidak tersedia (stok habis).`,
      });
    }

    // 17. tambahkan item -> Entity Keranjang
    let [cartRows] = await db.execute(
      'SELECT idKeranjang FROM Keranjang WHERE idPembeli = ?',
      [idPembeli]
    );

    let idKeranjang;
    if (cartRows.length === 0) {
      const [insertRes] = await db.execute(
        'INSERT INTO Keranjang (idPembeli, totalHarga) VALUES (?, 0)',
        [idPembeli]
      );
      idKeranjang = insertRes.insertId;
    } else {
      idKeranjang = cartRows[0].idKeranjang;
    }

    const hargaSatuan = Math.round(Number(menu.harga));

    // Cek apakah item sudah ada di ItemKeranjang
    const [existingItem] = await db.execute(
      'SELECT idItemKeranjang, jumlah FROM ItemKeranjang WHERE idKeranjang = ? AND idMenu = ?',
      [idKeranjang, idMenu]
    );

    const jumlahTotal = existingItem.length > 0 ? existingItem[0].jumlah + jumlah : jumlah;
    if (jumlahTotal > stokTersedia) {
      return res.status(400).json({
        success: false,
        message: `Jumlah melebihi stok tersedia. Stok "${menu.namaMenu}" hanya tersisa ${stokTersedia} porsi.`,
      });
    }

    let idItemKeranjang;
    if (existingItem.length > 0) {
      const subtotalBaru = hargaSatuan * jumlahTotal;
      await db.execute(
        'UPDATE ItemKeranjang SET jumlah = ?, hargaSatuan = ?, subtotal = ? WHERE idItemKeranjang = ?',
        [jumlahTotal, hargaSatuan, subtotalBaru, existingItem[0].idItemKeranjang]
      );
      idItemKeranjang = existingItem[0].idItemKeranjang;
    } else {
      const subtotal = hargaSatuan * jumlah;
      const [insItemRes] = await db.execute(
        `INSERT INTO ItemKeranjang (idKeranjang, idMenu, jumlah, hargaSatuan, subtotal)
         VALUES (?, ?, ?, ?, ?)`,
        [idKeranjang, idMenu, jumlah, hargaSatuan, subtotal]
      );
      idItemKeranjang = insItemRes.insertId;
    }

    // 18. item ditambahkan -> Perbarui totalHarga di Keranjang
    const [sumRows] = await db.execute(
      'SELECT SUM(subtotal) AS total FROM ItemKeranjang WHERE idKeranjang = ?',
      [idKeranjang]
    );
    const totalHarga = sumRows[0]?.total || 0;
    await db.execute('UPDATE Keranjang SET totalHarga = ? WHERE idKeranjang = ?', [totalHarga, idKeranjang]);

    // 19. tampilkan pesan "Menu telah ditambahkan ke keranjang" -> Boundary halaman_detail_menu
    return res.status(200).json({
      success: true,
      message: 'Menu telah ditambahkan ke keranjang',
      data: {
        idKeranjang,
        idItemKeranjang,
        idMenu: menu.idMenu,
        namaMenu: menu.namaMenu,
        hargaSatuan,
        jumlah,
        totalHarga,
      },
    });
  } catch (error) {
    console.error('[KatalogController.masukanItemKeKeranjang] Error:', error);
    return res.status(500).json({
      success: false,
      message: 'Gagal memasukkan menu ke keranjang.',
    });
  }
};

module.exports = {
  getKatalogRekomendasi,
  getDetailMenu,
  searchKatalog,
  getDaftarToko,
  masukanItemKeKeranjang,
};
