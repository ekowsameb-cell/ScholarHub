import React, { useState, useEffect } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import Sidebar from './components/Sidebar';
import Header from './components/Header';
import { DashboardAdmin } from './pages/DashboardAdmin';
import { DashboardOwner } from './pages/DashboardOwner';
import { DashboardHeadmaster } from './pages/DashboardHeadmaster';
import { DashboardHOD } from './pages/DashboardHOD';
import { DashboardTeacher } from './pages/DashboardTeacher';
import { DashboardCashier } from './pages/DashboardCashier';
import { DashboardParent } from './pages/DashboardParent';
import { StaffProfile } from './pages/StaffProfile';
import { Messages } from './pages/Messages';
import { AdminPanel } from './pages/AdminPanel';
import { UniversalFinanceEngine } from './components/UniversalFinanceEngine';
import { Sparkles, Key, LogIn } from 'lucide-react';
import OfflineBanner from './components/OfflineBanner';
import { DEMO_MODE } from './config';

const AppContent: React.FC = () => {
  const { currentUser, login, users, signInWithEmail, resetPassword, authLoading, authError } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [signingIn, setSigningIn] = useState(false);
  const [loginMsg, setLoginMsg] = useState<string | null>(null);
  const [currentTab, setCurrentTab] = useState('overview');
  const [selectedLoginUid, setSelectedLoginUid] = useState('');
  const [mobileOpen, setMobileOpen] = useState(false);

  // Sync tab selection when role changes
  useEffect(() => {
    if (!currentUser) return;
    switch (currentUser.role) {
      case 'Admin':
        setCurrentTab('admin-students');
        break;
      case 'Owner':
        setCurrentTab('overview');
        break;
      case 'Headmaster':
        setCurrentTab('hm-overview');
        break;
      case 'HOD':
        setCurrentTab('hod-analytics');
        break;
      case 'Teacher':
        setCurrentTab('teacher-roster');
        break;
      case 'Cashier':
        setCurrentTab('cashier-pos');
        break;
      case 'Parent':
        setCurrentTab('parent-wards');
        break;
    }
  }, [currentUser?.role]);

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (DEMO_MODE) {
      if (selectedLoginUid) login(selectedLoginUid);
      return;
    }
    setLoginMsg(null);
    setSigningIn(true);
    try {
      await signInWithEmail(email, password);
    } catch (err) {
      setLoginMsg((err as Error).message);
    } finally {
      setSigningIn(false);
    }
  };

  const handleResetPassword = async () => {
    if (!email.trim()) {
      setLoginMsg('Enter your email first, then press "Set or reset password".');
      return;
    }
    try {
      await resetPassword(email);
    } catch { /* same message either way, so we don't reveal which emails exist */ }
    setLoginMsg(`If ${email.trim()} has a ScholarHub account, a link to set your password is on its way.`);
  };

  if (authLoading) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <p className="text-muted">Signing you in…</p>
      </div>
    );
  }

  // Render Login UI if not authenticated
  if (!currentUser) {
    return (
      <div 
        style={{ 
          margin: 'auto', 
          display: 'flex', 
          flexDirection: 'column', 
          alignItems: 'center', 
          justifyContent: 'center',
          minHeight: '100vh',
          padding: '1.5rem',
          width: '100%',
          maxWidth: '460px'
        }}
      >
        <div className="glass-card animate-fade-in" style={{ width: '100%', padding: '2rem' }}>
          <div style={{ textAlign: 'center', marginBottom: '2rem' }}>
            <div style={{ 
              background: 'linear-gradient(135deg, #a855f7 0%, #6366f1 100%)',
              width: '64px',
              height: '64px',
              borderRadius: 'var(--radius-md)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              margin: '0 auto 1rem',
              boxShadow: 'var(--shadow-glow)'
            }}>
              <Sparkles size={32} color="#fff" />
            </div>
            <h2 style={{ fontSize: '1.75rem', fontWeight: 800 }}>ScholarHub ERP</h2>
            <p className="text-muted" style={{ fontSize: '0.85rem', marginTop: '0.25rem' }}>West African School Management System</p>
          </div>

          {DEMO_MODE ? (
          <form onSubmit={handleLoginSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
              <div>
                <label style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', display: 'block', marginBottom: '0.5rem' }}>
                  Select Role Account to Sign In:
                </label>
                <select
                  className="input-field"
                  value={selectedLoginUid}
                  onChange={e => setSelectedLoginUid(e.target.value)}
                  style={{ background: 'var(--bg-primary)' }}
                  required
                >
                  <option value="">Choose Profile...</option>
                  {users.map(u => (
                    <option key={u.uid} value={u.uid}>{u.fullName} — [{u.role}]</option>
                  ))}
                </select>
              </div>
  
              <button type="submit" className="btn btn-primary" style={{ width: '100%', display: 'flex', gap: '0.5rem', justifyContent: 'center' }}>
                <LogIn size={18} /> Sign In
              </button>
            </form>
          ) : (
            <form onSubmit={handleLoginSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <div>
                <label htmlFor="login-email" style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', display: 'block', marginBottom: '0.5rem' }}>Email</label>
                <input id="login-email" className="input-field" type="email" autoComplete="username" required value={email} onChange={e => setEmail(e.target.value)} />
              </div>
              <div>
                <label htmlFor="login-password" style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', display: 'block', marginBottom: '0.5rem' }}>Password</label>
                <input id="login-password" className="input-field" type="password" autoComplete="current-password" required value={password} onChange={e => setPassword(e.target.value)} />
              </div>
              {(loginMsg || authError) && (
                <p role="alert" style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>{loginMsg || authError}</p>
              )}
              <button type="submit" disabled={signingIn} className="btn btn-primary" style={{ width: '100%', display: 'flex', gap: '0.5rem', justifyContent: 'center' }}>
                <LogIn size={18} /> {signingIn ? 'Signing in…' : 'Sign In'}
              </button>
              <button type="button" onClick={handleResetPassword} className="btn btn-secondary" style={{ width: '100%' }}>
                Set or reset password
              </button>
            </form>
          )}

          <div style={{ marginTop: '1.5rem', borderTop: '1px solid var(--glass-border)', paddingTop: '1rem', fontSize: '0.75rem', color: 'var(--text-muted)' }}>
            <p style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
              <Key size={14} /> {DEMO_MODE ? 'Demo mode: sample school data stays in this browser.' : 'New staff: use "Set or reset password" with the email your school registered.'}
            </p>
          </div>
        </div>
      </div>
    );
  }

  // Render Dashboard based on role tab
  const renderDashboardContent = () => {
    // Universal tabs available across relevant roles
    if (currentTab === 'universal-finance') return <UniversalFinanceEngine />;
    if (currentTab === 'profile') return <StaffProfile />;
    if (currentTab === 'messages') return <Messages />;
    if (currentTab === 'admin-panel') return <AdminPanel />;

    switch (currentUser.role) {
      case 'Admin':
        return <DashboardAdmin tab={currentTab} />;
      case 'Owner':
        return <DashboardOwner tab={currentTab} />;
      case 'Headmaster':
        return <DashboardHeadmaster tab={currentTab} />;
      case 'HOD':
        return <DashboardHOD tab={currentTab} />;
      case 'Teacher':
        return <DashboardTeacher tab={currentTab} />;
      case 'Cashier':
        return <DashboardCashier tab={currentTab} />;
      case 'Parent':
        return <DashboardParent tab={currentTab} />;
      default:
        return <div>Role unauthorized or tab not configured.</div>;
    }
  };

  return (
    <div className="app-container">
      <OfflineBanner />
      <Header onToggleMobileMenu={() => setMobileOpen(prev => !prev)} onProfileClick={() => setCurrentTab('profile')} />
      <div className="app-layout">
        <Sidebar
          currentTab={currentTab}
          setCurrentTab={setCurrentTab}
          mobileOpen={mobileOpen}
          setMobileOpen={setMobileOpen}
        />
        <main className="main-content">
          {renderDashboardContent()}
        </main>
      </div>
    </div>
  );
};

function App() {
  return (
    <AuthProvider>
      <AppContent />
    </AuthProvider>
  );
}

export default App;
