import { BrowserRouter, Routes, Route, Navigate, NavLink, Link } from 'react-router-dom';
import { Toaster } from '@/components/ui/sonner';
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from '@/components/ui/dropdown-menu';
import ImportPage from './pages/ImportPage';
import TransactionsPage from './pages/TransactionsPage';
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
        <NavLink to="/transactions" className={linkClass}>Transacties</NavLink>

        <div className="ml-auto">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button className="p-2 text-muted-foreground hover:text-foreground transition-colors rounded-lg hover:bg-accent/30">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="1" />
                  <circle cx="19" cy="12" r="1" />
                  <circle cx="5" cy="12" r="1" />
                </svg>
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem asChild>
                <Link to="/goals" className="w-full">Doelen</Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link to="/import" className="w-full">Import / Sync</Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link to="/close" className="w-full">Maandafsluiting</Link>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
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
            <Route path="/analyse" element={<Navigate to="/" replace />} />
            <Route path="/dashboard" element={<Navigate to="/" replace />} />
            <Route path="/transactions" element={<TransactionsPage />} />
            <Route path="/review" element={<Navigate to="/transactions?uncategorized=true" replace />} />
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
