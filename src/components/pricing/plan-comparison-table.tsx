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
        <h2 className="text-3xl lg:text-4xl font-black text-palette-cream mb-4">
          {t('title')}
        </h2>
        <p className="text-lg text-palette-cream/70">
          {t('subtitle')}
        </p>
      </div>

      {/* Desktop View */}
      <div className="hidden md:block bg-palette-dark-lighter border border-palette-cream/10 rounded-lg shadow-lg overflow-x-auto">
        <table className="w-full border-collapse">
          <thead>
            <tr className="border-b-2 border-palette-cream/10">
              <th className="text-left py-4 px-4 font-semibold text-palette-cream"></th>
              <th className="text-center py-4 px-4 font-semibold text-palette-cream">{tStarter('name')}</th>
              <th className="text-center py-4 px-4 font-semibold text-palette-cream">{tGrowth('name')}</th>
              <th className="text-center py-4 px-4 font-semibold text-palette-cream bg-palette-orange/10">{tBusiness('name')}</th>
              <th className="text-center py-4 px-4 font-semibold text-palette-cream">{tAgency('name')}</th>
            </tr>
          </thead>
          <tbody>
            <tr className="border-b border-palette-cream/10">
              <td colSpan={5} className="py-3 px-4 font-bold text-palette-cream bg-palette-dark-lighter/50">{t('sections.socialAccounts')}</td>
            </tr>
            <tr className="border-b border-palette-cream/10 hover:bg-palette-dark-lighter/50 transition-colors">
              <td className="py-3 px-4 text-palette-cream/70">{t('features.allowedSocialAccounts')}</td>
              <td className="text-center py-3 px-4 text-palette-cream">5</td>
              <td className="text-center py-3 px-4 text-palette-cream">20</td>
              <td className="text-center py-3 px-4 bg-palette-orange/10 text-palette-cream">75</td>
              <td className="text-center py-3 px-4 text-palette-cream">250</td>
            </tr>
            <tr className="border-b border-palette-cream/10 hover:bg-palette-dark-lighter/50 transition-colors">
              <td className="py-3 px-4 text-palette-cream/70">{t('features.socialPlatforms')}</td>
              <td className="text-center py-3 px-4 text-palette-cream">{t('values.all')}</td>
              <td className="text-center py-3 px-4 text-palette-cream">{t('values.all')}</td>
              <td className="text-center py-3 px-4 bg-palette-orange/10 text-palette-cream">{t('values.all')}</td>
              <td className="text-center py-3 px-4 text-palette-cream">{t('values.all')}</td>
            </tr>
            <tr className="border-b border-palette-cream/10">
              <td colSpan={5} className="py-3 px-4 font-bold text-palette-cream bg-palette-dark-lighter/50">{t('sections.content')}</td>
            </tr>
            <tr className="border-b border-palette-cream/10 hover:bg-palette-dark-lighter/50 transition-colors">
              <td className="py-3 px-4 text-palette-cream/70">{t('features.scheduledPosts')}</td>
              <td className="text-center py-3 px-4 text-palette-cream">50</td>
              <td className="text-center py-3 px-4 text-palette-cream">500</td>
              <td className="text-center py-3 px-4 bg-palette-orange/10 text-palette-cream">5,000</td>
              <td className="text-center py-3 px-4 text-palette-cream">{t('values.unlimited')}</td>
            </tr>
            <tr className="border-b border-palette-cream/10 hover:bg-palette-dark-lighter/50 transition-colors">
              <td className="py-3 px-4 text-palette-cream/70">{t('features.campaignGeneration')}</td>
              <td className="text-center py-3 px-4 text-palette-cream/50">{t('values.dash')}</td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-orange mx-auto" /></td>
              <td className="text-center py-3 px-4 bg-palette-orange/10"><Check className="w-5 h-5 text-palette-orange mx-auto" /></td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-orange mx-auto" /></td>
            </tr>
            <tr className="border-b border-palette-cream/10 hover:bg-palette-dark-lighter/50 transition-colors">
              <td className="py-3 px-4 text-palette-cream/70">{t('features.calendarView')}</td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-orange mx-auto" /></td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-orange mx-auto" /></td>
              <td className="text-center py-3 px-4 bg-palette-orange/10"><Check className="w-5 h-5 text-palette-orange mx-auto" /></td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-orange mx-auto" /></td>
            </tr>
            <tr className="border-b border-palette-cream/10 hover:bg-palette-dark-lighter/50 transition-colors">
              <td className="py-3 px-4 text-palette-cream/70">{t('features.calendarView')}</td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-orange mx-auto" /></td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-orange mx-auto" /></td>
              <td className="text-center py-3 px-4 bg-palette-orange/10"><Check className="w-5 h-5 text-palette-orange mx-auto" /></td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-orange mx-auto" /></td>
            </tr>
            <tr className="border-b border-palette-cream/10 hover:bg-palette-dark-lighter/50 transition-colors">
              <td className="py-3 px-4 text-palette-cream/70">{t('features.mediaUpload')}</td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-orange mx-auto" /></td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-orange mx-auto" /></td>
              <td className="text-center py-3 px-4 bg-palette-orange/10"><Check className="w-5 h-5 text-palette-orange mx-auto" /></td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-orange mx-auto" /></td>
            </tr>
            <tr className="border-b border-palette-cream/10 hover:bg-palette-dark-lighter/50 transition-colors">
              <td className="py-3 px-4 text-palette-cream/70">{t('features.draftPosts')}</td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-orange mx-auto" /></td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-orange mx-auto" /></td>
              <td className="text-center py-3 px-4 bg-palette-orange/10"><Check className="w-5 h-5 text-palette-orange mx-auto" /></td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-orange mx-auto" /></td>
            </tr>
            <tr className="border-b border-palette-cream/10">
              <td colSpan={5} className="py-3 px-4 font-bold text-palette-cream bg-palette-dark-lighter/50">{t('sections.ai')}</td>
            </tr>
            <tr className="border-b border-palette-cream/10 hover:bg-palette-dark-lighter/50 transition-colors">
              <td className="py-3 px-4 text-palette-cream/70">{t('features.aiPostGeneration')}</td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-orange mx-auto" /></td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-orange mx-auto" /></td>
              <td className="text-center py-3 px-4 bg-palette-orange/10"><Check className="w-5 h-5 text-palette-orange mx-auto" /></td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-orange mx-auto" /></td>
            </tr>
            <tr className="border-b border-palette-cream/10 hover:bg-palette-dark-lighter/50 transition-colors">
              <td className="py-3 px-4 text-palette-cream/70">{t('features.autoGenerateCampaignPosts')}</td>
              <td className="text-center py-3 px-4 text-palette-cream/50">{t('values.dash')}</td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-orange mx-auto" /></td>
              <td className="text-center py-3 px-4 bg-palette-orange/10"><Check className="w-5 h-5 text-palette-orange mx-auto" /></td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-orange mx-auto" /></td>
            </tr>
            <tr className="border-b border-palette-cream/10 hover:bg-palette-dark-lighter/50 transition-colors">
              <td className="py-3 px-4 text-palette-cream/70 flex items-center gap-2">
                {t('features.brandDnaIntegration')}
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Info className="w-4 h-4 text-palette-cream/50 cursor-help" />
                  </TooltipTrigger>
                  <TooltipContent className="max-w-xs bg-palette-dark-lighter border-palette-cream/10 text-palette-cream">
                    <p>Automatically extract and learn your brand identity, voice, and guidelines from your website</p>
                  </TooltipContent>
                </Tooltip>
              </td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-orange mx-auto" /></td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-orange mx-auto" /></td>
              <td className="text-center py-3 px-4 bg-palette-orange/10"><Check className="w-5 h-5 text-palette-orange mx-auto" /></td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-orange mx-auto" /></td>
            </tr>
            <tr className="border-b border-palette-cream/10 hover:bg-palette-dark-lighter/50 transition-colors">
              <td className="py-3 px-4 text-palette-cream/70 flex items-center gap-2">
                {t('features.aiChatAssistant')}
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Info className="w-4 h-4 text-palette-cream/50 cursor-help" />
                  </TooltipTrigger>
                  <TooltipContent className="max-w-xs bg-palette-dark-lighter border-palette-cream/10 text-palette-cream">
                    <p>{t('tooltip.aiChatAssistant')}</p>
                  </TooltipContent>
                </Tooltip>
              </td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-orange mx-auto" /></td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-orange mx-auto" /></td>
              <td className="text-center py-3 px-4 bg-palette-orange/10"><Check className="w-5 h-5 text-palette-orange mx-auto" /></td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-orange mx-auto" /></td>
            </tr>
            <tr className="border-b border-palette-cream/10 hover:bg-palette-dark-lighter/50 transition-colors">
              <td className="py-3 px-4 text-palette-cream/70 flex items-center gap-2">
                {t('features.aiImageGeneration')}
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Info className="w-4 h-4 text-palette-cream/50 cursor-help" />
                  </TooltipTrigger>
                  <TooltipContent className="max-w-xs bg-palette-dark-lighter border-palette-cream/10 text-palette-cream">
                    <p>{t('tooltip.aiImageGeneration')}</p>
                  </TooltipContent>
                </Tooltip>
              </td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-orange mx-auto" /></td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-orange mx-auto" /></td>
              <td className="text-center py-3 px-4 bg-palette-orange/10"><Check className="w-5 h-5 text-palette-orange mx-auto" /></td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-orange mx-auto" /></td>
            </tr>
            <tr className="border-b border-palette-cream/10 hover:bg-palette-dark-lighter/50 transition-colors">
              <td className="py-3 px-4 text-palette-cream/70 flex items-center gap-2">
                {t('features.aiCreditsPerMonth')}
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Info className="w-4 h-4 text-palette-cream/50 cursor-help" />
                  </TooltipTrigger>
                  <TooltipContent className="max-w-xs bg-palette-dark-lighter border-palette-cream/10 text-palette-cream">
                    <p>{t('tooltip.aiCredits')}</p>
                  </TooltipContent>
                </Tooltip>
              </td>
              <td className="text-center py-3 px-4 text-palette-cream">200</td>
              <td className="text-center py-3 px-4 text-palette-cream">800</td>
              <td className="text-center py-3 px-4 bg-palette-orange/10 text-palette-cream">3,000</td>
              <td className="text-center py-3 px-4 text-palette-cream">8,000</td>
            </tr>
            <tr className="border-b border-palette-cream/10 hover:bg-palette-dark-lighter/50 transition-colors">
              <td className="py-3 px-4 text-palette-cream/70 flex items-center gap-2">
                {t('features.aiCreditTopUps')}
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Info className="w-4 h-4 text-palette-cream/50 cursor-help" />
                  </TooltipTrigger>
                  <TooltipContent className="max-w-xs bg-palette-dark-lighter border-palette-cream/10 text-palette-cream">
                    <p>{t('tooltip.aiCreditTopUps')}</p>
                  </TooltipContent>
                </Tooltip>
              </td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-orange mx-auto" /></td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-orange mx-auto" /></td>
              <td className="text-center py-3 px-4 bg-palette-orange/10"><Check className="w-5 h-5 text-palette-orange mx-auto" /></td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-orange mx-auto" /></td>
            </tr>
            <tr className="border-b border-palette-cream/10">
              <td colSpan={5} className="py-3 px-4 font-bold text-palette-cream bg-palette-dark-lighter/50">{t('sections.collaboration')}</td>
            </tr>
            <tr className="border-b border-palette-cream/10 hover:bg-palette-dark-lighter/50 transition-colors">
              <td className="py-3 px-4 text-palette-cream/70">{t('features.workspaces')}</td>
              <td className="text-center py-3 px-4 text-palette-cream">1</td>
              <td className="text-center py-3 px-4 text-palette-cream">5</td>
              <td className="text-center py-3 px-4 bg-palette-orange/10 text-palette-cream">15</td>
              <td className="text-center py-3 px-4 text-palette-cream">50</td>
            </tr>
            <tr className="border-b border-palette-cream/10 hover:bg-palette-dark-lighter/50 transition-colors">
              <td className="py-3 px-4 text-palette-cream/70">{t('features.teamMembers')}</td>
              <td className="text-center py-3 px-4 text-palette-cream">{t('values.dash')}</td>
              <td className="text-center py-3 px-4 text-palette-cream">5 {t('values.perWorkspace')}</td>
              <td className="text-center py-3 px-4 bg-palette-orange/10 text-palette-cream">15 {t('values.perWorkspace')}</td>
              <td className="text-center py-3 px-4 text-palette-cream">30 {t('values.perWorkspace')}</td>
            </tr>
            <tr className="border-b border-palette-cream/10 hover:bg-palette-dark-lighter/50 transition-colors">
              <td className="py-3 px-4 text-palette-cream/70">{t('features.rolesAndPermissions')}</td>
              <td className="text-center py-3 px-4 text-palette-cream/50">{t('values.dash')}</td>
              <td className="text-center py-3 px-4 text-palette-cream/50">{t('values.dash')}</td>
              <td className="text-center py-3 px-4 bg-palette-orange/10 text-palette-cream/50">{t('values.dash')}</td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-orange mx-auto" /></td>
            </tr>
            <tr className="border-b border-palette-cream/10 hover:bg-palette-dark-lighter/50 transition-colors">
              <td className="py-3 px-4 text-palette-cream/70">{t('features.clientApprovals')}</td>
              <td className="text-center py-3 px-4 text-palette-cream/50">{t('values.dash')}</td>
              <td className="text-center py-3 px-4 text-palette-cream/50">{t('values.dash')}</td>
              <td className="text-center py-3 px-4 bg-palette-orange/10 text-palette-cream/50">{t('values.dash')}</td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-orange mx-auto" /></td>
            </tr>
            <tr className="border-b border-palette-cream/10 hover:bg-palette-dark-lighter/50 transition-colors">
              <td className="py-3 px-4 text-palette-cream/70">{t('features.whiteLabel')}</td>
              <td className="text-center py-3 px-4 text-palette-cream/50">{t('values.dash')}</td>
              <td className="text-center py-3 px-4 text-palette-cream/50">{t('values.dash')}</td>
              <td className="text-center py-3 px-4 bg-palette-orange/10 text-palette-cream/50">{t('values.dash')}</td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-orange mx-auto" /></td>
            </tr>
            <tr className="border-b border-palette-cream/10 hover:bg-palette-dark-lighter/50 transition-colors">
              <td className="py-3 px-4 text-palette-cream/70">{t('features.brandedReports')}</td>
              <td className="text-center py-3 px-4 text-palette-cream/50">{t('values.dash')}</td>
              <td className="text-center py-3 px-4 text-palette-cream/50">{t('values.dash')}</td>
              <td className="text-center py-3 px-4 bg-palette-orange/10 text-palette-cream/50">{t('values.dash')}</td>
              <td className="text-center py-3 px-4"><Check className="w-5 h-5 text-palette-orange mx-auto" /></td>
            </tr>
            <tr className="border-b border-palette-cream/10">
              <td colSpan={5} className="py-3 px-4 font-bold text-palette-cream bg-palette-dark-lighter/50">{t('sections.support')}</td>
            </tr>
            <tr className="border-b border-palette-cream/10 hover:bg-palette-dark-lighter/50 transition-colors">
              <td className="py-3 px-4 text-palette-cream/70">{t('features.priority')}</td>
              <td className="text-center py-3 px-4 text-palette-cream/70">{t('values.medium')}</td>
              <td className="text-center py-3 px-4 text-palette-cream/70">{t('values.high')}</td>
              <td className="text-center py-3 px-4 bg-palette-orange/10 text-palette-cream">{t('values.highest')}</td>
              <td className="text-center py-3 px-4 text-palette-cream">{t('values.highest')}</td>
            </tr>
          </tbody>
        </table>
      </div>

      {/* Mobile View - Scrollable Table */}
      <div className="md:hidden bg-palette-dark-lighter border border-palette-cream/10 rounded-lg shadow-lg overflow-x-auto">
        <table className="w-full border-collapse">
          <thead>
            <tr className="border-b-2 border-palette-cream/10">
              <th className="text-left py-3 px-3 font-semibold text-palette-cream text-sm sticky left-0 bg-palette-dark-lighter z-10"></th>
              <th className="text-center py-3 px-3 font-semibold text-palette-cream text-sm min-w-[80px]">{tStarter('name')}</th>
              <th className="text-center py-3 px-3 font-semibold text-palette-cream text-sm min-w-[80px]">{tGrowth('name')}</th>
              <th className="text-center py-3 px-3 font-semibold text-palette-cream text-sm min-w-[80px] bg-palette-orange/10">{tBusiness('name')}</th>
              <th className="text-center py-3 px-3 font-semibold text-palette-cream text-sm min-w-[80px]">{tAgency('name')}</th>
            </tr>
          </thead>
          <tbody className="text-sm">
            <tr className="border-b border-palette-cream/10">
              <td colSpan={5} className="py-2 px-3 font-bold text-palette-cream bg-palette-dark-lighter/50 text-xs">{t('sections.socialAccounts')}</td>
            </tr>
            <tr className="border-b border-palette-cream/10 hover:bg-palette-dark-lighter/50 transition-colors">
              <td className="py-2 px-3 text-palette-cream/70 text-xs sticky left-0 bg-palette-dark-lighter">{t('features.allowedSocialAccounts')}</td>
              <td className="text-center py-2 px-3 text-xs text-palette-cream">5</td>
              <td className="text-center py-2 px-3 text-xs text-palette-cream">20</td>
              <td className="text-center py-2 px-3 bg-palette-orange/10 text-xs text-palette-cream">75</td>
              <td className="text-center py-2 px-3 text-xs text-palette-cream">250</td>
            </tr>
            <tr className="border-b border-palette-cream/10 hover:bg-palette-dark-lighter/50 transition-colors">
              <td className="py-2 px-3 text-palette-cream/70 text-xs sticky left-0 bg-palette-dark-lighter">{t('features.socialPlatforms')}</td>
              <td className="text-center py-2 px-3 text-xs text-palette-cream">{t('values.all')}</td>
              <td className="text-center py-2 px-3 text-xs text-palette-cream">{t('values.all')}</td>
              <td className="text-center py-2 px-3 bg-palette-orange/10 text-xs text-palette-cream">{t('values.all')}</td>
              <td className="text-center py-2 px-3 text-xs text-palette-cream">{t('values.all')}</td>
            </tr>
            <tr className="border-b border-palette-cream/10">
              <td colSpan={5} className="py-2 px-3 font-bold text-palette-cream bg-palette-dark-lighter/50 text-xs">{t('sections.content')}</td>
            </tr>
            <tr className="border-b border-palette-cream/10 hover:bg-palette-dark-lighter/50 transition-colors">
              <td className="py-2 px-3 text-palette-cream/70 text-xs sticky left-0 bg-palette-dark-lighter">{t('features.scheduledPosts')}</td>
              <td className="text-center py-2 px-3 text-xs text-palette-cream">50</td>
              <td className="text-center py-2 px-3 text-xs text-palette-cream">500</td>
              <td className="text-center py-2 px-3 bg-palette-orange/10 text-xs text-palette-cream">5K</td>
              <td className="text-center py-2 px-3 text-xs text-palette-cream">{t('values.unlimitedSymbol')}</td>
            </tr>
            <tr className="border-b border-palette-cream/10 hover:bg-palette-dark-lighter/50 transition-colors">
              <td className="py-2 px-3 text-palette-cream/70 text-xs sticky left-0 bg-palette-dark-lighter">{t('features.campaignGeneration')}</td>
              <td className="text-center py-2 px-3 text-xs text-palette-cream/50">{t('values.dash')}</td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-orange mx-auto" /></td>
              <td className="text-center py-2 px-3 bg-palette-orange/10"><Check className="w-4 h-4 text-palette-orange mx-auto" /></td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-orange mx-auto" /></td>
            </tr>
            <tr className="border-b border-palette-cream/10 hover:bg-palette-dark-lighter/50 transition-colors">
              <td className="py-2 px-3 text-palette-cream/70 text-xs sticky left-0 bg-palette-dark-lighter">{t('features.calendarView')}</td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-orange mx-auto" /></td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-orange mx-auto" /></td>
              <td className="text-center py-2 px-3 bg-palette-orange/10"><Check className="w-4 h-4 text-palette-orange mx-auto" /></td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-orange mx-auto" /></td>
            </tr>
            <tr className="border-b border-palette-cream/10 hover:bg-palette-dark-lighter/50 transition-colors">
              <td className="py-2 px-3 text-palette-cream/70 text-xs sticky left-0 bg-palette-dark-lighter">{t('features.mediaUploadShort')}</td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-orange mx-auto" /></td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-orange mx-auto" /></td>
              <td className="text-center py-2 px-3 bg-palette-orange/10"><Check className="w-4 h-4 text-palette-orange mx-auto" /></td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-orange mx-auto" /></td>
            </tr>
            <tr className="border-b border-palette-cream/10 hover:bg-palette-dark-lighter/50 transition-colors">
              <td className="py-2 px-3 text-palette-cream/70 text-xs sticky left-0 bg-palette-dark-lighter">{t('features.draftPosts')}</td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-orange mx-auto" /></td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-orange mx-auto" /></td>
              <td className="text-center py-2 px-3 bg-palette-orange/10"><Check className="w-4 h-4 text-palette-orange mx-auto" /></td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-orange mx-auto" /></td>
            </tr>
            <tr className="border-b border-palette-cream/10">
              <td colSpan={5} className="py-2 px-3 font-bold text-palette-cream bg-palette-dark-lighter/50 text-xs">{t('sections.ai')}</td>
            </tr>
            <tr className="border-b border-palette-cream/10 hover:bg-palette-dark-lighter/50 transition-colors">
              <td className="py-2 px-3 text-palette-cream/70 text-xs sticky left-0 bg-palette-dark-lighter">{t('features.aiPostGeneration')}</td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-orange mx-auto" /></td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-orange mx-auto" /></td>
              <td className="text-center py-2 px-3 bg-palette-orange/10"><Check className="w-4 h-4 text-palette-orange mx-auto" /></td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-orange mx-auto" /></td>
            </tr>
            <tr className="border-b border-palette-cream/10 hover:bg-palette-dark-lighter/50 transition-colors">
              <td className="py-2 px-3 text-palette-cream/70 text-xs sticky left-0 bg-palette-dark-lighter">{t('features.autoCampaignPosts')}</td>
              <td className="text-center py-2 px-3 text-xs text-palette-cream/50">{t('values.dash')}</td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-orange mx-auto" /></td>
              <td className="text-center py-2 px-3 bg-palette-orange/10"><Check className="w-4 h-4 text-palette-orange mx-auto" /></td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-orange mx-auto" /></td>
            </tr>
            <tr className="border-b border-palette-cream/10 hover:bg-palette-dark-lighter/50 transition-colors">
              <td className="py-2 px-3 text-palette-cream/70 text-xs sticky left-0 bg-palette-dark-lighter flex items-center gap-1">
                {t('features.brandDna')}
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Info className="w-3 h-3 text-palette-cream/50 cursor-help flex-shrink-0" />
                  </TooltipTrigger>
                  <TooltipContent className="max-w-xs text-xs bg-palette-dark-lighter border-palette-cream/10 text-palette-cream">
                    <p>Auto-extract brand identity from website</p>
                  </TooltipContent>
                </Tooltip>
              </td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-orange mx-auto" /></td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-orange mx-auto" /></td>
              <td className="text-center py-2 px-3 bg-palette-orange/10"><Check className="w-4 h-4 text-palette-orange mx-auto" /></td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-orange mx-auto" /></td>
            </tr>
            <tr className="border-b border-palette-cream/10 hover:bg-palette-dark-lighter/50 transition-colors">
              <td className="py-2 px-3 text-palette-cream/70 text-xs sticky left-0 bg-palette-dark-lighter flex items-center gap-1">
                {t('features.aiChatAssistantShort')}
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Info className="w-3 h-3 text-palette-cream/50 cursor-help flex-shrink-0" />
                  </TooltipTrigger>
                  <TooltipContent className="max-w-xs text-xs bg-palette-dark-lighter border-palette-cream/10 text-palette-cream">
                    <p>{t('tooltip.aiChatAssistant')}</p>
                  </TooltipContent>
                </Tooltip>
              </td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-orange mx-auto" /></td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-orange mx-auto" /></td>
              <td className="text-center py-2 px-3 bg-palette-orange/10"><Check className="w-4 h-4 text-palette-orange mx-auto" /></td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-orange mx-auto" /></td>
            </tr>
            <tr className="border-b border-palette-cream/10 hover:bg-palette-dark-lighter/50 transition-colors">
              <td className="py-2 px-3 text-palette-cream/70 text-xs sticky left-0 bg-palette-dark-lighter flex items-center gap-1">
                {t('features.aiImageGenerationShort')}
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Info className="w-3 h-3 text-palette-cream/50 cursor-help flex-shrink-0" />
                  </TooltipTrigger>
                  <TooltipContent className="max-w-xs text-xs bg-palette-dark-lighter border-palette-cream/10 text-palette-cream">
                    <p>{t('tooltip.aiImageGeneration')}</p>
                  </TooltipContent>
                </Tooltip>
              </td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-orange mx-auto" /></td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-orange mx-auto" /></td>
              <td className="text-center py-2 px-3 bg-palette-orange/10"><Check className="w-4 h-4 text-palette-orange mx-auto" /></td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-orange mx-auto" /></td>
            </tr>
            <tr className="border-b border-palette-cream/10 hover:bg-palette-dark-lighter/50 transition-colors">
              <td className="py-2 px-3 text-palette-cream/70 text-xs sticky left-0 bg-palette-dark-lighter flex items-center gap-1">
                {t('features.aiCreditsMo')}
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Info className="w-3 h-3 text-palette-cream/50 cursor-help flex-shrink-0" />
                  </TooltipTrigger>
                  <TooltipContent className="max-w-xs text-xs bg-palette-dark-lighter border-palette-cream/10 text-palette-cream">
                    <p>{t('tooltip.aiCreditsShort')}</p>
                  </TooltipContent>
                </Tooltip>
              </td>
              <td className="text-center py-2 px-3 text-xs text-palette-cream">200</td>
              <td className="text-center py-2 px-3 text-xs text-palette-cream">800</td>
              <td className="text-center py-2 px-3 bg-palette-orange/10 text-xs text-palette-cream">3K</td>
              <td className="text-center py-2 px-3 text-xs text-palette-cream">8K</td>
            </tr>
            <tr className="border-b border-palette-cream/10 hover:bg-palette-dark-lighter/50 transition-colors">
              <td className="py-2 px-3 text-palette-cream/70 text-xs sticky left-0 bg-palette-dark-lighter flex items-center gap-1">
                {t('features.aiCreditTopUps')}
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Info className="w-3 h-3 text-palette-cream/50 cursor-help flex-shrink-0" />
                  </TooltipTrigger>
                  <TooltipContent className="max-w-xs text-xs bg-palette-dark-lighter border-palette-cream/10 text-palette-cream">
                    <p>{t('tooltip.aiCreditTopUpsShort')}</p>
                  </TooltipContent>
                </Tooltip>
              </td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-orange mx-auto" /></td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-orange mx-auto" /></td>
              <td className="text-center py-2 px-3 bg-palette-orange/10"><Check className="w-4 h-4 text-palette-orange mx-auto" /></td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-orange mx-auto" /></td>
            </tr>
            <tr className="border-b border-palette-cream/10">
              <td colSpan={5} className="py-2 px-3 font-bold text-palette-cream bg-palette-dark-lighter/50 text-xs">{t('sections.collaboration')}</td>
            </tr>
            <tr className="border-b border-palette-cream/10 hover:bg-palette-dark-lighter/50 transition-colors">
              <td className="py-2 px-3 text-palette-cream/70 text-xs sticky left-0 bg-palette-dark-lighter">{t('features.workspaces')}</td>
              <td className="text-center py-2 px-3 text-xs text-palette-cream">1</td>
              <td className="text-center py-2 px-3 text-xs text-palette-cream">5</td>
              <td className="text-center py-2 px-3 bg-palette-orange/10 text-xs text-palette-cream">15</td>
              <td className="text-center py-2 px-3 text-xs text-palette-cream">50</td>
            </tr>
            <tr className="border-b border-palette-cream/10 hover:bg-palette-dark-lighter/50 transition-colors">
              <td className="py-2 px-3 text-palette-cream/70 text-xs sticky left-0 bg-palette-dark-lighter">{t('features.teamMembers')}</td>
              <td className="text-center py-2 px-3 text-xs text-palette-cream">{t('values.dash')}</td>
              <td className="text-center py-2 px-3 text-xs text-palette-cream">5{t('values.perWorkspaceShort')}</td>
              <td className="text-center py-2 px-3 bg-palette-orange/10 text-xs text-palette-cream">15{t('values.perWorkspaceShort')}</td>
              <td className="text-center py-2 px-3 text-xs text-palette-cream">30{t('values.perWorkspaceShort')}</td>
            </tr>
            <tr className="border-b border-palette-cream/10 hover:bg-palette-dark-lighter/50 transition-colors">
              <td className="py-2 px-3 text-palette-cream/70 text-xs sticky left-0 bg-palette-dark-lighter">{t('features.rolesAndPermissions')}</td>
              <td className="text-center py-2 px-3 text-xs text-palette-cream/50">{t('values.dash')}</td>
              <td className="text-center py-2 px-3 text-xs text-palette-cream/50">{t('values.dash')}</td>
              <td className="text-center py-2 px-3 bg-palette-orange/10 text-xs text-palette-cream/50">{t('values.dash')}</td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-orange mx-auto" /></td>
            </tr>
            <tr className="border-b border-palette-cream/10 hover:bg-palette-dark-lighter/50 transition-colors">
              <td className="py-2 px-3 text-palette-cream/70 text-xs sticky left-0 bg-palette-dark-lighter">{t('features.clientApprovals')}</td>
              <td className="text-center py-2 px-3 text-xs text-palette-cream/50">{t('values.dash')}</td>
              <td className="text-center py-2 px-3 text-xs text-palette-cream/50">{t('values.dash')}</td>
              <td className="text-center py-2 px-3 bg-palette-orange/10 text-xs text-palette-cream/50">{t('values.dash')}</td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-orange mx-auto" /></td>
            </tr>
            <tr className="border-b border-palette-cream/10 hover:bg-palette-dark-lighter/50 transition-colors">
              <td className="py-2 px-3 text-palette-cream/70 text-xs sticky left-0 bg-palette-dark-lighter">{t('features.whiteLabel')}</td>
              <td className="text-center py-2 px-3 text-xs text-palette-cream/50">{t('values.dash')}</td>
              <td className="text-center py-2 px-3 text-xs text-palette-cream/50">{t('values.dash')}</td>
              <td className="text-center py-2 px-3 bg-palette-orange/10 text-xs text-palette-cream/50">{t('values.dash')}</td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-orange mx-auto" /></td>
            </tr>
            <tr className="border-b border-palette-cream/10 hover:bg-palette-dark-lighter/50 transition-colors">
              <td className="py-2 px-3 text-palette-cream/70 text-xs sticky left-0 bg-palette-dark-lighter">{t('features.brandedReports')}</td>
              <td className="text-center py-2 px-3 text-xs text-palette-cream/50">{t('values.dash')}</td>
              <td className="text-center py-2 px-3 text-xs text-palette-cream/50">{t('values.dash')}</td>
              <td className="text-center py-2 px-3 bg-palette-orange/10 text-xs text-palette-cream/50">{t('values.dash')}</td>
              <td className="text-center py-2 px-3"><Check className="w-4 h-4 text-palette-orange mx-auto" /></td>
            </tr>
            <tr className="border-b border-palette-cream/10">
              <td colSpan={5} className="py-2 px-3 font-bold text-palette-cream bg-palette-dark-lighter/50 text-xs">{t('sections.support')}</td>
            </tr>
            <tr className="border-b border-palette-cream/10 hover:bg-palette-dark-lighter/50 transition-colors">
              <td className="py-2 px-3 text-palette-cream/70 text-xs sticky left-0 bg-palette-dark-lighter">{t('features.priority')}</td>
              <td className="text-center py-2 px-3 text-palette-cream/70 text-xs">{t('values.medium')}</td>
              <td className="text-center py-2 px-3 text-palette-cream/70 text-xs">{t('values.high')}</td>
              <td className="text-center py-2 px-3 bg-palette-orange/10 text-palette-cream text-xs">{t('values.highest')}</td>
              <td className="text-center py-2 px-3 text-palette-cream text-xs">{t('values.highest')}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
    </TooltipProvider>
  );
}

