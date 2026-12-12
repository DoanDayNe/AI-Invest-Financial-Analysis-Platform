import { BarChart3 } from 'lucide-react';

// Narrow navigation rail. Only modules that work are listed (owner decision 2026-12-12).
const navItems = [{ id: 'financial', label: 'Phân tích Báo cáo Tài chính', icon: BarChart3 }];

export default function Sidebar({ activeTab = 'financial', setActiveTab }: { activeTab?: string; setActiveTab?: (id: string) => void }) {
  return (
    <nav aria-label="Điều hướng chính" className="w-16 shrink-0 bg-brand-800 flex flex-col items-center gap-2 py-4">
      <span aria-hidden="true" className="w-9 h-9 rounded-lg bg-white text-brand-800 flex items-center justify-center text-sm font-bold">AI</span>
      <div className="mt-3 flex flex-col gap-1">
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              title={item.label}
              aria-label={item.label}
              aria-current={isActive ? 'page' : undefined}
              onClick={() => setActiveTab?.(item.id)}
              className={`w-11 h-11 rounded-lg flex items-center justify-center transition-colors ${isActive ? 'bg-brand-600 text-white' : 'text-brand-200 hover:bg-brand-700 hover:text-white'}`}
            >
              <Icon className="w-5 h-5" />
            </button>
          );
        })}
      </div>
    </nav>
  );
}
