import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter, Route, Routes, useLocation } from 'react-router-dom';
import { useEffect } from 'react';
import '@fontsource/barlow/400.css';
import '@fontsource/barlow/500.css';
import '@fontsource/barlow/600.css';
import '@fontsource/barlow/700.css';
import '@fontsource/barlow-semi-condensed/600.css';
import '@fontsource/barlow-semi-condensed/700.css';
import './styles.css';
import { Footer, Nav } from './components';
import Home from './pages/Home';
import Browse from './pages/Browse';
import CarDetail from './pages/CarDetail';
import Value from './pages/Value';
import Result from './pages/Result';
import Dashboard from './pages/Dashboard';
import AuthPage from './pages/Auth';
import Account from './pages/Account';
import Admin from './pages/Admin';
import { AuthProvider, RequireAuth } from './auth';

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => { window.scrollTo(0, 0); }, [pathname]); // newer browsers return a Promise from scrollTo
  return null;
}

function NotFound() {
  return (
    <main className="wrap section" style={{ display: 'grid', gap: 12, justifyItems: 'start' }}>
      <h1 className="h1">Wrong turn.</h1>
      <p className="muted" style={{ margin: 0 }}>That page doesn’t exist.</p>
      <a className="btn btn-dark" href="/">Back to home</a>
    </main>
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <AuthProvider>
      <ScrollToTop />
      <Nav />
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/browse" element={<Browse />} />
        <Route path="/cars/:id" element={<CarDetail />} />
        <Route path="/value" element={<Value />} />
        <Route path="/value/result" element={<Result />} />
        <Route path="/dashboard" element={<Dashboard />} />
        <Route path="/login" element={<AuthPage mode="login" />} />
        <Route path="/register" element={<AuthPage mode="register" />} />
        <Route path="/account" element={<RequireAuth><Account /></RequireAuth>} />
        <Route path="/admin" element={<RequireAuth admin><Admin /></RequireAuth>} />
        <Route path="*" element={<NotFound />} />
      </Routes>
      <Footer />
      </AuthProvider>
    </BrowserRouter>
  </React.StrictMode>,
);
