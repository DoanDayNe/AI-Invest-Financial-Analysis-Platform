import { BarChart3, Globe, Building2, Calculator } from 'lucide-react';

const navItems = [
  { id: 'macro', label: 'Phân tích Vĩ mô', icon: Globe },
  { id: 'industry', label: 'Phân tích Ngành', icon: Building2 },
  { id: 'financial', label: 'Phân tích Báo cáo Tài chính', icon: BarChart3 },
  { id: 'valuation', label: 'Định giá Doanh nghiệp', icon: Calculator },
];

export default function Sidebar({ activeTab, setActiveTab }: { activeTab: string, setActiveTab: (id: string) => void }) {
  return (
    <div className="w-72 bg-white border-r border-slate-200 flex flex-col shrink-0">
      <div className="p-6 border-b border-slate-200">
        <h1 className="text-2xl font-bold text-indigo-600 flex items-center gap-2">
          <BarChart3 className="w-7 h-7" />
          AI Invest
        </h1>
        <p className="text-xs text-slate-500 mt-1">Trợ lý phân tích tài chính cá nhân</p>
      </div>
      <nav className="flex-1 p-4 space-y-2">
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => setActiveTab(item.id)}
              className={`w-full flex items-center gap-3 px-4 py-3.5 rounded-xl transition-colors text-left ${
                isActive 
                  ? 'bg-indigo-50 text-indigo-700 font-medium' 
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <Icon className={`w-5 h-5 shrink-0 ${isActive ? 'text-indigo-600' : 'text-slate-400'}`} />
              <span className="text-sm">{item.label}</span>
            </button>
          );
        })}
      </nav>
      <div className="p-4 border-t border-slate-200">
        <div className="bg-slate-50 p-4 rounded-xl border border-slate-100">
          <p className="text-xs text-slate-500 leading-relaxed">
            <strong>Lưu ý:</strong> Mọi phân tích chỉ mang tính chất tham khảo. Nhà đầu tư tự chịu trách nhiệm với quyết định của mình.
          </p>
        </div>
      </div>
    </div>
  );
}
