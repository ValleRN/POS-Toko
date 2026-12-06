import React, { useState, useEffect } from 'react';

const Dashboard = ({ onNavigate }) => {
  const [products, setProducts] = useState([]);
  const [transactions, setTransactions] = useState([]);
  const [isLoading, setIsLoading] = useState(true);

  // State Modal Restok Cepat
  const [restockModal, setRestockModal] = useState({ open: false, product: null, addQty: 10 });
  const [toast, setToast] = useState({ show: false, message: '' });

  const showToast = (message) => {
    setToast({ show: true, message });
    setTimeout(() => setToast({ show: false, message: '' }), 3000);
  };

  // Fetch Produk & Transaksi dari Backend
  const fetchDashboardData = async () => {
    try {
      setIsLoading(true);
      const [resProd, resTrx] = await Promise.all([
        fetch('http://localhost:5000/api/products'),
        fetch('http://localhost:5000/api/transactions')
      ]);

      if (resProd.ok) {
        const prodData = await resProd.json();
        setProducts(Array.isArray(prodData) ? prodData : []);
      }
      if (resTrx.ok) {
        const trxData = await resTrx.json();
        setTransactions(Array.isArray(trxData) ? trxData : []);
      }
    } catch (err) {
      console.error('Gagal memuat data dashboard:', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchDashboardData();
  }, []);

  // Helper Cek Tanggal (Hari Ini & Kemarin)
  const isSameDate = (dateStr, targetDate) => {
    if (!dateStr) return false;
    const d = new Date(dateStr);
    return (
      d.getFullYear() === targetDate.getFullYear() &&
      d.getMonth() === targetDate.getMonth() &&
      d.getDate() === targetDate.getDate()
    );
  };

  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);

  // Filter Transaksi Hari Ini & Kemarin
  const todayTransactions = transactions.filter((t) => isSameDate(t.createdAt || t.date, today));
  const yesterdayTransactions = transactions.filter((t) => isSameDate(t.createdAt || t.date, yesterday));

  const getTrxAmount = (t) => Number(t.totalAmount ?? t.grandTotal ?? t.total ?? 0);
  
// 1. KPI: Total Penjualan Hari Ini vs Kemarin
  const todaySales = todayTransactions.reduce((sum, t) => sum + getTrxAmount(t), 0);
  const yesterdaySales = yesterdayTransactions.reduce((sum, t) => sum + getTrxAmount(t), 0);

  const salesGrowth =
    yesterdaySales > 0
      ? (((todaySales - yesterdaySales) / yesterdaySales) * 100).toFixed(1)
      : todaySales > 0
      ? '100.0'
      : '0.0';
  const isPositiveGrowth = Number(salesGrowth) >= 0;

  // 2. KPI: Total Transaksi Hari Ini vs Kemarin
  const trxDiff = todayTransactions.length - yesterdayTransactions.length;

  // 3. KPI: Total Produk Aktif & Kategori
  const activeProductsCount = products.length;
  const uniqueCategoriesCount = new Set(products.map((p) => p.category).filter(Boolean)).size;

  // 4. KPI & List: Stok Menipis (Stok <= 10, sesuai aturan produk.js)
  const lowStockProducts = [...products]
    .filter((p) => Number(p.stock) <= 10)
    .sort((a, b) => Number(a.stock) - Number(b.stock));

  // 5. Kalkulasi Grafik Tren 7 Hari Terakhir
  const last7DaysData = Array.from({ length: 7 }, (_, i) => {
    const d = new Date();
    d.setDate(today.getDate() - (6 - i));
    const dayTrx = transactions.filter((t) => isSameDate(t.createdAt || t.date, d));
    const total = dayTrx.reduce((sum, t) => sum + getTrxAmount(t), 0);
    const label = d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short' });
    return { date: d, label, total, isToday: i === 6 };
  });

  const maxDailySales = Math.max(...last7DaysData.map((d) => d.total), 1);
  const dateRangeLabel = `${last7DaysData[0]?.label} – ${last7DaysData[6]?.label} ${today.getFullYear()}`;

  // 6. Kalkulasi Top 5 Produk Terlaris Hari Ini
  const productSalesMap = {};
  todayTransactions.forEach((trx) => {
    const items = Array.isArray(trx.TransactionItems)
      ? trx.TransactionItems
      : Array.isArray(trx.TransactionDetails)
      ? trx.TransactionDetails
      : Array.isArray(trx.items)
      ? trx.items
      : [];

    items.forEach((item) => {
      const prodObj = item.Product || item.product || {};
      const key = item.productId || prodObj.id || prodObj.code || item.code || item.name;
      const master = products.find((p) => p.id === key || p.code === prodObj.code);

      if (!productSalesMap[key]) {
        productSalesMap[key] = {
          name: prodObj.name || item.name || master?.name || 'Produk',
          code: prodObj.code || item.code || master?.code || '-',
          category: prodObj.category || master?.category || 'Umum',
          qty: 0,
          revenue: 0
        };
      }
      const qty = Number(item.quantity ?? item.qty ?? 1);
      const price = Number(item.priceAtTransaction ?? item.price ?? item.nettPrice ?? 0);
      productSalesMap[key].qty += qty;
      productSalesMap[key].revenue += qty * price;
    });
  });

  const topProductsToday = Object.values(productSalesMap)
    .sort((a, b) => b.qty - a.qty)
    .slice(0, 5);

  // Format Singkat Jutaan / Ribuan untuk Grafik
  const formatCompactCurrency = (val) => {
    if (val >= 1000000) return `Rp ${(val / 1000000).toFixed(2).replace(/\.00$/, '')}M`;
    if (val >= 1000) return `Rp ${Math.round(val / 1000)}K`;
    return `Rp ${val.toLocaleString('id-ID')}`;
  };

  // Handler Simpan Restok Cepat
  const handleQuickRestock = async (e) => {
    e.preventDefault();
    const { product, addQty } = restockModal;
    if (!product || Number(addQty) <= 0) return;

    const updatedStock = Number(product.stock) + Number(addQty);
    try {
      const res = await fetch(`http://localhost:5000/api/products/${product.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...product,
          stock: updatedStock
        })
      });

      if (res.ok) {
        showToast(`Stok "${product.name}" berhasil ditambah +${addQty} ${product.unit || 'pcs'}`);
        setRestockModal({ open: false, product: null, addQty: 10 });
        fetchDashboardData();
      } else {
        alert('Gagal memperbarui stok produk.');
      }
    } catch (err) {
      console.error('Error restock:', err);
      alert('Terjadi kesalahan koneksi saat menambah stok.');
    }
  };

  // Helper Badge Status Stok (Sesuai aturan produk.js)
  const getStockBadge = (stock) => {
    const s = Number(stock);
    if (s <= 0) {
      return { label: 'Habis', className: 'bg-slate-200 text-slate-700 border-slate-300' };
    }
    if (s < 5) {
      return { label: 'Kritis', className: 'bg-red-50 text-red-700 border-red-200' };
    }
    return { label: 'Menipis', className: 'bg-amber-50 text-amber-700 border-amber-200' };
  };

  return (
    <main className="w-full pt-20 bg-background min-h-screen px-6 py-6 lg:px-8">
      <div className="flex flex-col w-full gap-6 pb-8">
        
        {/* Header Dashboard (Fokus Operasional Hari Ini) */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-2.5">
              <div className="w-1.5 h-7 bg-primary rounded-full"></div>
              <h1 className="font-headline-md text-headline-md text-on-surface tracking-tight">
                Dashboard Operasional
              </h1>
            </div>
            <p className="font-body-sm text-body-sm text-on-surface-variant">
              Ringkasan performa penjualan dan peringatan stok toko hari ini ({today.toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })})
            </p>
          </div>

          <div className="flex items-center gap-2.5 self-start md:self-auto">
            <span className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 font-label-sm text-label-sm font-medium">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
              Live Sinkronisasi Database
            </span>
            <button
              onClick={fetchDashboardData}
              className="p-2 rounded-xl bg-surface-container-lowest border border-slate-200 text-on-surface-variant hover:text-primary hover:bg-surface-container transition-all cursor-pointer"
              title="Segarkan Data"
              type="button"
            >
              <span className="material-symbols-outlined text-[20px]">refresh</span>
            </button>
          </div>
        </div>

        {/* 4 KPI Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {/* Card 1: Total Penjualan Hari Ini */}
          <div className="bg-surface-container-lowest rounded-xl p-4 shadow-sm flex flex-col justify-between gap-4 border border-slate-200">
            <div className="flex items-start justify-between">
              <div className="flex flex-col">
                <span className="font-label-md text-label-md text-on-surface-variant">Omzet Hari Ini</span>
                <span className="font-headline-md text-headline-md text-on-surface mt-1 tracking-tight">
                  {isLoading ? '...' : `Rp ${todaySales.toLocaleString('id-ID')}`}
                </span>
              </div>
              <div className="w-10 h-10 rounded-xl bg-surface-container flex items-center justify-center text-primary">
                <span className="material-symbols-outlined text-[22px]">payments</span>
              </div>
            </div>
            <div className="flex items-center gap-1.5 font-label-sm text-label-sm">
              <span
                className={`inline-flex items-center font-medium px-1.5 py-0.5 rounded border ${
                  isPositiveGrowth
                    ? 'text-emerald-700 bg-emerald-50 border-emerald-200'
                    : 'text-red-700 bg-red-50 border-red-200'
                }`}
              >
                <span className="material-symbols-outlined text-[14px]">
                  {isPositiveGrowth ? 'trending_up' : 'trending_down'}
                </span>{' '}
                {Math.abs(Number(salesGrowth))}%
              </span>
              <span className="text-on-surface-variant">
                vs kemarin ({formatCompactCurrency(yesterdaySales)})
              </span>
            </div>
          </div>

          {/* Card 2: Total Transaksi Hari Ini */}
          <div className="bg-surface-container-lowest rounded-xl p-4 shadow-sm flex flex-col justify-between gap-4 border border-slate-200">
            <div className="flex items-start justify-between">
              <div className="flex flex-col">
                <span className="font-label-md text-label-md text-on-surface-variant">Transaksi Hari Ini</span>
                <span className="font-headline-md text-headline-md text-on-surface mt-1 tracking-tight">
                  {isLoading ? '...' : todayTransactions.length}{' '}
                  <span className="font-title-sm text-title-sm text-on-surface-variant font-normal">Nota</span>
                </span>
              </div>
              <div className="w-10 h-10 rounded-xl bg-surface-container-low flex items-center justify-center text-secondary">
                <span className="material-symbols-outlined text-[22px]">point_of_sale</span>
              </div>
            </div>
            <div className="flex items-center gap-1.5 font-label-sm text-label-sm">
              <span className="inline-flex items-center text-secondary font-medium bg-surface-container px-1.5 py-0.5 rounded">
                {trxDiff >= 0 ? `+${trxDiff}` : trxDiff} Nota
              </span>
              <span className="text-on-surface-variant">vs kemarin ({yesterdayTransactions.length} nota)</span>
            </div>
          </div>

          {/* Card 3: Total Produk Aktif */}
          <div className="bg-surface-container-lowest rounded-xl p-4 shadow-sm flex flex-col justify-between gap-4 border border-slate-200">
            <div className="flex items-start justify-between">
              <div className="flex flex-col">
                <span className="font-label-md text-label-md text-on-surface-variant">Total Produk Aktif</span>
                <span className="font-headline-md text-headline-md text-on-surface mt-1 tracking-tight">
                  {isLoading ? '...' : activeProductsCount}{' '}
                  <span className="font-title-sm text-title-sm text-on-surface-variant font-normal">Item</span>
                </span>
              </div>
              <div className="w-10 h-10 rounded-xl bg-surface-container-low flex items-center justify-center text-secondary">
                <span className="material-symbols-outlined text-[22px]">inventory_2</span>
              </div>
            </div>
            <div className="flex items-center gap-2 font-label-sm text-label-sm text-on-surface-variant">
              <span className="px-2 py-0.5 rounded-full bg-surface-container-low border border-slate-200 font-medium text-secondary">
                {uniqueCategoriesCount} Kategori Terdaftar
              </span>
            </div>
          </div>

          {/* Card 4: Stok Menipis & Habis */}
          <div className="bg-surface-container-lowest rounded-xl p-4 shadow-sm flex flex-col justify-between gap-4 border border-slate-200">
            <div className="flex items-start justify-between">
              <div className="flex flex-col">
                <span className="font-label-md text-label-md text-on-surface-variant">Perlu Restok</span>
                <span className="font-headline-md text-headline-md text-on-surface mt-1 tracking-tight">
                  {isLoading ? '...' : lowStockProducts.length}{' '}
                  <span className="font-title-sm text-title-sm text-on-surface-variant font-normal">Produk</span>
                </span>
              </div>
              <div
                className={`w-10 h-10 rounded-xl flex items-center justify-center ${
                  lowStockProducts.length > 0
                    ? 'bg-amber-50 text-amber-600'
                    : 'bg-emerald-50 text-emerald-600'
                }`}
              >
                <span className="material-symbols-outlined text-[22px]">
                  {lowStockProducts.length > 0 ? 'warning' : 'check_circle'}
                </span>
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              {lowStockProducts.length > 0 ? (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200 font-label-sm text-label-sm font-medium">
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse"></span> Stok ≤ 10 Unit
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 font-label-sm text-label-sm font-medium">
                  Semua Stok Aman
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Tren Penjualan 7 Hari Terakhir (Chart) */}
        <div className="bg-surface-container-lowest rounded-xl p-4 sm:p-6 shadow-sm flex flex-col gap-4 border border-slate-200">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex flex-col">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-surface-container flex items-center justify-center text-primary">
                  <span className="material-symbols-outlined text-[20px]">bar_chart</span>
                </div>
                <h2 className="font-title-lg text-title-lg text-on-surface font-semibold">
                  Tren Omzet 7 Hari Terakhir
                </h2>
              </div>
              <span className="font-body-sm text-body-sm text-on-surface-variant mt-1">
                Periode {dateRangeLabel}
              </span>
            </div>
            <div className="flex items-center gap-4 text-on-surface-variant font-label-sm text-label-sm">
              <div className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-full bg-primary"></span>
                <span>Hari Ini</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-full bg-secondary-container"></span>
                <span>Hari Sebelumnya</span>
              </div>
            </div>
          </div>

          {/* Chart Bars */}
          <div className="relative w-full h-64 pt-6 flex flex-col justify-between">
            <div className="absolute inset-0 flex flex-col justify-between pointer-events-none opacity-30 pb-8">
              <div className="w-full h-px bg-surface-variant"></div>
              <div className="w-full h-px bg-surface-variant"></div>
              <div className="w-full h-px bg-surface-variant"></div>
              <div className="w-full h-px bg-surface-variant"></div>
            </div>

            <div className="relative z-10 grid grid-cols-7 h-48 items-end gap-2 sm:gap-6 px-2">
              {last7DaysData.map((day, idx) => {
                const heightPercent = day.total > 0 ? Math.max(Math.round((day.total / maxDailySales) * 92), 10) : 6;
                return (
                  <div key={idx} className="flex flex-col items-center gap-2 group cursor-pointer h-full justify-end">
                    {day.isToday ? (
                      <div className="bg-primary text-white px-2.5 py-0.5 rounded-full font-label-sm text-label-sm shadow-sm font-semibold whitespace-nowrap">
                        {formatCompactCurrency(day.total)}
                      </div>
                    ) : (
                      <span className="font-label-sm text-label-sm text-primary font-medium opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap">
                        {formatCompactCurrency(day.total)}
                      </span>
                    )}

                    <div
                      className={`w-full max-w-[38px] rounded-t-lg transition-all duration-500 ${
                        day.isToday
                          ? 'bg-primary shadow-sm'
                          : day.total > 0
                          ? 'bg-secondary-container group-hover:bg-primary'
                          : 'bg-slate-200'
                      }`}
                      style={{ height: `${heightPercent}%` }}
                    ></div>

                    <span
                      className={`font-label-sm text-label-sm text-center ${
                        day.isToday ? 'text-primary font-bold' : 'text-on-surface-variant'
                      }`}
                    >
                      {day.isToday ? `${day.label} (Hari Ini)` : day.label}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* 2 Kolom Operasional: Produk Terlaris Hari Ini & Peringatan Stok Menipis */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          
          {/* Kolom Kiri: Produk Terlaris Hari Ini */}
          <div className="bg-surface-container-lowest rounded-xl p-4 sm:p-6 shadow-sm flex flex-col gap-4 border border-slate-200">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-surface-container flex items-center justify-center text-primary">
                  <span className="material-symbols-outlined text-[20px]">local_fire_department</span>
                </div>
                <h2 className="font-title-lg text-title-lg text-on-surface font-semibold">
                  Produk Terlaris Hari Ini
                </h2>
              </div>
              <span className="font-label-sm text-label-sm text-on-surface-variant">Top 5 SKU</span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead>
                  <tr className="bg-surface-container-low text-on-surface-variant font-label-sm text-label-sm">
                    <th className="py-2.5 px-3 rounded-l-lg">Produk</th>
                    <th className="py-2.5 px-3 text-center">Terjual</th>
                    <th className="py-2.5 px-3 text-right rounded-r-lg">Total Omzet</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-body-sm text-body-sm">
                  {topProductsToday.length === 0 ? (
                    <tr>
                      <td colSpan="3" className="py-8 text-center text-on-surface-variant">
                        Belum ada transaksi penjualan hari ini.
                      </td>
                    </tr>
                  ) : (
                    topProductsToday.map((item, idx) => (
                      <tr key={idx} className="hover:bg-surface transition-colors">
                        <td className="py-3 px-3">
                          <div className="flex items-center gap-2.5">
                            <div className="w-7 h-7 rounded-lg bg-surface-container-low flex items-center justify-center font-title-sm text-title-sm text-secondary font-semibold shrink-0">
                              {idx + 1}
                            </div>
                            <div className="flex flex-col">
                              <span className="font-title-sm text-title-sm text-on-surface font-medium">
                                {item.name}
                              </span>
                              <span className="text-on-surface-variant font-label-sm text-label-sm">
                                {item.code} • {item.category}
                              </span>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-3 text-center">
                          <span className="px-2.5 py-0.5 rounded-full bg-surface-container-low text-secondary font-medium font-label-sm text-label-sm border border-slate-200">
                            {item.qty} pcs
                          </span>
                        </td>
                        <td className="py-3 px-3 text-right font-title-sm text-title-sm text-on-surface font-semibold">
                          Rp {item.revenue.toLocaleString('id-ID')}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Kolom Kanan: Peringatan Stok Menipis & Habis */}
          <div className="bg-surface-container-lowest rounded-xl p-4 sm:p-6 shadow-sm flex flex-col gap-4 border border-slate-200">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-amber-50 flex items-center justify-center text-amber-600">
                  <span className="material-symbols-outlined text-[20px]">notification_important</span>
                </div>
                <h2 className="font-title-lg text-title-lg text-on-surface font-semibold">
                  Peringatan Stok Menipis
                </h2>
              </div>
              <span className="font-label-sm text-label-sm text-on-surface-variant font-medium">
                Stok ≤ 10 Unit
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead>
                  <tr className="bg-surface-container-low text-on-surface-variant font-label-sm text-label-sm">
                    <th className="py-2.5 px-3 rounded-l-lg">Produk</th>
                    <th className="py-2.5 px-3 text-center">Sisa</th>
                    <th className="py-2.5 px-3 text-center">Status</th>
                    <th className="py-2.5 px-3 text-right rounded-r-lg">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-body-sm text-body-sm">
                  {lowStockProducts.length === 0 ? (
                    <tr>
                      <td colSpan="4" className="py-8 text-center text-on-surface-variant">
                        Semua stok produk dalam kondisi aman (10 unit).
                      </td>
                    </tr>
                  ) : (
                    lowStockProducts.slice(0, 5).map((prod) => {
                      const badge = getStockBadge(prod.stock);
                      return (
                        <tr key={prod.id} className="hover:bg-surface transition-colors">
                          <td className="py-3 px-3">
                            <span className="font-title-sm text-title-sm text-on-surface font-medium block">
                              {prod.name}
                            </span>
                            <span className="text-on-surface-variant font-label-sm text-label-sm">
                              {prod.code} • {prod.category}
                            </span>
                          </td>
                          <td className="py-3 px-3 text-center font-semibold text-on-surface">
                            {prod.stock} {prod.unit || 'pcs'}
                          </td>
                          <td className="py-3 px-3 text-center">
                            <span
                              className={`px-2.5 py-0.5 rounded-full font-label-sm text-label-sm font-medium inline-flex items-center border ${badge.className}`}
                            >
                              {badge.label}
                            </span>
                          </td>
                          <td className="py-3 px-3 text-right">
                            <button
                              onClick={() => setRestockModal({ open: true, product: prod, addQty: 10 })}
                              className="px-2.5 py-1 rounded-lg border border-slate-200 bg-surface-container-lowest hover:bg-primary hover:text-white hover:border-primary text-secondary font-label-sm text-label-sm font-medium transition-colors cursor-pointer"
                              type="button"
                            >
                              + Restok
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

        </div>
      </div>

      {/* Modal Restok Cepat */}
      {restockModal.open && restockModal.product && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-surface-container-lowest rounded-2xl w-full max-w-md border border-slate-200 shadow-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-lg bg-primary/10 text-primary flex items-center justify-center">
                  <span className="material-symbols-outlined text-[20px]">add_box</span>
                </div>
                <div>
                  <h3 className="font-title-md text-on-surface font-bold">Restok Cepat Produk</h3>
                  <p className="text-xs text-on-surface-variant">{restockModal.product.name}</p>
                </div>
              </div>
              <button
                onClick={() => setRestockModal({ open: false, product: null, addQty: 10 })}
                className="text-on-surface-variant hover:text-on-surface cursor-pointer"
                type="button"
              >
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            </div>

            <form onSubmit={handleQuickRestock} className="p-5 flex flex-col gap-4">
              <div className="flex items-center justify-between p-3 rounded-xl bg-surface-container-low border border-slate-200 text-sm">
                <span className="text-on-surface-variant">Stok Saat Ini:</span>
                <span className="font-bold text-on-surface">
                  {restockModal.product.stock} {restockModal.product.unit || 'pcs'}
                </span>
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="font-label-md text-label-md text-on-surface font-medium">
                  Jumlah Tambahan Stok ({restockModal.product.unit || 'pcs'})
                </label>
                <input
                  type="number"
                  min="1"
                  required
                  value={restockModal.addQty}
                  onChange={(e) => setRestockModal({ ...restockModal, addQty: e.target.value })}
                  className="w-full h-11 px-3.5 rounded-xl bg-surface-container-low border border-slate-200 text-on-surface font-semibold focus:outline-none focus:ring-2 focus:ring-primary/20"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setRestockModal({ open: false, product: null, addQty: 10 })}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-on-surface-variant hover:bg-surface-container text-xs font-semibold cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-primary text-on-primary text-xs font-semibold hover:opacity-95 cursor-pointer"
                >
                  Simpan Stok Baru
                </button>
              </div>
            </form>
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
};

export default Dashboard;