import React from 'react';
import { Check, Info } from 'lucide-react';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";

export function PlanComparisonTable() {
  return (
    <TooltipProvider>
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
              <th className="text-center py-4 px-4 font-semibold text-palette-navy">Starter</th>
              <th className="text-center py-4 px-4 font-semibold text-palette-navy">Growth</th>
              <th className="text-center py-4 px-4 font-semibold text-palette-navy bg-palette-blue/5">Business</th>
              <th className="text-center py-4 px-4 font-semibold text-palette-navy">Agency</th>
            </tr>
          </thead>
          <tbody>
            <tr className="border-b border-gray-200">
              <td colSpan={5} className="py-3 px-4 font-bold text-palette-navy bg-gray-50">Social accounts</td>
            </tr>
            <tr className="border-b border-gray-100 hover:bg-gray-50 transition-colors">
              <td className="py-3 px-4 text-gray-600">Allowed social accounts</td>
              <td className="text-center py-3 px-4">5</td>
              <td className="text-center py-3 px-4">15</td>
              <td className="text-center py-3 px-4 bg-palette-blue/5">100</td>
              <td className="text-center py-3 px-4">500</td>
            </tr>
            <tr className="border-b border-gray-100 hover:bg-gray-50 transition-colors">
              <td className="py-3 px-4 text-gray-600">Social platforms</td>
              <td className="text-center py-3 px-4">All</td>
              <td className="text-center py-3 px-4">All</td>
              <td className="text-center py-3 px-4 bg-palette-blue/5">All</td>
              <td className="text-center py-3 px-4">All</td>
            </tr>
            <tr className="border-b border-gray-200">
              <td colSpan={5} className="py-3 px-4 font-bold text-palette-navy bg-gray-50">Content</td>
            </tr>
            <tr className="border-b border-gray-100 hover:bg-gray-50 transition-colors">
              <td className="py-3 px-4 text-gray-600">Scheduled posts</td>
              <td className="text-center py-3 px-4">50</td>
              <td className="text-center py-3 px-4">300</td>
              <td className="text-center py-3 px-4 bg-palette-blue/5">Unlimited</td>
              <td className="text-center py-3 px-4">Unlimited</td>
            </tr>
            <tr className="border-b border-gray-100 hover:bg-gray-50 transition-colors">
              <td className="py-3 px-4 text-gray-600">Campaign generation</td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-blue mx-auto" /></td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-blue mx-auto" /></td>
              <td className="text-center py-3 px-4 bg-palette-blue/5"><Check className="w-5 h-5 text-palette-blue mx-auto" /></td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-blue mx-auto" /></td>
            </tr>
            <tr className="border-b border-gray-100 hover:bg-gray-50 transition-colors">
              <td className="py-3 px-4 text-gray-600">Calendar view</td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-blue mx-auto" /></td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-blue mx-auto" /></td>
              <td className="text-center py-3 px-4 bg-palette-blue/5"><Check className="w-5 h-5 text-palette-blue mx-auto" /></td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-blue mx-auto" /></td>
            </tr>
            <tr className="border-b border-gray-100 hover:bg-gray-50 transition-colors">
              <td className="py-3 px-4 text-gray-600">Media upload (images & videos)</td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-blue mx-auto" /></td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-blue mx-auto" /></td>
              <td className="text-center py-3 px-4 bg-palette-blue/5"><Check className="w-5 h-5 text-palette-blue mx-auto" /></td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-blue mx-auto" /></td>
            </tr>
            <tr className="border-b border-gray-100 hover:bg-gray-50 transition-colors">
              <td className="py-3 px-4 text-gray-600">Draft posts</td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-blue mx-auto" /></td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-blue mx-auto" /></td>
              <td className="text-center py-3 px-4 bg-palette-blue/5"><Check className="w-5 h-5 text-palette-blue mx-auto" /></td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-blue mx-auto" /></td>
            </tr>
            <tr className="border-b border-gray-200">
              <td colSpan={5} className="py-3 px-4 font-bold text-palette-navy bg-gray-50">AI</td>
            </tr>
            <tr className="border-b border-gray-100 hover:bg-gray-50 transition-colors">
              <td className="py-3 px-4 text-gray-600">AI post generation</td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-blue mx-auto" /></td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-blue mx-auto" /></td>
              <td className="text-center py-3 px-4 bg-palette-blue/5"><Check className="w-5 h-5 text-palette-blue mx-auto" /></td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-blue mx-auto" /></td>
            </tr>
            <tr className="border-b border-gray-100 hover:bg-gray-50 transition-colors">
              <td className="py-3 px-4 text-gray-600">Auto-generate campaign posts</td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-blue mx-auto" /></td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-blue mx-auto" /></td>
              <td className="text-center py-3 px-4 bg-palette-blue/5"><Check className="w-5 h-5 text-palette-blue mx-auto" /></td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-blue mx-auto" /></td>
            </tr>
            <tr className="border-b border-gray-100 hover:bg-gray-50 transition-colors">
              <td className="py-3 px-4 text-gray-600">Brand profile integration</td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-blue mx-auto" /></td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-blue mx-auto" /></td>
              <td className="text-center py-3 px-4 bg-palette-blue/5"><Check className="w-5 h-5 text-palette-blue mx-auto" /></td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-blue mx-auto" /></td>
            </tr>
            <tr className="border-b border-gray-100 hover:bg-gray-50 transition-colors">
              <td className="py-3 px-4 text-gray-600 flex items-center gap-2">
                AI credits per month
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Info className="w-4 h-4 text-palette-navy/50 cursor-help" />
                  </TooltipTrigger>
                  <TooltipContent className="max-w-xs">
                    <p>1 AI credit ≈ 1 AI-generated post. Credits are based on actual token usage from our AI model.</p>
                  </TooltipContent>
                </Tooltip>
              </td>
              <td className="text-center py-3 px-4">200</td>
              <td className="text-center py-3 px-4">600</td>
              <td className="text-center py-3 px-4 bg-palette-blue/5">3,000</td>
              <td className="text-center py-3 px-4">8,000</td>
            </tr>
            <tr className="border-b border-gray-200">
              <td colSpan={5} className="py-3 px-4 font-bold text-palette-navy bg-gray-50">Collaboration</td>
            </tr>
            <tr className="border-b border-gray-100 hover:bg-gray-50 transition-colors">
              <td className="py-3 px-4 text-gray-600">Workspaces</td>
              <td className="text-center py-3 px-4">1</td>
              <td className="text-center py-3 px-4">5</td>
              <td className="text-center py-3 px-4 bg-palette-blue/5">50</td>
              <td className="text-center py-3 px-4">100</td>
            </tr>
            <tr className="border-b border-gray-100 hover:bg-gray-50 transition-colors">
              <td className="py-3 px-4 text-gray-600">Team members</td>
              <td className="text-center py-3 px-4">—</td>
              <td className="text-center py-3 px-4">5 / workspace</td>
              <td className="text-center py-3 px-4 bg-palette-blue/5">15 / workspace</td>
              <td className="text-center py-3 px-4">30 / workspace</td>
            </tr>
            <tr className="border-b border-gray-200">
              <td colSpan={5} className="py-3 px-4 font-bold text-palette-navy bg-gray-50">Support</td>
            </tr>
            <tr className="border-b border-gray-100 hover:bg-gray-50 transition-colors">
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
              <th className="text-center py-3 px-3 font-semibold text-palette-navy text-sm min-w-[80px]">Starter</th>
              <th className="text-center py-3 px-3 font-semibold text-palette-navy text-sm min-w-[80px]">Growth</th>
              <th className="text-center py-3 px-3 font-semibold text-palette-navy text-sm min-w-[80px] bg-palette-blue/5">Business</th>
              <th className="text-center py-3 px-3 font-semibold text-palette-navy text-sm min-w-[80px]">Agency</th>
            </tr>
          </thead>
          <tbody className="text-sm">
            <tr className="border-b border-gray-200">
              <td colSpan={5} className="py-2 px-3 font-bold text-palette-navy bg-gray-50 text-xs">Social accounts</td>
            </tr>
            <tr className="border-b border-gray-100 hover:bg-gray-50 transition-colors">
              <td className="py-2 px-3 text-gray-600 text-xs sticky left-0 bg-white">Allowed social accounts</td>
              <td className="text-center py-2 px-3 text-xs">5</td>
              <td className="text-center py-2 px-3 text-xs">15</td>
              <td className="text-center py-2 px-3 bg-palette-blue/5 text-xs">100</td>
              <td className="text-center py-2 px-3 text-xs">500</td>
            </tr>
            <tr className="border-b border-gray-100 hover:bg-gray-50 transition-colors">
              <td className="py-2 px-3 text-gray-600 text-xs sticky left-0 bg-white">Social platforms</td>
              <td className="text-center py-2 px-3 text-xs">All</td>
              <td className="text-center py-2 px-3 text-xs">All</td>
              <td className="text-center py-2 px-3 bg-palette-blue/5 text-xs">All</td>
              <td className="text-center py-2 px-3 text-xs">All</td>
            </tr>
            <tr className="border-b border-gray-200">
              <td colSpan={5} className="py-2 px-3 font-bold text-palette-navy bg-gray-50 text-xs">Content</td>
            </tr>
            <tr className="border-b border-gray-100 hover:bg-gray-50 transition-colors">
              <td className="py-2 px-3 text-gray-600 text-xs sticky left-0 bg-white">Scheduled posts</td>
              <td className="text-center py-2 px-3 text-xs">50</td>
              <td className="text-center py-2 px-3 text-xs">300</td>
              <td className="text-center py-2 px-3 bg-palette-blue/5 text-xs">∞</td>
              <td className="text-center py-2 px-3 text-xs">∞</td>
            </tr>
            <tr className="border-b border-gray-100 hover:bg-gray-50 transition-colors">
              <td className="py-2 px-3 text-gray-600 text-xs sticky left-0 bg-white">Campaign generation</td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-blue mx-auto" /></td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-blue mx-auto" /></td>
              <td className="text-center py-2 px-3 bg-palette-blue/5"><Check className="w-4 h-4 text-palette-blue mx-auto" /></td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-blue mx-auto" /></td>
            </tr>
            <tr className="border-b border-gray-100 hover:bg-gray-50 transition-colors">
              <td className="py-2 px-3 text-gray-600 text-xs sticky left-0 bg-white">Calendar view</td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-blue mx-auto" /></td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-blue mx-auto" /></td>
              <td className="text-center py-2 px-3 bg-palette-blue/5"><Check className="w-4 h-4 text-palette-blue mx-auto" /></td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-blue mx-auto" /></td>
            </tr>
            <tr className="border-b border-gray-100 hover:bg-gray-50 transition-colors">
              <td className="py-2 px-3 text-gray-600 text-xs sticky left-0 bg-white">Media upload</td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-blue mx-auto" /></td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-blue mx-auto" /></td>
              <td className="text-center py-2 px-3 bg-palette-blue/5"><Check className="w-4 h-4 text-palette-blue mx-auto" /></td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-blue mx-auto" /></td>
            </tr>
            <tr className="border-b border-gray-100 hover:bg-gray-50 transition-colors">
              <td className="py-2 px-3 text-gray-600 text-xs sticky left-0 bg-white">Draft posts</td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-blue mx-auto" /></td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-blue mx-auto" /></td>
              <td className="text-center py-2 px-3 bg-palette-blue/5"><Check className="w-4 h-4 text-palette-blue mx-auto" /></td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-blue mx-auto" /></td>
            </tr>
            <tr className="border-b border-gray-200">
              <td colSpan={5} className="py-2 px-3 font-bold text-palette-navy bg-gray-50 text-xs">AI</td>
            </tr>
            <tr className="border-b border-gray-100 hover:bg-gray-50 transition-colors">
              <td className="py-2 px-3 text-gray-600 text-xs sticky left-0 bg-white">AI post generation</td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-blue mx-auto" /></td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-blue mx-auto" /></td>
              <td className="text-center py-2 px-3 bg-palette-blue/5"><Check className="w-4 h-4 text-palette-blue mx-auto" /></td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-blue mx-auto" /></td>
            </tr>
            <tr className="border-b border-gray-100 hover:bg-gray-50 transition-colors">
              <td className="py-2 px-3 text-gray-600 text-xs sticky left-0 bg-white">Auto campaign posts</td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-blue mx-auto" /></td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-blue mx-auto" /></td>
              <td className="text-center py-2 px-3 bg-palette-blue/5"><Check className="w-4 h-4 text-palette-blue mx-auto" /></td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-blue mx-auto" /></td>
            </tr>
            <tr className="border-b border-gray-100 hover:bg-gray-50 transition-colors">
              <td className="py-2 px-3 text-gray-600 text-xs sticky left-0 bg-white">Brand profile</td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-blue mx-auto" /></td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-blue mx-auto" /></td>
              <td className="text-center py-2 px-3 bg-palette-blue/5"><Check className="w-4 h-4 text-palette-blue mx-auto" /></td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-blue mx-auto" /></td>
            </tr>
            <tr className="border-b border-gray-100 hover:bg-gray-50 transition-colors">
              <td className="py-2 px-3 text-gray-600 text-xs sticky left-0 bg-white">Content variety</td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-blue mx-auto" /></td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-blue mx-auto" /></td>
              <td className="text-center py-2 px-3 bg-palette-blue/5"><Check className="w-4 h-4 text-palette-blue mx-auto" /></td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-blue mx-auto" /></td>
            </tr>
            <tr className="border-b border-gray-100 hover:bg-gray-50 transition-colors">
              <td className="py-2 px-3 text-gray-600 text-xs sticky left-0 bg-white flex items-center gap-1">
                AI credits/mo
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Info className="w-3 h-3 text-palette-navy/50 cursor-help flex-shrink-0" />
                  </TooltipTrigger>
                  <TooltipContent className="max-w-xs text-xs">
                    <p>1 credit ≈ 1 AI post</p>
                  </TooltipContent>
                </Tooltip>
              </td>
              <td className="text-center py-2 px-3 text-xs">200</td>
              <td className="text-center py-2 px-3 text-xs">600</td>
              <td className="text-center py-2 px-3 bg-palette-blue/5 text-xs">3K</td>
              <td className="text-center py-2 px-3 text-xs">8K</td>
            </tr>
            <tr className="border-b border-gray-200">
              <td colSpan={5} className="py-2 px-3 font-bold text-palette-navy bg-gray-50 text-xs">Collaboration</td>
            </tr>
            <tr className="border-b border-gray-100 hover:bg-gray-50 transition-colors">
              <td className="py-2 px-3 text-gray-600 text-xs sticky left-0 bg-white">Workspaces</td>
              <td className="text-center py-2 px-3 text-xs">—</td>
              <td className="text-center py-2 px-3 text-xs">5</td>
              <td className="text-center py-2 px-3 bg-palette-blue/5 text-xs">50</td>
              <td className="text-center py-2 px-3 text-xs">100</td>
            </tr>
            <tr className="border-b border-gray-100 hover:bg-gray-50 transition-colors">
              <td className="py-2 px-3 text-gray-600 text-xs sticky left-0 bg-white">Team members</td>
              <td className="text-center py-2 px-3 text-xs">—</td>
              <td className="text-center py-2 px-3 text-xs">5/ws</td>
              <td className="text-center py-2 px-3 bg-palette-blue/5 text-xs">15/ws</td>
              <td className="text-center py-2 px-3 text-xs">30/ws</td>
            </tr>
            <tr className="border-b border-gray-200">
              <td colSpan={5} className="py-2 px-3 font-bold text-palette-navy bg-gray-50 text-xs">Support</td>
            </tr>
            <tr className="border-b border-gray-100 hover:bg-gray-50 transition-colors">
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
    </TooltipProvider>
  );
}

