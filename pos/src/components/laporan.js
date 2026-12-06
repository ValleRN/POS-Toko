import React, { useState, useEffect } from 'react';

export default function LaporanPage() {
  // State Data dari Backend MySQL
  const [products, setProducts] = useState([]);
  const [transactions, setTransactions] = useState([]);
  const [taxRate, setTaxRate] = useState(5); // Default 5%, sinkron dengan pengaturan
  const [isLoading, setIsLoading] = useState(true);

  // State Filter Periode ('today' | 'week' | 'month' | 'custom')
  const [activePeriod, setActivePeriod] = useState('month');
  const todayStr = new Date().toISOString().split('T')[0];
  const firstDayOfMonthStr = new Date(new Date().getFullYear(), new Date().getMonth(), 1)
    .toISOString()
    .split('T')[0];
  const [customStart, setCustomStart] = useState(firstDayOfMonthStr);
  const [customEnd, setCustomEnd] = useState(todayStr);

  // State Filter & Paginasi Tabel Rekapitulasi Produk
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [currentPage, setCurrentPage] = useState(1);
  const ITEMS_PER_PAGE = 8;

  // State Modal Export & Toast
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [toast, setToast] = useState({ show: false, message: '' });

  const showToast = (message) => {
    setToast({ show: true, message });
    setTimeout(() => setToast({ show: false, message: '' }), 3000);
  };

  // Fetch Produk, Transaksi, dan Pengaturan Pajak dari Backend
  const fetchReportData = async () => {
    try {
      setIsLoading(true);
      const [resProd, resTrx, resSettings] = await Promise.all([
        fetch('http://localhost:5000/api/products'),
        fetch('http://localhost:5000/api/transactions'),
        fetch('http://localhost:5000/api/settings').catch(() => null)
      ]);

      if (resProd && resProd.ok) {
        const prodData = await resProd.json();
        setProducts(Array.isArray(prodData) ? prodData : []);
      }
      if (resTrx && resTrx.ok) {
        const trxData = await resTrx.json();
        setTransactions(Array.isArray(trxData) ? trxData : []);
      }
      if (resSettings && resSettings.ok) {
        const settingData = await resSettings.json();
        if (settingData?.tax_percentage !== undefined) {
          setTaxRate(Number(settingData.tax_percentage));
        }
      }
    } catch (err) {
      console.error('Gagal memuat data laporan:', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchReportData();
  }, []);

  // Reset halaman tabel saat filter berubah
  useEffect(() => {
    setCurrentPage(1);
  }, [activePeriod, customStart, customEnd, searchQuery, categoryFilter]);

  // Helper: Filter Transaksi Berdasarkan Periode Terpilih
  const getFilteredTransactions = () => {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());

    return transactions.filter((trx) => {
      const rawDate = trx.createdAt || trx.date;
      if (!rawDate) return false;
      const trxDate = new Date(rawDate);

      if (activePeriod === 'today') {
        return trxDate >= startOfToday;
      }
      if (activePeriod === 'week') {
        const sevenDaysAgo = new Date(startOfToday);
        sevenDaysAgo.setDate(startOfToday.getDate() - 6);
        return trxDate >= sevenDaysAgo;
      }
      if (activePeriod === 'month') {
        const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
        return trxDate >= startOfMonth;
      }
      if (activePeriod === 'custom') {
        const trxDateStr = trxDate.toISOString().split('T')[0];
        if (customStart && trxDateStr < customStart) return false;
        if (customEnd && trxDateStr > customEnd) return false;
        return true;
      }
      return true;
    });
  };

  const filteredTransactions = getFilteredTransactions();

  // Helper Ambil Nominal & Items Transaksi dari DB
  const getTrxAmount = (t) => Number(t.totalAmount ?? t.grandTotal ?? t.total ?? 0);
  const getTrxItems = (trx) =>
    Array.isArray(trx.TransactionItems)
      ? trx.TransactionItems
      : Array.isArray(trx.TransactionDetails)
      ? trx.TransactionDetails
      : Array.isArray(trx.items)
      ? trx.items
      : [];

  // Kalkulasi Keuangan Utama (Omzet, HPP/Modal, Pajak, & Laba Bersih)
  let grossRevenue = 0;
  let totalHPP = 0;
  let omzetTunai = 0;
  let omzetQris = 0;

  const productRecapMap = {};

  filteredTransactions.forEach((trx) => {
    const amount = getTrxAmount(trx);
    grossRevenue += amount;

    const method = (trx.paymentMethod || '').toLowerCase();
    if (method === 'qris') {
      omzetQris += amount;
    } else {
      omzetTunai += amount;
    }

    const items = getTrxItems(trx);
    items.forEach((item) => {
      const prodObj = item.Product || item.product || {};
      const itemName = prodObj.name || item.name || 'Produk';
      const itemCode = prodObj.code || item.code || '';

      // Cocokkan berdasarkan ID, Kode, atau Nama Produk
      const master = products.find(
        (p) =>
          (item.productId && Number(p.id) === Number(item.productId)) ||
          (itemCode && p.code === itemCode) ||
          p.name.toLowerCase().trim() === itemName.toLowerCase().trim()
      );

      const key = master?.id || item.productId || itemCode || itemName;
      const qty = Number(item.quantity ?? item.qty ?? 1);
      const sellPriceGross = Number(item.priceAtTransaction ?? item.price ?? 0);
      const buyPrice = Number(master?.buyPrice ?? prodObj.buyPrice ?? 0);

      // Harga jual nett sebelum pajak
      const sellPriceNett =
        master?.nettPrice !== undefined
          ? Number(master.nettPrice)
          : Math.round(sellPriceGross / (1 + taxRate / 100));

      const itemGrossTotal = qty * sellPriceGross;
      const itemNettTotal = qty * sellPriceNett;
      const itemModalTotal = qty * buyPrice;
      const itemProfit = itemNettTotal - itemModalTotal;

      totalHPP += itemModalTotal;

      if (!productRecapMap[key]) {
        productRecapMap[key] = {
          code: prodObj.code || item.code || master?.code || '-',
          name: prodObj.name || item.name || master?.name || 'Produk',
          category: prodObj.category || master?.category || 'Umum',
          unit: master?.unit || 'pcs',
          qtySold: 0,
          grossSales: 0,
          totalModal: 0,
          netProfit: 0
        };
      }

      productRecapMap[key].qtySold += qty;
      productRecapMap[key].grossSales += itemGrossTotal;
      productRecapMap[key].totalModal += itemModalTotal;
      productRecapMap[key].netProfit += itemProfit;
    });
  });

  // Estimasi Pendapatan Nett & Pajak PPN
  const nettRevenue = Math.round(grossRevenue / (1 + taxRate / 100));
  const totalTaxCollected = Math.max(grossRevenue - nettRevenue, 0);
  const netProfit = nettRevenue - totalHPP;
  const profitMargin = nettRevenue > 0 ? ((netProfit / nettRevenue) * 100).toFixed(1) : '0.0';

  // Kalkulasi Grafik Batang Harian (7 Hari Terakhir)
  const today = new Date();
  const isSameDate = (dateStr, targetDate) => {
    if (!dateStr) return false;
    const d = new Date(dateStr);
    return (
      d.getFullYear() === targetDate.getFullYear() &&
      d.getMonth() === targetDate.getMonth() &&
      d.getDate() === targetDate.getDate()
    );
  };

  const dailyChartData = Array.from({ length: 7 }, (_, i) => {
    const d = new Date();
    d.setDate(today.getDate() - (6 - i));
    const dayTrx = transactions.filter((t) => isSameDate(t.createdAt || t.date, d));
    const omzet = dayTrx.reduce((sum, t) => sum + getTrxAmount(t), 0);
    const label = d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short' });
    return { label, omzet, isToday: i === 6 };
  });

  const maxChartOmzet = Math.max(...dailyChartData.map((d) => d.omzet), 1);

  // Filter & Paginasi Rekapitulasi Produk
  const recapList = Object.values(productRecapMap).sort((a, b) => b.grossSales - a.grossSales);
  const uniqueCategories = ['all', ...new Set(recapList.map((r) => r.category).filter(Boolean))];

  const filteredRecapList = recapList.filter((item) => {
    const matchSearch =
      item.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      item.code.toLowerCase().includes(searchQuery.toLowerCase());
    const matchCategory = categoryFilter === 'all' || item.category === categoryFilter;
    return matchSearch && matchCategory;
  });

  const totalPages = Math.ceil(filteredRecapList.length / ITEMS_PER_PAGE) || 1;
  const startIndex = (currentPage - 1) * ITEMS_PER_PAGE;
  const paginatedRecap = filteredRecapList.slice(startIndex, startIndex + ITEMS_PER_PAGE);

  // Label Periode Aktif untuk Header & File Export
  const getPeriodLabel = () => {
    if (activePeriod === 'today') return `Hari Ini (${today.toLocaleDateString('id-ID')})`;
    if (activePeriod === 'week') return '7 Hari Terakhir';
    if (activePeriod === 'month')
      return `Bulan ${today.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' })}`;
    return `${customStart} s/d ${customEnd}`;
  };

  // Handler Export Excel (Otomatis Terpisah Kolom di Microsoft Excel)
  const handleDownloadExcel = () => {
    if (filteredRecapList.length === 0) {
      showToast('Tidak ada data penjualan pada periode ini untuk diunduh.');
      setIsExportModalOpen(false);
      return;
    }

    const headers = [
      'No',
      'Kode Produk',
      'Nama Produk',
      'Kategori',
      'Qty Terjual',
      'Satuan',
      'Omzet Kotor (Rp)',
      'Total Modal / HPP (Rp)',
      'Laba Bersih (Rp)'
    ];

    const rows = filteredRecapList.map((item, idx) =>
      [
        idx + 1,
        `"${item.code}"`,
        `"${item.name.replace(/"/g, '""')}"`,
        `"${item.category}"`,
        item.qtySold,
        `"${item.unit}"`,
        item.grossSales,
        item.totalModal,
        item.netProfit
      ].join(';')
    );

    // Tambah baris ringkasan di bawah tabel Excel
    rows.push('');
    rows.push(`"RINGKASAN KEUANGAN (${getPeriodLabel()})"`);
    rows.push(`"Total Transaksi";"${filteredTransactions.length} Nota"`);
    rows.push(`"Omzet Kotor (Gross)";${grossRevenue}`);
    rows.push(`"Total Modal (HPP)";${totalHPP}`);
    rows.push(`"Pajak PPN (${taxRate}%)";${totalTaxCollected}`);
    rows.push(`"Laba Bersih (Net Profit)";${netProfit}`);

    // 'sep=;' memaksa Excel Indonesia maupun US memisahkan tiap kolom otomatis
    const csvContent = '\uFEFFsep=;\n' + [headers.join(';'), ...rows].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);

    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `Laporan_Keuangan_Groseria_${todayStr}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    setIsExportModalOpen(false);
    showToast('Laporan keuangan & laba-rugi berhasil diunduh!');
  };

  // Persentase Metode Pembayaran
  const tunaiPercent = grossRevenue > 0 ? Math.round((omzetTunai / grossRevenue) * 100) : 0;
  const qrisPercent = grossRevenue > 0 ? 100 - tunaiPercent : 0;

  return (
    <main className="w-full pt-20 bg-background min-h-screen px-6 py-6 lg:px-8">
      <div className="flex flex-col w-full gap-6 pb-12">
        
        {/* Header & Filter Periode Laporan */}
        <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4">
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-3">
              <div className="w-1.5 h-7 rounded-full bg-primary"></div>
              <h1 className="font-headline-md text-headline-md text-on-surface tracking-tight">
                Laporan Keuangan & Laba-Rugi
              </h1>
            </div>
            <p className="font-body-sm text-body-sm text-on-surface-variant">
              Rekapitulasi omzet, modal (HPP), pajak PPN, dan keuntungan bersih toko • Periode: <span className="font-semibold text-on-surface">{getPeriodLabel()}</span>
            </p>
          </div>

          {/* Filter Pills + Custom Date + Export */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="bg-surface-container-low p-1 rounded-xl flex flex-wrap items-center gap-1 border border-slate-200">
              <button
                onClick={() => setActivePeriod('today')}
                className={`px-3 py-1.5 rounded-lg font-label-md text-label-md transition-all cursor-pointer ${
                  activePeriod === 'today'
                    ? 'bg-primary text-on-primary shadow-xs font-semibold'
                    : 'text-on-surface-variant hover:text-on-surface hover:bg-surface-container'
                }`}
                type="button"
              >
                Hari Ini
              </button>
              <button
                onClick={() => setActivePeriod('week')}
                className={`px-3 py-1.5 rounded-lg font-label-md text-label-md transition-all cursor-pointer ${
                  activePeriod === 'week'
                    ? 'bg-primary text-on-primary shadow-xs font-semibold'
                    : 'text-on-surface-variant hover:text-on-surface hover:bg-surface-container'
                }`}
                type="button"
              >
                7 Hari Terakhir
              </button>
              <button
                onClick={() => setActivePeriod('month')}
                className={`px-3 py-1.5 rounded-lg font-label-md text-label-md transition-all cursor-pointer ${
                  activePeriod === 'month'
                    ? 'bg-primary text-on-primary shadow-xs font-semibold'
                    : 'text-on-surface-variant hover:text-on-surface hover:bg-surface-container'
                }`}
                type="button"
              >
                Bulan Ini
              </button>
              <button
                onClick={() => setActivePeriod('custom')}
                className={`px-3 py-1.5 rounded-lg font-label-md text-label-md flex items-center gap-1 transition-all cursor-pointer ${
                  activePeriod === 'custom'
                    ? 'bg-primary text-on-primary shadow-xs font-semibold'
                    : 'text-on-surface-variant hover:text-on-surface hover:bg-surface-container'
                }`}
                type="button"
              >
                <span className="material-symbols-outlined text-[16px]">date_range</span>
                <span>Pilih Tanggal</span>
              </button>
            </div>

            {/* Input Rentang Tanggal Saat Mode Custom Aktif */}
            {activePeriod === 'custom' && (
              <div className="flex items-center gap-1.5 bg-surface-container-lowest border border-slate-200 px-3 py-1.5 rounded-xl text-xs shadow-xs">
                <input
                  type="date"
                  value={customStart}
                  onChange={(e) => setCustomStart(e.target.value)}
                  className="bg-transparent text-on-surface focus:outline-none cursor-pointer"
                />
                <span className="text-on-surface-variant">s/d</span>
                <input
                  type="date"
                  value={customEnd}
                  onChange={(e) => setCustomEnd(e.target.value)}
                  className="bg-transparent text-on-surface focus:outline-none cursor-pointer"
                />
              </div>
            )}

            {/* Tombol Export Excel */}
            <button
              onClick={() => setIsExportModalOpen(true)}
              className="h-10 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-label-lg text-label-lg flex items-center gap-1.5 shadow-xs transition-all cursor-pointer"
              type="button"
            >
              <span className="material-symbols-outlined text-[20px]">file_download</span>
              <span>Export Excel</span>
            </button>
          </div>
        </div>

        {/* 4 KPI Cards Keuangan (Omzet Kotor, Modal HPP, Laba Bersih, Pajak PPN) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          
          {/* Card 1: Omzet Kotor */}
          <div className="bg-surface-container-lowest rounded-xl p-5 shadow-xs flex flex-col justify-between border border-slate-200">
            <div className="flex items-start justify-between">
              <div>
                <span className="font-label-sm text-label-sm text-on-surface-variant uppercase tracking-wider">
                  Omzet Kotor (Gross)
                </span>
                <div className="font-headline-md text-headline-md text-on-surface mt-1 tracking-tight">
                  {isLoading ? '...' : `Rp ${grossRevenue.toLocaleString('id-ID')}`}
                </div>
              </div>
              <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
                <span className="material-symbols-outlined text-[22px]">payments</span>
              </div>
            </div>
            <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-on-surface-variant">
              <span>Total Nota Terhitung</span>
              <span className="font-bold text-on-surface">{filteredTransactions.length} Transaksi</span>
            </div>
          </div>

          {/* Card 2: Total Modal (HPP) */}
          <div className="bg-surface-container-lowest rounded-xl p-5 shadow-xs flex flex-col justify-between border border-slate-200">
            <div className="flex items-start justify-between">
              <div>
                <span className="font-label-sm text-label-sm text-on-surface-variant uppercase tracking-wider">
                  Total Modal (HPP)
                </span>
                <div className="font-headline-md text-headline-md text-on-surface mt-1 tracking-tight">
                  {isLoading ? '...' : `Rp ${totalHPP.toLocaleString('id-ID')}`}
                </div>
              </div>
              <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
                <span className="material-symbols-outlined text-[22px]">inventory</span>
              </div>
            </div>
            <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-on-surface-variant">
              <span>Harga Beli Barang Terjual</span>
              <span className="font-medium text-amber-700">Beban Pokok</span>
            </div>
          </div>

          {/* Card 3: Laba Bersih (Net Profit) */}
          <div className="bg-surface-container-lowest rounded-xl p-5 shadow-xs flex flex-col justify-between border border-emerald-200 bg-emerald-50/20">
            <div className="flex items-start justify-between">
              <div>
                <span className="font-label-sm text-label-sm text-emerald-800 uppercase tracking-wider font-semibold">
                  Laba Bersih (Net Profit)
                </span>
                <div className="font-headline-md text-headline-md text-emerald-700 mt-1 tracking-tight">
                  {isLoading ? '...' : `Rp ${netProfit.toLocaleString('id-ID')}`}
                </div>
              </div>
              <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center">
                <span className="material-symbols-outlined text-[22px]">trending_up</span>
              </div>
            </div>
            <div className="mt-4 pt-3 border-t border-emerald-100 flex items-center justify-between text-xs">
              <span className="text-emerald-800">Margin Keuntungan</span>
              <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-bold">
                {profitMargin}%
              </span>
            </div>
          </div>

          {/* Card 4: Total Pajak PPN Terkumpul */}
          <div className="bg-surface-container-lowest rounded-xl p-5 shadow-xs flex flex-col justify-between border border-slate-200">
            <div className="flex items-start justify-between">
              <div>
                <span className="font-label-sm text-label-sm text-on-surface-variant uppercase tracking-wider">
                  Pajak PPN
                </span>
                <div className="font-headline-md text-headline-md text-on-surface mt-1 tracking-tight">
                  {isLoading ? '...' : `Rp ${totalTaxCollected.toLocaleString('id-ID')}`}
                </div>
              </div>
              <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
                <span className="material-symbols-outlined text-[22px]">account_balance</span>
              </div>
            </div>
            <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-on-surface-variant">
              <span>Pendapatan Nett Toko</span>
              <span className="font-semibold text-on-surface">Rp {nettRevenue.toLocaleString('id-ID')}</span>
            </div>
          </div>

        </div>

        {/* Section Grafik & Komposisi Pembayaran (2 Kolom Proporsional) */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          
          {/* Kolom Kiri (2/3): Grafik Omzet Harian 7 Hari */}
          <div className="lg:col-span-2 bg-surface-container-lowest rounded-xl p-5 shadow-xs flex flex-col justify-between gap-4 border border-slate-200">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <div className="flex items-center gap-2">
                  <span className="material-symbols-outlined text-primary text-[22px]">query_stats</span>
                  <h2 className="font-title-lg text-title-lg text-on-surface font-semibold">
                    Grafik Omzet Harian (7 Hari Terakhir)
                  </h2>
                </div>
                <p className="font-body-sm text-body-sm text-on-surface-variant mt-0.5">
                  Perbandingan pemasukan harian untuk evaluasi tren kas masuk
                </p>
              </div>
            </div>

            <div className="w-full bg-surface-container-low/50 rounded-xl p-4 border border-slate-200">
              <div className="h-52 flex items-end justify-around gap-3 pt-6">
                {dailyChartData.map((d, i) => {
                  const heightPct = d.omzet > 0 ? Math.max(Math.round((d.omzet / maxChartOmzet) * 90), 10) : 6;
                  const shortVal =
                    d.omzet >= 1000000
                      ? `${(d.omzet / 1000000).toFixed(1)}M`
                      : d.omzet >= 1000
                      ? `${Math.round(d.omzet / 1000)}K`
                      : '0';
                  return (
                    <div key={i} className="group flex flex-col items-center h-full justify-end flex-1 max-w-[54px] relative">
                      <div className="absolute -top-6 opacity-0 group-hover:opacity-100 transition-opacity bg-slate-900 text-white text-[11px] py-1 px-2 rounded shadow-md whitespace-nowrap pointer-events-none z-20">
                        {d.label}: Rp {d.omzet.toLocaleString('id-ID')}
                      </div>
                      <div
                        className={`w-full rounded-t-lg transition-all duration-500 flex items-end justify-center pb-1.5 ${
                          d.isToday
                            ? 'bg-primary text-white shadow-xs'
                            : d.omzet > 0
                            ? 'bg-secondary-container group-hover:bg-primary text-on-surface-variant group-hover:text-white'
                            : 'bg-slate-200 text-slate-400'
                        }`}
                        style={{ height: `${heightPct}%` }}
                      >
                        <span className="text-[10px] font-bold">{shortVal}</span>
                      </div>
                      <span
                        className={`text-[11px] mt-2 ${
                          d.isToday ? 'text-primary font-bold' : 'text-on-surface-variant font-medium'
                        }`}
                      >
                        {d.label}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Kolom Kanan (1/3): Breakdown Metode Pembayaran */}
          <div className="bg-surface-container-lowest rounded-xl p-5 shadow-xs flex flex-col justify-between gap-4 border border-slate-200">
            <div>
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-primary text-[22px]">pie_chart</span>
                <h2 className="font-title-lg text-title-lg text-on-surface font-semibold">
                  Porsi Metode Bayar
                </h2>
              </div>
              <p className="font-body-sm text-body-sm text-on-surface-variant mt-0.5">
                Distribusi kas masuk pada periode terpilih
              </p>
            </div>

            <div className="flex flex-col gap-4 my-auto">
              {/* Bar Progress Gabungan */}
              <div className="w-full h-3.5 bg-slate-100 rounded-full overflow-hidden flex">
                <div
                  className="bg-emerald-500 h-full transition-all duration-500"
                  style={{ width: `${tunaiPercent}%` }}
                  title={`Tunai: ${tunaiPercent}%`}
                ></div>
                <div
                  className="bg-indigo-500 h-full transition-all duration-500"
                  style={{ width: `${qrisPercent}%` }}
                  title={`QRIS: ${qrisPercent}%`}
                ></div>
              </div>

              {/* Detail Tunai */}
              <div className="p-3.5 rounded-xl bg-surface-container-low border border-slate-200 flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center">
                    <span className="material-symbols-outlined text-[20px]">payments</span>
                  </div>
                  <div>
                    <div className="text-xs font-bold text-on-surface">Tunai (Cash)</div>
                    <div className="text-[11px] text-on-surface-variant">{tunaiPercent}% dari total omzet</div>
                  </div>
                </div>
                <div className="text-sm font-bold text-on-surface">
                  Rp {omzetTunai.toLocaleString('id-ID')}
                </div>
              </div>

              {/* Detail QRIS */}
              <div className="p-3.5 rounded-xl bg-surface-container-low border border-slate-200 flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-lg bg-indigo-100 text-indigo-700 flex items-center justify-center">
                    <span className="material-symbols-outlined text-[20px]">qr_code_2</span>
                  </div>
                  <div>
                    <div className="text-xs font-bold text-on-surface">QRIS Digital</div>
                    <div className="text-[11px] text-on-surface-variant">{qrisPercent}% dari total omzet</div>
                  </div>
                </div>
                <div className="text-sm font-bold text-on-surface">
                  Rp {omzetQris.toLocaleString('id-ID')}
                </div>
              </div>
            </div>

            <div className="text-[11px] text-on-surface-variant border-t border-slate-100 pt-3">
              * Untuk melihat rincian struk per nomor invoice, buka menu <strong>Transaksi</strong>.
            </div>
          </div>

        </div>

        {/* Tabel Rekapitulasi Penjualan & Laba per Produk */}
        <div className="bg-surface-container-lowest rounded-xl shadow-xs flex flex-col overflow-hidden border border-slate-200">
          <div className="p-4 md:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-200 bg-surface-container-low/40">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg bg-primary/10 flex items-center justify-center text-primary">
                <span className="material-symbols-outlined text-[20px]">analytics</span>
              </div>
              <div>
                <h3 className="font-title-md text-title-md text-on-surface font-semibold">
                  Rekapitulasi Penjualan & Laba per Produk
                </h3>
                <p className="font-body-sm text-body-sm text-on-surface-variant">
                  Akumulasi kuantitas terjual, omzet kotor, modal (HPP), dan keuntungan bersih per SKU
                </p>
              </div>
            </div>

            {/* Search & Filter Kategori */}
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative flex items-center">
                <span className="material-symbols-outlined absolute left-3 text-on-surface-variant text-[18px]">search</span>
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari nama / kode produk..."
                  className="w-56 h-10 pl-9 pr-3 rounded-xl bg-white border border-slate-200 font-body-sm text-body-sm text-on-surface placeholder:text-on-surface-variant focus:outline-none focus:ring-2 focus:ring-primary/20"
                />
              </div>

              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="h-10 px-3 bg-white border border-slate-200 rounded-xl font-label-md text-label-md text-on-surface cursor-pointer focus:outline-none"
              >
                <option value="all">Semua Kategori</option>
                {uniqueCategories
                  .filter((c) => c !== 'all')
                  .map((cat, idx) => (
                    <option key={idx} value={cat}>
                      {cat}
                    </option>
                  ))}
              </select>

              <button
                onClick={fetchReportData}
                className="w-10 h-10 rounded-xl bg-white border border-slate-200 hover:bg-surface-container text-on-surface-variant hover:text-primary flex items-center justify-center transition-colors cursor-pointer"
                title="Segarkan Data Laporan"
                type="button"
              >
                <span className="material-symbols-outlined text-[20px]">sync</span>
              </button>
            </div>
          </div>

          <div className="w-full overflow-x-auto">
            <table className="w-full text-left font-body-sm text-body-sm min-w-[850px]">
              <thead className="bg-surface-container-low font-label-sm text-label-sm text-on-surface-variant uppercase tracking-wider border-b border-slate-200">
                <tr>
                  <th className="py-3.5 px-4 text-center w-12">No</th>
                  <th className="py-3.5 px-4">Kode</th>
                  <th className="py-3.5 px-4">Nama Produk</th>
                  <th className="py-3.5 px-4">Kategori</th>
                  <th className="py-3.5 px-4 text-center">Qty Terjual</th>
                  <th className="py-3.5 px-4 text-right">Omzet Kotor</th>
                  <th className="py-3.5 px-4 text-right">Total Modal (HPP)</th>
                  <th className="py-3.5 px-4 text-right">Laba Bersih</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-on-surface">
                {isLoading ? (
                  <tr>
                    <td colSpan="8" className="py-8 text-center text-on-surface-variant">
                      Menghitung rekapitulasi laporan keuangan...
                    </td>
                  </tr>
                ) : paginatedRecap.length === 0 ? (
                  <tr>
                    <td colSpan="8" className="py-8 text-center text-on-surface-variant">
                      Belum ada data penjualan produk pada periode ini.
                    </td>
                  </tr>
                ) : (
                  paginatedRecap.map((item, idx) => (
                    <tr key={idx} className="hover:bg-surface-container-low/50 transition-colors">
                      <td className="py-3.5 px-4 text-center font-medium text-on-surface-variant">
                        {startIndex + idx + 1}
                      </td>
                      <td className="py-3.5 px-4 font-mono text-xs font-semibold text-primary">
                        {item.code}
                      </td>
                      <td className="py-3.5 px-4 font-semibold text-on-surface">{item.name}</td>
                      <td className="py-3.5 px-4">
                        <span className="px-2.5 py-0.5 rounded-full bg-surface-container-low border border-slate-200 text-xs font-medium text-secondary">
                          {item.category}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-center font-bold">
                        {item.qtySold} <span className="text-xs font-normal text-on-surface-variant">{item.unit}</span>
                      </td>
                      <td className="py-3.5 px-4 text-right font-medium">
                        Rp {item.grossSales.toLocaleString('id-ID')}
                      </td>
                      <td className="py-3.5 px-4 text-right text-on-surface-variant">
                        Rp {item.totalModal.toLocaleString('id-ID')}
                      </td>
                      <td className="py-3.5 px-4 text-right font-bold text-emerald-700">
                        +Rp {item.netProfit.toLocaleString('id-ID')}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>

              {/* Footer Total Rekapitulasi */}
              {filteredRecapList.length > 0 && (
                <tfoot className="bg-surface-container-low font-title-sm text-title-sm text-on-surface border-t border-slate-200">
                  <tr>
                    <td className="py-3.5 px-4 font-bold" colSpan="5">
                      TOTAL REKAPITULASI ({filteredRecapList.length} SKU Terjual)
                    </td>
                    <td className="py-3.5 px-4 text-right font-bold text-on-surface">
                      Rp {grossRevenue.toLocaleString('id-ID')}
                    </td>
                    <td className="py-3.5 px-4 text-right font-semibold text-on-surface-variant">
                      Rp {totalHPP.toLocaleString('id-ID')}
                    </td>
                    <td className="py-3.5 px-4 text-right font-bold text-emerald-700">
                      +Rp {netProfit.toLocaleString('id-ID')}
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>

          {/* Paginasi Bawah */}
          <div className="p-4 flex flex-col sm:flex-row items-center justify-between gap-2 bg-surface-container-lowest border-t border-slate-200 text-xs text-on-surface-variant">
            <div>
              Menampilkan{' '}
              <span className="font-semibold text-on-surface">
                {filteredRecapList.length > 0 ? startIndex + 1 : 0} -{' '}
                {Math.min(startIndex + ITEMS_PER_PAGE, filteredRecapList.length)}
              </span>{' '}
              dari <span className="font-semibold text-on-surface">{filteredRecapList.length}</span> produk terjual
            </div>

            <div className="flex items-center gap-1.5">
              {filteredRecapList.length > ITEMS_PER_PAGE && (
                <button
                  onClick={() => setCurrentPage((p) => Math.max(p - 1, 1))}
                  disabled={currentPage === 1}
                  className="px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-surface-container disabled:opacity-40 cursor-pointer font-bold"
                  type="button"
                >

                </button>
              )}
              <span className="px-3 py-1 rounded-lg bg-primary text-on-primary font-bold">
                {currentPage}
              </span>
              {filteredRecapList.length > ITEMS_PER_PAGE && (
                <button
                  onClick={() => setCurrentPage((p) => Math.min(p + 1, totalPages))}
                  disabled={currentPage === totalPages}
                  className="px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-surface-container disabled:opacity-40 cursor-pointer font-bold"
                  type="button"
                >

                </button>
              )}
            </div>
          </div>
        </div>

      </div>

      {/* MODAL KONFIRMASI EXPORT EXCEL */}
      {isExportModalOpen && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-surface-container-lowest rounded-2xl max-w-lg w-full p-6 shadow-2xl flex flex-col gap-5 border border-slate-200">
            <div className="flex items-start justify-between">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
                  <span className="material-symbols-outlined text-[28px]">table_chart</span>
                </div>
                <div>
                  <h3 className="font-title-lg text-title-lg text-on-surface font-semibold">
                    Export Laporan Keuangan
                  </h3>
                  <p className="font-body-sm text-body-sm text-on-surface-variant">
                    Unduh rekapitulasi omzet, HPP, dan laba bersih ke Excel
                  </p>
                </div>
              </div>
              <button
                onClick={() => setIsExportModalOpen(false)}
                className="text-on-surface-variant hover:text-on-surface p-1 rounded-lg hover:bg-surface-container cursor-pointer"
                type="button"
              >
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            </div>

            <div className="bg-surface-container-low rounded-xl p-4 flex flex-col gap-2.5 border border-slate-200 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-on-surface-variant">Nama File:</span>
                <span className="font-mono font-bold text-primary">
                  Laporan_Keuangan_Groseria_{todayStr}.csv
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-on-surface-variant">Periode Laporan:</span>
                <span className="font-semibold text-on-surface">{getPeriodLabel()}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-on-surface-variant">Total SKU & Laba Bersih:</span>
                <span className="font-bold text-emerald-700">
                  {filteredRecapList.length} Produk (+Rp {netProfit.toLocaleString('id-ID')})
                </span>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-200">
              <button
                onClick={() => setIsExportModalOpen(false)}
                className="h-10 px-5 rounded-xl border border-slate-200 bg-surface-container-lowest text-on-surface hover:bg-surface-container text-xs font-semibold cursor-pointer"
                type="button"
              >
                Batal
              </button>
              <button
                onClick={handleDownloadExcel}
                className="h-10 px-6 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-2 shadow-xs cursor-pointer"
                type="button"
              >
                <span className="material-symbols-outlined text-[18px]">download</span>
                <span>Unduh File Excel</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Toast Notification */}
      {toast.show && (
        <div className="fixed bottom-6 right-6 z-50 flex items-center gap-2.5 bg-slate-900 text-white px-4 py-3 rounded-xl shadow-lg text-sm font-medium">
          <span className="material-symbols-outlined text-emerald-400 text-[20px]">check_circle</span>
          <span>{toast.message}</span>
        </div>
      )}
    </main>
  );
}