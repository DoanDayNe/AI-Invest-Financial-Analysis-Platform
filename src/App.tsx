/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import Sidebar from './components/Sidebar';
import FinancialAnalysis from './components/FinancialAnalysis';

// Only modules that work are shown. Macro, industry and valuation pages return when they are built.
export default function App() {
  return (
    <div className="flex h-screen bg-slate-50 text-slate-900 font-sans overflow-hidden">
      <Sidebar />
      <main className="flex-1 overflow-y-auto p-8 lg:p-12">
        <FinancialAnalysis />
      </main>
    </div>
  );
}
