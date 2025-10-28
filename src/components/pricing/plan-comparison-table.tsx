import React from 'react';
import { Check } from 'lucide-react';

export function PlanComparisonTable() {
  return (
    <div className="w-full max-w-7xl mx-auto">
      <div className="text-center mb-12">
        <h2 className="text-3xl lg:text-4xl font-black text-black mb-4">
          All features
        </h2>
        <p className="text-lg text-palette-navy/70">
          See what&apos;s included in each plan
        </p>
      </div>

      {/* Desktop View */}
      <div className="hidden md:block bg-white border border-gray-300 rounded-lg shadow-lg overflow-x-auto">
        <table className="w-full border-collapse">
          <thead>
            <tr className="border-b-2 border-gray-200">
              <th className="text-left py-4 px-4 font-semibold text-palette-navy"></th>
              <th className="text-center py-4 px-4 font-semibold text-palette-navy">Creator</th>
              <th className="text-center py-4 px-4 font-semibold text-palette-navy">Brand</th>
              <th className="text-center py-4 px-4 font-semibold text-palette-navy bg-palette-blue/5">Business</th>
              <th className="text-center py-4 px-4 font-semibold text-palette-navy">Agency</th>
            </tr>
          </thead>
          <tbody>
            <tr className="border-b border-gray-200">
              <td colSpan={5} className="py-3 px-4 font-bold text-palette-navy bg-gray-50">Social accounts</td>
            </tr>
            <tr className="border-b border-gray-100">
              <td className="py-3 px-4 text-gray-600">Allowed social accounts</td>
              <td className="text-center py-3 px-4">4</td>
              <td className="text-center py-3 px-4">10</td>
              <td className="text-center py-3 px-4 bg-palette-blue/5">100</td>
              <td className="text-center py-3 px-4">500</td>
            </tr>
            <tr className="border-b border-gray-100">
              <td className="py-3 px-4 text-gray-600">Social platforms</td>
              <td className="text-center py-3 px-4">All</td>
              <td className="text-center py-3 px-4">All</td>
              <td className="text-center py-3 px-4 bg-palette-blue/5">All</td>
              <td className="text-center py-3 px-4">All</td>
            </tr>
            <tr className="border-b border-gray-200">
              <td colSpan={5} className="py-3 px-4 font-bold text-palette-navy bg-gray-50">Scheduling</td>
            </tr>
            <tr className="border-b border-gray-100">
              <td className="py-3 px-4 text-gray-600">Schedule into the future</td>
              <td className="text-center py-3 px-4">14 days</td>
              <td className="text-center py-3 px-4">60 days</td>
              <td className="text-center py-3 px-4 bg-palette-blue/5">Unlimited</td>
              <td className="text-center py-3 px-4">Unlimited</td>
            </tr>
            <tr className="border-b border-gray-100">
              <td className="py-3 px-4 text-gray-600">Scheduled posts</td>
              <td className="text-center py-3 px-4">30</td>
              <td className="text-center py-3 px-4">500</td>
              <td className="text-center py-3 px-4 bg-palette-blue/5">Unlimited</td>
              <td className="text-center py-3 px-4">Unlimited</td>
            </tr>
            <tr className="border-b border-gray-200">
              <td colSpan={5} className="py-3 px-4 font-bold text-palette-navy bg-gray-50">AI</td>
            </tr>
            <tr className="border-b border-gray-100">
              <td className="py-3 px-4 text-gray-600">AI Writing Assistant</td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-blue mx-auto" /></td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-blue mx-auto" /></td>
              <td className="text-center py-3 px-4 bg-palette-blue/5"><Check className="w-5 h-5 text-palette-blue mx-auto" /></td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-blue mx-auto" /></td>
            </tr>
            <tr className="border-b border-gray-100">
              <td className="py-3 px-4 text-gray-600">AI credits</td>
              <td className="text-center py-3 px-4">2,500</td>
              <td className="text-center py-3 px-4">10,000</td>
              <td className="text-center py-3 px-4 bg-palette-blue/5">50,000</td>
              <td className="text-center py-3 px-4">100,000</td>
            </tr>
            <tr className="border-b border-gray-200">
              <td colSpan={5} className="py-3 px-4 font-bold text-palette-navy bg-gray-50">Collaboration</td>
            </tr>
            <tr className="border-b border-gray-100">
              <td className="py-3 px-4 text-gray-600">Workspaces</td>
              <td className="text-center py-3 px-4">1</td>
              <td className="text-center py-3 px-4">5</td>
              <td className="text-center py-3 px-4 bg-palette-blue/5">50</td>
              <td className="text-center py-3 px-4">100</td>
            </tr>
            <tr className="border-b border-gray-100">
              <td className="py-3 px-4 text-gray-600">Team members</td>
              <td className="text-center py-3 px-4">—</td>
              <td className="text-center py-3 px-4">5 / workspace</td>
              <td className="text-center py-3 px-4 bg-palette-blue/5">20 / workspace</td>
              <td className="text-center py-3 px-4">20 / workspace</td>
            </tr>
            <tr className="border-b border-gray-200">
              <td colSpan={5} className="py-3 px-4 font-bold text-palette-navy bg-gray-50">Advanced</td>
            </tr>
            <tr className="border-b border-gray-100">
              <td className="py-3 px-4 text-gray-600">White Label</td>
              <td className="text-center py-3 px-4">—</td>
              <td className="text-center py-3 px-4">—</td>
              <td className="text-center py-3 px-4 bg-palette-blue/5">—</td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-blue mx-auto" /></td>
            </tr>
            <tr className="border-b border-gray-200">
              <td colSpan={5} className="py-3 px-4 font-bold text-palette-navy bg-gray-50">Support</td>
            </tr>
            <tr className="border-b border-gray-100">
              <td className="py-3 px-4 text-gray-600">Priority</td>
              <td className="text-center py-3 px-4 text-gray-500">Medium</td>
              <td className="text-center py-3 px-4 text-gray-500">High</td>
              <td className="text-center py-3 px-4 bg-palette-blue/5 text-gray-700">Highest</td>
              <td className="text-center py-3 px-4 text-gray-700">Highest</td>
            </tr>
          </tbody>
        </table>
      </div>

      {/* Mobile View - Scrollable Table */}
      <div className="md:hidden bg-white border border-gray-300 rounded-lg shadow-lg overflow-x-auto">
        <table className="w-full border-collapse">
          <thead>
            <tr className="border-b-2 border-gray-200">
              <th className="text-left py-3 px-3 font-semibold text-palette-navy text-sm sticky left-0 bg-white z-10"></th>
              <th className="text-center py-3 px-3 font-semibold text-palette-navy text-sm min-w-[80px]">Creator</th>
              <th className="text-center py-3 px-3 font-semibold text-palette-navy text-sm min-w-[80px]">Brand</th>
              <th className="text-center py-3 px-3 font-semibold text-palette-navy text-sm min-w-[80px] bg-palette-blue/5">Business</th>
              <th className="text-center py-3 px-3 font-semibold text-palette-navy text-sm min-w-[80px]">Agency</th>
            </tr>
          </thead>
          <tbody className="text-sm">
            <tr className="border-b border-gray-200">
              <td colSpan={5} className="py-2 px-3 font-bold text-palette-navy bg-gray-50 text-xs">Social accounts</td>
            </tr>
            <tr className="border-b border-gray-100">
              <td className="py-2 px-3 text-gray-600 text-xs sticky left-0 bg-white">Allowed social accounts</td>
              <td className="text-center py-2 px-3 text-xs">4</td>
              <td className="text-center py-2 px-3 text-xs">10</td>
              <td className="text-center py-2 px-3 bg-palette-blue/5 text-xs">100</td>
              <td className="text-center py-2 px-3 text-xs">500</td>
            </tr>
            <tr className="border-b border-gray-100">
              <td className="py-2 px-3 text-gray-600 text-xs sticky left-0 bg-white">Social platforms</td>
              <td className="text-center py-2 px-3 text-xs">All</td>
              <td className="text-center py-2 px-3 text-xs">All</td>
              <td className="text-center py-2 px-3 bg-palette-blue/5 text-xs">All</td>
              <td className="text-center py-2 px-3 text-xs">All</td>
            </tr>
            <tr className="border-b border-gray-200">
              <td colSpan={5} className="py-2 px-3 font-bold text-palette-navy bg-gray-50 text-xs">Scheduling</td>
            </tr>
            <tr className="border-b border-gray-100">
              <td className="py-2 px-3 text-gray-600 text-xs sticky left-0 bg-white">Schedule into future</td>
              <td className="text-center py-2 px-3 text-xs">14d</td>
              <td className="text-center py-2 px-3 text-xs">60d</td>
              <td className="text-center py-2 px-3 bg-palette-blue/5 text-xs">∞</td>
              <td className="text-center py-2 px-3 text-xs">∞</td>
            </tr>
            <tr className="border-b border-gray-100">
              <td className="py-2 px-3 text-gray-600 text-xs sticky left-0 bg-white">Scheduled posts</td>
              <td className="text-center py-2 px-3 text-xs">30</td>
              <td className="text-center py-2 px-3 text-xs">500</td>
              <td className="text-center py-2 px-3 bg-palette-blue/5 text-xs">∞</td>
              <td className="text-center py-2 px-3 text-xs">∞</td>
            </tr>
            <tr className="border-b border-gray-200">
              <td colSpan={5} className="py-2 px-3 font-bold text-palette-navy bg-gray-50 text-xs">AI</td>
            </tr>
            <tr className="border-b border-gray-100">
              <td className="py-2 px-3 text-gray-600 text-xs sticky left-0 bg-white">AI Writing Assistant</td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-blue mx-auto" /></td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-blue mx-auto" /></td>
              <td className="text-center py-2 px-3 bg-palette-blue/5"><Check className="w-4 h-4 text-palette-blue mx-auto" /></td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-blue mx-auto" /></td>
            </tr>
            <tr className="border-b border-gray-100">
              <td className="py-2 px-3 text-gray-600 text-xs sticky left-0 bg-white">AI credits</td>
              <td className="text-center py-2 px-3 text-xs">2.5K</td>
              <td className="text-center py-2 px-3 text-xs">10K</td>
              <td className="text-center py-2 px-3 bg-palette-blue/5 text-xs">50K</td>
              <td className="text-center py-2 px-3 text-xs">100K</td>
            </tr>
            <tr className="border-b border-gray-200">
              <td colSpan={5} className="py-2 px-3 font-bold text-palette-navy bg-gray-50 text-xs">Collaboration</td>
            </tr>
            <tr className="border-b border-gray-100">
              <td className="py-2 px-3 text-gray-600 text-xs sticky left-0 bg-white">Workspaces</td>
              <td className="text-center py-2 px-3 text-xs">—</td>
              <td className="text-center py-2 px-3 text-xs">5</td>
              <td className="text-center py-2 px-3 bg-palette-blue/5 text-xs">50</td>
              <td className="text-center py-2 px-3 text-xs">100</td>
            </tr>
            <tr className="border-b border-gray-100">
              <td className="py-2 px-3 text-gray-600 text-xs sticky left-0 bg-white">Team members</td>
              <td className="text-center py-2 px-3 text-xs">—</td>
              <td className="text-center py-2 px-3 text-xs">5/ws</td>
              <td className="text-center py-2 px-3 bg-palette-blue/5 text-xs">20/ws</td>
              <td className="text-center py-2 px-3 text-xs">20/ws</td>
            </tr>
            <tr className="border-b border-gray-200">
              <td colSpan={5} className="py-2 px-3 font-bold text-palette-navy bg-gray-50 text-xs">Advanced</td>
            </tr>
            <tr className="border-b border-gray-100">
              <td className="py-2 px-3 text-gray-600 text-xs sticky left-0 bg-white">White Label</td>
              <td className="text-center py-2 px-3 text-xs">—</td>
              <td className="text-center py-2 px-3 text-xs">—</td>
              <td className="text-center py-2 px-3 bg-palette-blue/5 text-xs">—</td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-blue mx-auto" /></td>
            </tr>
            <tr className="border-b border-gray-200">
              <td colSpan={5} className="py-2 px-3 font-bold text-palette-navy bg-gray-50 text-xs">Support</td>
            </tr>
            <tr className="border-b border-gray-100">
              <td className="py-2 px-3 text-gray-600 text-xs sticky left-0 bg-white">Priority</td>
              <td className="text-center py-2 px-3 text-gray-500 text-xs">Medium</td>
              <td className="text-center py-2 px-3 text-gray-500 text-xs">High</td>
              <td className="text-center py-2 px-3 bg-palette-blue/5 text-gray-700 text-xs">Highest</td>
              <td className="text-center py-2 px-3 text-gray-700 text-xs">Highest</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}

