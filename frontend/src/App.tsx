import { useEffect, useState } from "react";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { Layout } from "./components/Layout";
import { api } from "./lib/api";
import { useAuth } from "./hooks/useAuth";
import { ReceptionPage } from "./pages/ReceptionPage";
import { RoomsPage } from "./pages/RoomsPage";
import { DiningSpaPage } from "./pages/DiningSpaPage";
import { StatusPage } from "./pages/StatusPage";
import { AdminLoginPage } from "./pages/AdminLoginPage";
import { AdminDashboardPage } from "./pages/AdminDashboardPage";

function AdminRoute() {
  const { token, admin, checking, isAuthenticated, login, logout } = useAuth();
  if (checking) {
    return (
      <div className="mx-auto max-w-[1360px] px-6 py-20 text-center text-[14px] text-ink-muted">
        Verifying staff session...
      </div>
    );
  }
  if (!isAuthenticated || !token || !admin) {
    return <AdminLoginPage onLogin={login} />;
  }
  return <AdminDashboardPage token={token} admin={admin} onLogout={logout} />;
}

export default function App() {
  const [demoNotice, setDemoNotice] = useState<string | undefined>(undefined);

  useEffect(() => {
    api
      .getHotelProfile()
      .then((profile) => setDemoNotice(profile.demo_notice))
      .catch(() => setDemoNotice(undefined));
  }, []);

  return (
    <BrowserRouter>
      <Layout demoNotice={demoNotice}>
        <Routes>
          <Route path="/" element={<ReceptionPage />} />
          <Route path="/rooms" element={<RoomsPage />} />
          <Route path="/dining" element={<DiningSpaPage />} />
          <Route path="/status" element={<StatusPage />} />
          <Route path="/admin" element={<AdminRoute />} />
        </Routes>
      </Layout>
    </BrowserRouter>
  );
}
