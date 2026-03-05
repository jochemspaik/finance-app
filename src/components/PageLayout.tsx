import type { ReactNode } from 'react';

interface PageLayoutProps {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  children: ReactNode;
  maxWidth?: string;
}

export function PageLayout({ title, subtitle, actions, children, maxWidth }: PageLayoutProps) {
  return (
    <div className={`p-4 sm:p-6 pt-6 sm:pt-8 ${maxWidth ?? ''}`}>
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-lg font-semibold tracking-tight">{title}</h1>
          {subtitle && <p className="text-sm text-muted-foreground capitalize">{subtitle}</p>}
        </div>
        {actions}
      </div>
      {children}
    </div>
  );
}
