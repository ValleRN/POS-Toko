import React, { useState, useEffect, useCallback } from 'react';
import Sidebar from './components/sidebar';
import Dashboard from './components/dashboard';
import DashboardKasir from './components/kasir/dashboard-kasir'; 
import RiwayatTransaksi from './components/kasir/transaksi-kasir';
import Transaksi from './components/transaksi';
import Produk from './components/produk';
import Laporan from './components/laporan';
import Pengguna from './components/pengguna';
import Pengaturan from './components/pengaturan';
import Login from './components/login';

// Batas waktu sesi: 30 menit (dalam milidetik)
const SESSION_TIMEOUT_MS = 30 * 60 * 1000;

function App() {
  const [user, setUser] = useState(null);
  const [isLoading, setIsLoading] = useState(true);

  const [activePage, setActivePage] = useState(() => {
    return localStorage.getItem('groseria_active_page') || 'dashboard';
  });

  const [kasirPage, setKasirPage] = useState(() => {
    return localStorage.getItem('groseria_kasir_page') || 'terminal';
  });

  const [transactions, setTransactions] = useState([]);

  useEffect(() => {
    localStorage.setItem('groseria_active_page', activePage);
  }, [activePage]);

  useEffect(() => {
    localStorage.setItem('groseria_kasir_page', kasirPage);
  }, [kasirPage]);

  // Fungsi Logout
  const handleLogout = useCallback(async (targetUser = user) => {
    if (targetUser?.id) {
      try {
        await fetch('http://localhost:5000/api/logout', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ userId: targetUser.id })
        });
      } catch (err) {
        console.error('Logout error:', err);
      }
    }
    localStorage.removeItem('groseria_user');
    localStorage.removeItem('groseria_last_activity');
    localStorage.removeItem('groseria_active_page');
    localStorage.removeItem('groseria_kasir_page');
    setUser(null);
    setActivePage('dashboard');
    setKasirPage('terminal');
  }, [user]);

  // 1. Cek Sesi Saat Web Dibuka atau Di-Refresh (JANGAN perbarui timestamp di sini)
  useEffect(() => {
    const verifySession = async () => {
      const savedUser = localStorage.getItem('groseria_user');
      const lastActivity = localStorage.getItem('groseria_last_activity');

      if (savedUser && lastActivity) {
        try {
          const parsedUser = JSON.parse(savedUser);
          const timeElapsed = Date.now() - Number(lastActivity);

          if (timeElapsed < SESSION_TIMEOUT_MS) {
            // Masih di bawah 30 menit sejak aktivitas terakhir -> Tetap login
            // Catatan: Sengaja TIDAK meng-update groseria_last_activity saat refresh,
            // supaya refresh pada tab yang diam tidak mereset hitungan 30 menit.
            setUser(parsedUser);
          } else {
            // Sudah melewati 30 menit -> Paksa logout & tampilkan Login
            await handleLogout(parsedUser);
          }
        } catch (err) {
          localStorage.removeItem('groseria_user');
          localStorage.removeItem('groseria_last_activity');
        }
      } else {
        localStorage.removeItem('groseria_user');
        localStorage.removeItem('groseria_last_activity');
      }

      setIsLoading(false);
    };

    verifySession();
  }, [handleLogout]);

  // 2. Pantau Aktivitas Nyata & Cek Otomatis Setiap 5 Detik
  useEffect(() => {
    if (!user) return;

    const updateLastActivity = () => {
      // Hanya perbarui waktu jika sesi saat ini belum kedaluwarsa
      const currentLast = Number(localStorage.getItem('groseria_last_activity') || Date.now());
      if (Date.now() - currentLast < SESSION_TIMEOUT_MS) {
        localStorage.setItem('groseria_last_activity', Date.now().toString());
      }
    };

    // Aktivitas nyata di dalam halaman (klik, ketik, scroll, sentuh)
    window.addEventListener('pointerdown', updateLastActivity);
    window.addEventListener('keydown', updateLastActivity);
    window.addEventListener('scroll', updateLastActivity);

    // Cek setiap 5 detik jika tab diam >= 30 menit -> Otomatis tendang ke halaman Login
    const sessionCheckInterval = setInterval(() => {
      const lastActivity = Number(localStorage.getItem('groseria_last_activity') || 0);
      if (Date.now() - lastActivity >= SESSION_TIMEOUT_MS) {
        handleLogout(user);
      }
    }, 5000);

    return () => {
      window.removeEventListener('pointerdown', updateLastActivity);
      window.removeEventListener('keydown', updateLastActivity);
      window.removeEventListener('scroll', updateLastActivity);
      clearInterval(sessionCheckInterval);
    };
  }, [user, handleLogout]);

  // 3. Heartbeat Ping ke backend setiap 45 detik (hanya selama sesi masih valid)
  useEffect(() => {
    if (!user?.id) return;

    const sendPing = async () => {
      const lastActivity = Number(localStorage.getItem('groseria_last_activity') || 0);
      if (Date.now() - lastActivity >= SESSION_TIMEOUT_MS) {
        handleLogout(user);
        return;
      }

      try {
        await fetch('http://localhost:5000/api/users/ping', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ userId: user.id })
        });
      } catch (err) {
        console.error('Ping error:', err);
      }
    };

    sendPing();
    const interval = setInterval(sendPing, 45 * 1000);
    return () => clearInterval(interval);
  }, [user, handleLogout]);

  const handleLoginSuccess = (userData) => {
    const formattedUser = typeof userData === 'string' 
      ? { 
          id: userData === 'admin' ? 1 : 2, 
          role: userData, 
          username: userData, 
          name: userData === 'admin' ? 'Admin Groseria' : 'Kasir Groseria',
          subtitle: userData === 'admin' ? 'Super Admin' : 'Kasir'
        }
      : userData;

    setUser(formattedUser);
    localStorage.setItem('groseria_user', JSON.stringify(formattedUser));
    localStorage.setItem('groseria_last_activity', Date.now().toString());
  };

  const handleSaveTransaction = (newTrx) => {
    setTransactions((prev) => [newTrx, ...prev]);
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-slate-900 flex items-center justify-center text-white font-sans">
        Memuat sistem Groseria...
      </div>
    );
  }

  if (!user) {
    return <Login onLoginSuccess={handleLoginSuccess} />;
  }

  if (user.role === 'kasir') {
    if (kasirPage === 'riwayat') {
      return (
        <RiwayatTransaksi 
          transactions={transactions} 
          onNavigateTerminal={() => setKasirPage('terminal')} 
        />
      );
    }
    return (
      <DashboardKasir 
        onLogout={() => handleLogout(user)} 
        onSaveTransaction={handleSaveTransaction}
        onNavigateRiwayat={() => setKasirPage('riwayat')}
      />
    );
  }

  return (
    <div className="antialiased min-h-screen bg-[#f8f9ff]">
      <Sidebar activePage={activePage} setActivePage={setActivePage} onLogout={() => handleLogout(user)} />

      <div className="pl-64">
        <header className="fixed top-0 left-64 right-0 h-16 bg-white/95 backdrop-blur-md border-b border-slate-200 z-40 px-6 flex items-center justify-between shadow-sm">
          <div className="flex items-center gap-4">
            <span className="text-xl font-bold text-slate-900">Groseria</span>
          </div>
          <div className="flex items-center gap-4">
            <div className="h-6 w-px bg-slate-200"></div>
            <div className="flex items-center gap-3">
              <div className="text-right hidden sm:block">
                <div className="text-sm font-semibold text-slate-900">{user?.name || 'Admin Groseria'}</div>
                <div className="text-xs text-slate-500">{user?.subtitle || (user?.role === 'admin' ? 'Super Admin' : 'Kasir')}</div>
              </div>
              <div className="w-8 h-8 rounded-full bg-blue-600 flex items-center justify-center">
                <span className="material-symbols-outlined text-white text-[18px]">person</span>
              </div>
            </div>
          </div>
        </header>

        {activePage === 'dashboard' && <Dashboard />}
        {activePage === 'transaksi' && <Transaksi />}
        {activePage === 'produk' && <Produk />}
        {activePage === 'laporan' && <Laporan />}
        {activePage === 'pengguna' && <Pengguna />}
        {activePage === 'pengaturan' && <Pengaturan />}
      </div>
    </div>
  );
}

export default App;