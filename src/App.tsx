import { BrowserRouter, Routes, Route, NavLink, Link } from 'react-router-dom';
import { Toaster } from '@/components/ui/sonner';
import { Button } from '@/components/ui/button';
import ImportPage from './pages/ImportPage';
import TransactionsPage from './pages/TransactionsPage';
import DashboardPage from './pages/DashboardPage';
import ReviewPage from './pages/ReviewPage';
import CockpitPage from './pages/CockpitPage';
import GoalsPage from './pages/GoalsPage';
import MonthlyClosePage from './pages/MonthlyClosePage';

function NavBar() {
  const linkClass = ({ isActive }: { isActive: boolean }) =>
    `px-3 py-1.5 text-sm font-medium rounded-lg transition-all duration-150 ${
      isActive
        ? 'bg-brand-accent/15 text-brand-accent'
        : 'text-muted-foreground hover:text-foreground'
    }`;

  return (
    <nav className="border-b border-border/50 bg-background/80 backdrop-blur-sm sticky top-0 z-50">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 flex items-center h-12 gap-0.5 overflow-x-auto">
        <span className="text-lg font-black tracking-tighter mr-6 text-brand-accent">Lumina.</span>
        <NavLink to="/" end className={linkClass}>Cockpit</NavLink>
        <NavLink to="/analyse" className={linkClass}>Analyse</NavLink>
        <NavLink to="/transactions" className={linkClass}>Transacties</NavLink>
        <NavLink to="/goals" className={linkClass}>Doelen</NavLink>
        <Button asChild variant="secondary" size="sm" className="ml-auto">
          <Link to="/import">Bunq syncen</Link>
        </Button>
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
            <Route path="/" element={<CockpitPage />} />
            <Route path="/analyse" element={<DashboardPage />} />
            <Route path="/transactions" element={<TransactionsPage />} />
            <Route path="/review" element={<ReviewPage />} />
            <Route path="/import" element={<ImportPage />} />
            <Route path="/goals" element={<GoalsPage />} />
            <Route path="/close" element={<MonthlyClosePage />} />
          </Routes>
        </main>
      </div>
      <Toaster />
    </BrowserRouter>
  );
}
