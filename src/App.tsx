/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState } from 'react';
import Sidebar from './components/Sidebar';
import FinancialAnalysis from './components/FinancialAnalysis';

export default function App() {
  const [activeTab, setActiveTab] = useState('financial');

  return (
    <div className="flex h-screen bg-slate-50 text-slate-900 font-sans overflow-hidden">
      <Sidebar activeTab={activeTab} setActiveTab={setActiveTab} />
      <main className="flex-1 overflow-y-auto p-8 lg:p-12">
        {activeTab === 'financial' && <FinancialAnalysis />}
        {activeTab === 'macro' && (
          <div className="flex flex-col items-center justify-center h-full text-center">
            <div className="w-24 h-24 bg-indigo-50 rounded-full flex items-center justify-center mb-6">
              <span className="text-4xl">🌍</span>
            </div>
            <h2 className="text-2xl font-bold text-slate-900 mb-2">Phân tích Vĩ mô</h2>
            <p className="text-slate-500 max-w-md">Tính năng đang được phát triển. Sắp tới bạn có thể phân tích các chỉ số kinh tế vĩ mô như GDP, lạm phát, lãi suất tại đây.</p>
          </div>
        )}
        {activeTab === 'industry' && (
          <div className="flex flex-col items-center justify-center h-full text-center">
            <div className="w-24 h-24 bg-indigo-50 rounded-full flex items-center justify-center mb-6">
              <span className="text-4xl">🏭</span>
            </div>
            <h2 className="text-2xl font-bold text-slate-900 mb-2">Phân tích Ngành</h2>
            <p className="text-slate-500 max-w-md">Tính năng đang được phát triển. Sắp tới bạn có thể đánh giá chu kỳ ngành, rào cản gia nhập và lợi thế cạnh tranh tại đây.</p>
          </div>
        )}
        {activeTab === 'valuation' && (
          <div className="flex flex-col items-center justify-center h-full text-center">
            <div className="w-24 h-24 bg-indigo-50 rounded-full flex items-center justify-center mb-6">
              <span className="text-4xl">⚖️</span>
            </div>
            <h2 className="text-2xl font-bold text-slate-900 mb-2">Định giá Doanh nghiệp</h2>
            <p className="text-slate-500 max-w-md">Tính năng đang được phát triển. Sắp tới bạn có thể sử dụng các mô hình định giá như DCF, P/E, P/B tại đây.</p>
          </div>
        )}
      </main>
    </div>
  );
}
