import { BrowserRouter, Routes, Route, NavLink } from 'react-router-dom';
import { Toaster } from '@/components/ui/sonner';
import ImportPage from './pages/ImportPage';
import TransactionsPage from './pages/TransactionsPage';
import DashboardPage from './pages/DashboardPage';

function NavBar() {
  const linkClass = ({ isActive }: { isActive: boolean }) =>
    `px-3 py-2 text-sm font-medium rounded-md transition-colors ${
      isActive
        ? 'bg-primary text-primary-foreground'
        : 'text-muted-foreground hover:text-foreground hover:bg-accent'
    }`;

  return (
    <nav className="border-b bg-background">
      <div className="max-w-5xl mx-auto px-6 flex items-center h-14 gap-1">
        <span className="font-semibold mr-6">Finance</span>
        <NavLink to="/" end className={linkClass}>Import</NavLink>
        <NavLink to="/transactions" className={linkClass}>Transacties</NavLink>
        <NavLink to="/dashboard" className={linkClass}>Dashboard</NavLink>
      </div>
    </nav>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <div className="min-h-screen bg-background">
        <NavBar />
        <main className="max-w-5xl mx-auto">
          <Routes>
            <Route path="/" element={<ImportPage />} />
            <Route path="/transactions" element={<TransactionsPage />} />
            <Route path="/dashboard" element={<DashboardPage />} />
          </Routes>
        </main>
      </div>
      <Toaster />
    </BrowserRouter>
  );
}
