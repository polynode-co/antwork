"use client";

import React from 'react';
import { Check, Info } from 'lucide-react';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useTranslations } from 'next-intl';

export function PlanComparisonTable() {
  const t = useTranslations('landing.pricing.comparison');
  const tStarter = useTranslations('landing.pricing.plans.starter');
  const tGrowth = useTranslations('landing.pricing.plans.growth');
  const tBusiness = useTranslations('landing.pricing.plans.business');
  const tAgency = useTranslations('landing.pricing.plans.agency');
  
  return (
    <TooltipProvider>
    <div className="w-full max-w-7xl mx-auto">
      <div className="text-center mb-12">
        <h2 className="text-3xl lg:text-4xl font-black text-black mb-4">
          {t('title')}
        </h2>
        <p className="text-lg text-palette-navy/70">
          {t('subtitle')}
        </p>
      </div>

      {/* Desktop View */}
      <div className="hidden md:block bg-white border border-gray-300 rounded-lg shadow-lg overflow-x-auto">
        <table className="w-full border-collapse">
          <thead>
            <tr className="border-b-2 border-gray-200">
              <th className="text-left py-4 px-4 font-semibold text-palette-navy"></th>
              <th className="text-center py-4 px-4 font-semibold text-palette-navy">{tStarter('name')}</th>
              <th className="text-center py-4 px-4 font-semibold text-palette-navy">{tGrowth('name')}</th>
              <th className="text-center py-4 px-4 font-semibold text-palette-navy bg-palette-blue/5">{tBusiness('name')}</th>
              <th className="text-center py-4 px-4 font-semibold text-palette-navy">{tAgency('name')}</th>
            </tr>
          </thead>
          <tbody>
            <tr className="border-b border-gray-200">
              <td colSpan={5} className="py-3 px-4 font-bold text-palette-navy bg-gray-50">{t('sections.socialAccounts')}</td>
            </tr>
            <tr className="border-b border-gray-100 hover:bg-gray-50 transition-colors">
              <td className="py-3 px-4 text-gray-600">{t('features.allowedSocialAccounts')}</td>
              <td className="text-center py-3 px-4">5</td>
              <td className="text-center py-3 px-4">15</td>
              <td className="text-center py-3 px-4 bg-palette-blue/5">100</td>
              <td className="text-center py-3 px-4">500</td>
            </tr>
            <tr className="border-b border-gray-100 hover:bg-gray-50 transition-colors">
              <td className="py-3 px-4 text-gray-600">{t('features.socialPlatforms')}</td>
              <td className="text-center py-3 px-4">{t('values.all')}</td>
              <td className="text-center py-3 px-4">{t('values.all')}</td>
              <td className="text-center py-3 px-4 bg-palette-blue/5">{t('values.all')}</td>
              <td className="text-center py-3 px-4">{t('values.all')}</td>
            </tr>
            <tr className="border-b border-gray-200">
              <td colSpan={5} className="py-3 px-4 font-bold text-palette-navy bg-gray-50">{t('sections.content')}</td>
            </tr>
            <tr className="border-b border-gray-100 hover:bg-gray-50 transition-colors">
              <td className="py-3 px-4 text-gray-600">{t('features.scheduledPosts')}</td>
              <td className="text-center py-3 px-4">50</td>
              <td className="text-center py-3 px-4">300</td>
              <td className="text-center py-3 px-4 bg-palette-blue/5">{t('values.unlimited')}</td>
              <td className="text-center py-3 px-4">{t('values.unlimited')}</td>
            </tr>
            <tr className="border-b border-gray-100 hover:bg-gray-50 transition-colors">
              <td className="py-3 px-4 text-gray-600">{t('features.campaignGeneration')}</td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-blue mx-auto" /></td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-blue mx-auto" /></td>
              <td className="text-center py-3 px-4 bg-palette-blue/5"><Check className="w-5 h-5 text-palette-blue mx-auto" /></td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-blue mx-auto" /></td>
            </tr>
            <tr className="border-b border-gray-100 hover:bg-gray-50 transition-colors">
              <td className="py-3 px-4 text-gray-600">{t('features.calendarView')}</td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-blue mx-auto" /></td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-blue mx-auto" /></td>
              <td className="text-center py-3 px-4 bg-palette-blue/5"><Check className="w-5 h-5 text-palette-blue mx-auto" /></td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-blue mx-auto" /></td>
            </tr>
            <tr className="border-b border-gray-100 hover:bg-gray-50 transition-colors">
              <td className="py-3 px-4 text-gray-600">{t('features.mediaUpload')}</td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-blue mx-auto" /></td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-blue mx-auto" /></td>
              <td className="text-center py-3 px-4 bg-palette-blue/5"><Check className="w-5 h-5 text-palette-blue mx-auto" /></td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-blue mx-auto" /></td>
            </tr>
            <tr className="border-b border-gray-100 hover:bg-gray-50 transition-colors">
              <td className="py-3 px-4 text-gray-600">{t('features.draftPosts')}</td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-blue mx-auto" /></td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-blue mx-auto" /></td>
              <td className="text-center py-3 px-4 bg-palette-blue/5"><Check className="w-5 h-5 text-palette-blue mx-auto" /></td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-blue mx-auto" /></td>
            </tr>
            <tr className="border-b border-gray-200">
              <td colSpan={5} className="py-3 px-4 font-bold text-palette-navy bg-gray-50">{t('sections.ai')}</td>
            </tr>
            <tr className="border-b border-gray-100 hover:bg-gray-50 transition-colors">
              <td className="py-3 px-4 text-gray-600">{t('features.aiPostGeneration')}</td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-blue mx-auto" /></td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-blue mx-auto" /></td>
              <td className="text-center py-3 px-4 bg-palette-blue/5"><Check className="w-5 h-5 text-palette-blue mx-auto" /></td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-blue mx-auto" /></td>
            </tr>
            <tr className="border-b border-gray-100 hover:bg-gray-50 transition-colors">
              <td className="py-3 px-4 text-gray-600">{t('features.autoGenerateCampaignPosts')}</td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-blue mx-auto" /></td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-blue mx-auto" /></td>
              <td className="text-center py-3 px-4 bg-palette-blue/5"><Check className="w-5 h-5 text-palette-blue mx-auto" /></td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-blue mx-auto" /></td>
            </tr>
            <tr className="border-b border-gray-100 hover:bg-gray-50 transition-colors">
              <td className="py-3 px-4 text-gray-600">{t('features.brandDnaIntegration')}</td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-blue mx-auto" /></td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-blue mx-auto" /></td>
              <td className="text-center py-3 px-4 bg-palette-blue/5"><Check className="w-5 h-5 text-palette-blue mx-auto" /></td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-blue mx-auto" /></td>
            </tr>
            <tr className="border-b border-gray-100 hover:bg-gray-50 transition-colors">
              <td className="py-3 px-4 text-gray-600 flex items-center gap-2">
                {t('features.aiCreditsPerMonth')}
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Info className="w-4 h-4 text-palette-navy/50 cursor-help" />
                  </TooltipTrigger>
                  <TooltipContent className="max-w-xs">
                    <p>{t('tooltip.aiCredits')}</p>
                  </TooltipContent>
                </Tooltip>
              </td>
              <td className="text-center py-3 px-4">200</td>
              <td className="text-center py-3 px-4">600</td>
              <td className="text-center py-3 px-4 bg-palette-blue/5">3,000</td>
              <td className="text-center py-3 px-4">8,000</td>
            </tr>
            <tr className="border-b border-gray-200">
              <td colSpan={5} className="py-3 px-4 font-bold text-palette-navy bg-gray-50">{t('sections.collaboration')}</td>
            </tr>
            <tr className="border-b border-gray-100 hover:bg-gray-50 transition-colors">
              <td className="py-3 px-4 text-gray-600">{t('features.workspaces')}</td>
              <td className="text-center py-3 px-4">1</td>
              <td className="text-center py-3 px-4">5</td>
              <td className="text-center py-3 px-4 bg-palette-blue/5">50</td>
              <td className="text-center py-3 px-4">100</td>
            </tr>
            <tr className="border-b border-gray-100 hover:bg-gray-50 transition-colors">
              <td className="py-3 px-4 text-gray-600">{t('features.teamMembers')}</td>
              <td className="text-center py-3 px-4">{t('values.dash')}</td>
              <td className="text-center py-3 px-4">5 {t('values.perWorkspace')}</td>
              <td className="text-center py-3 px-4 bg-palette-blue/5">15 {t('values.perWorkspace')}</td>
              <td className="text-center py-3 px-4">30 {t('values.perWorkspace')}</td>
            </tr>
            <tr className="border-b border-gray-200">
              <td colSpan={5} className="py-3 px-4 font-bold text-palette-navy bg-gray-50">{t('sections.support')}</td>
            </tr>
            <tr className="border-b border-gray-100 hover:bg-gray-50 transition-colors">
              <td className="py-3 px-4 text-gray-600">{t('features.priority')}</td>
              <td className="text-center py-3 px-4 text-gray-500">{t('values.medium')}</td>
              <td className="text-center py-3 px-4 text-gray-500">{t('values.high')}</td>
              <td className="text-center py-3 px-4 bg-palette-blue/5 text-gray-700">{t('values.highest')}</td>
              <td className="text-center py-3 px-4 text-gray-700">{t('values.highest')}</td>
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
              <th className="text-center py-3 px-3 font-semibold text-palette-navy text-sm min-w-[80px]">{tStarter('name')}</th>
              <th className="text-center py-3 px-3 font-semibold text-palette-navy text-sm min-w-[80px]">{tGrowth('name')}</th>
              <th className="text-center py-3 px-3 font-semibold text-palette-navy text-sm min-w-[80px] bg-palette-blue/5">{tBusiness('name')}</th>
              <th className="text-center py-3 px-3 font-semibold text-palette-navy text-sm min-w-[80px]">{tAgency('name')}</th>
            </tr>
          </thead>
          <tbody className="text-sm">
            <tr className="border-b border-gray-200">
              <td colSpan={5} className="py-2 px-3 font-bold text-palette-navy bg-gray-50 text-xs">{t('sections.socialAccounts')}</td>
            </tr>
            <tr className="border-b border-gray-100 hover:bg-gray-50 transition-colors">
              <td className="py-2 px-3 text-gray-600 text-xs sticky left-0 bg-white">{t('features.allowedSocialAccounts')}</td>
              <td className="text-center py-2 px-3 text-xs">5</td>
              <td className="text-center py-2 px-3 text-xs">15</td>
              <td className="text-center py-2 px-3 bg-palette-blue/5 text-xs">100</td>
              <td className="text-center py-2 px-3 text-xs">500</td>
            </tr>
            <tr className="border-b border-gray-100 hover:bg-gray-50 transition-colors">
              <td className="py-2 px-3 text-gray-600 text-xs sticky left-0 bg-white">{t('features.socialPlatforms')}</td>
              <td className="text-center py-2 px-3 text-xs">{t('values.all')}</td>
              <td className="text-center py-2 px-3 text-xs">{t('values.all')}</td>
              <td className="text-center py-2 px-3 bg-palette-blue/5 text-xs">{t('values.all')}</td>
              <td className="text-center py-2 px-3 text-xs">{t('values.all')}</td>
            </tr>
            <tr className="border-b border-gray-200">
              <td colSpan={5} className="py-2 px-3 font-bold text-palette-navy bg-gray-50 text-xs">{t('sections.content')}</td>
            </tr>
            <tr className="border-b border-gray-100 hover:bg-gray-50 transition-colors">
              <td className="py-2 px-3 text-gray-600 text-xs sticky left-0 bg-white">{t('features.scheduledPosts')}</td>
              <td className="text-center py-2 px-3 text-xs">50</td>
              <td className="text-center py-2 px-3 text-xs">300</td>
              <td className="text-center py-2 px-3 bg-palette-blue/5 text-xs">{t('values.unlimitedSymbol')}</td>
              <td className="text-center py-2 px-3 text-xs">{t('values.unlimitedSymbol')}</td>
            </tr>
            <tr className="border-b border-gray-100 hover:bg-gray-50 transition-colors">
              <td className="py-2 px-3 text-gray-600 text-xs sticky left-0 bg-white">{t('features.campaignGeneration')}</td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-blue mx-auto" /></td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-blue mx-auto" /></td>
              <td className="text-center py-2 px-3 bg-palette-blue/5"><Check className="w-4 h-4 text-palette-blue mx-auto" /></td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-blue mx-auto" /></td>
            </tr>
            <tr className="border-b border-gray-100 hover:bg-gray-50 transition-colors">
              <td className="py-2 px-3 text-gray-600 text-xs sticky left-0 bg-white">{t('features.calendarView')}</td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-blue mx-auto" /></td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-blue mx-auto" /></td>
              <td className="text-center py-2 px-3 bg-palette-blue/5"><Check className="w-4 h-4 text-palette-blue mx-auto" /></td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-blue mx-auto" /></td>
            </tr>
            <tr className="border-b border-gray-100 hover:bg-gray-50 transition-colors">
              <td className="py-2 px-3 text-gray-600 text-xs sticky left-0 bg-white">{t('features.mediaUploadShort')}</td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-blue mx-auto" /></td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-blue mx-auto" /></td>
              <td className="text-center py-2 px-3 bg-palette-blue/5"><Check className="w-4 h-4 text-palette-blue mx-auto" /></td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-blue mx-auto" /></td>
            </tr>
            <tr className="border-b border-gray-100 hover:bg-gray-50 transition-colors">
              <td className="py-2 px-3 text-gray-600 text-xs sticky left-0 bg-white">{t('features.draftPosts')}</td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-blue mx-auto" /></td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-blue mx-auto" /></td>
              <td className="text-center py-2 px-3 bg-palette-blue/5"><Check className="w-4 h-4 text-palette-blue mx-auto" /></td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-blue mx-auto" /></td>
            </tr>
            <tr className="border-b border-gray-200">
              <td colSpan={5} className="py-2 px-3 font-bold text-palette-navy bg-gray-50 text-xs">{t('sections.ai')}</td>
            </tr>
            <tr className="border-b border-gray-100 hover:bg-gray-50 transition-colors">
              <td className="py-2 px-3 text-gray-600 text-xs sticky left-0 bg-white">{t('features.aiPostGeneration')}</td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-blue mx-auto" /></td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-blue mx-auto" /></td>
              <td className="text-center py-2 px-3 bg-palette-blue/5"><Check className="w-4 h-4 text-palette-blue mx-auto" /></td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-blue mx-auto" /></td>
            </tr>
            <tr className="border-b border-gray-100 hover:bg-gray-50 transition-colors">
              <td className="py-2 px-3 text-gray-600 text-xs sticky left-0 bg-white">{t('features.autoCampaignPosts')}</td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-blue mx-auto" /></td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-blue mx-auto" /></td>
              <td className="text-center py-2 px-3 bg-palette-blue/5"><Check className="w-4 h-4 text-palette-blue mx-auto" /></td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-blue mx-auto" /></td>
            </tr>
            <tr className="border-b border-gray-100 hover:bg-gray-50 transition-colors">
              <td className="py-2 px-3 text-gray-600 text-xs sticky left-0 bg-white">{t('features.brandDna')}</td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-blue mx-auto" /></td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-blue mx-auto" /></td>
              <td className="text-center py-2 px-3 bg-palette-blue/5"><Check className="w-4 h-4 text-palette-blue mx-auto" /></td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-blue mx-auto" /></td>
            </tr>
            <tr className="border-b border-gray-100 hover:bg-gray-50 transition-colors">
              <td className="py-2 px-3 text-gray-600 text-xs sticky left-0 bg-white">{t('features.contentVariety')}</td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-blue mx-auto" /></td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-blue mx-auto" /></td>
              <td className="text-center py-2 px-3 bg-palette-blue/5"><Check className="w-4 h-4 text-palette-blue mx-auto" /></td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-blue mx-auto" /></td>
            </tr>
            <tr className="border-b border-gray-100 hover:bg-gray-50 transition-colors">
              <td className="py-2 px-3 text-gray-600 text-xs sticky left-0 bg-white flex items-center gap-1">
                {t('features.aiCreditsMo')}
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Info className="w-3 h-3 text-palette-navy/50 cursor-help flex-shrink-0" />
                  </TooltipTrigger>
                  <TooltipContent className="max-w-xs text-xs">
                    <p>{t('tooltip.aiCreditsShort')}</p>
                  </TooltipContent>
                </Tooltip>
              </td>
              <td className="text-center py-2 px-3 text-xs">200</td>
              <td className="text-center py-2 px-3 text-xs">600</td>
              <td className="text-center py-2 px-3 bg-palette-blue/5 text-xs">3K</td>
              <td className="text-center py-2 px-3 text-xs">8K</td>
            </tr>
            <tr className="border-b border-gray-200">
              <td colSpan={5} className="py-2 px-3 font-bold text-palette-navy bg-gray-50 text-xs">{t('sections.collaboration')}</td>
            </tr>
            <tr className="border-b border-gray-100 hover:bg-gray-50 transition-colors">
              <td className="py-2 px-3 text-gray-600 text-xs sticky left-0 bg-white">{t('features.workspaces')}</td>
              <td className="text-center py-2 px-3 text-xs">{t('values.dash')}</td>
              <td className="text-center py-2 px-3 text-xs">5</td>
              <td className="text-center py-2 px-3 bg-palette-blue/5 text-xs">50</td>
              <td className="text-center py-2 px-3 text-xs">100</td>
            </tr>
            <tr className="border-b border-gray-100 hover:bg-gray-50 transition-colors">
              <td className="py-2 px-3 text-gray-600 text-xs sticky left-0 bg-white">{t('features.teamMembers')}</td>
              <td className="text-center py-2 px-3 text-xs">{t('values.dash')}</td>
              <td className="text-center py-2 px-3 text-xs">5{t('values.perWorkspaceShort')}</td>
              <td className="text-center py-2 px-3 bg-palette-blue/5 text-xs">15{t('values.perWorkspaceShort')}</td>
              <td className="text-center py-2 px-3 text-xs">30{t('values.perWorkspaceShort')}</td>
            </tr>
            <tr className="border-b border-gray-200">
              <td colSpan={5} className="py-2 px-3 font-bold text-palette-navy bg-gray-50 text-xs">{t('sections.support')}</td>
            </tr>
            <tr className="border-b border-gray-100 hover:bg-gray-50 transition-colors">
              <td className="py-2 px-3 text-gray-600 text-xs sticky left-0 bg-white">{t('features.priority')}</td>
              <td className="text-center py-2 px-3 text-gray-500 text-xs">{t('values.medium')}</td>
              <td className="text-center py-2 px-3 text-gray-500 text-xs">{t('values.high')}</td>
              <td className="text-center py-2 px-3 bg-palette-blue/5 text-gray-700 text-xs">{t('values.highest')}</td>
              <td className="text-center py-2 px-3 text-gray-700 text-xs">{t('values.highest')}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
    </TooltipProvider>
  );
}

