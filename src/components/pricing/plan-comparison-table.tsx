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

type CellValue = string | 'check' | 'dash';

interface FeatureRow {
  label: string;
  tooltip?: string;
  values: [CellValue, CellValue, CellValue, CellValue]; // starter, growth, business, agency
}

interface Section {
  title: string;
  rows: FeatureRow[];
}

function CellContent({ value, size = 'md' }: { value: CellValue; isBusiness?: boolean; size?: 'md' | 'sm' }) {
  const iconSize = size === 'sm' ? 'w-4 h-4' : 'w-5 h-5';
  const textSize = size === 'sm' ? 'text-xs' : '';

  if (value === 'check') {
    return <Check className={`${iconSize} text-palette-orange mx-auto`} />;
  }
  if (value === 'dash') {
    return <span className={`${textSize} text-palette-cream/50`}>—</span>;
  }
  return <span className={`${textSize} text-palette-cream`}>{value}</span>;
}

export function PlanComparisonTable() {
  const t = useTranslations('landing.pricing.comparison');
  const tStarter = useTranslations('landing.pricing.plans.starter');
  const tGrowth = useTranslations('landing.pricing.plans.growth');
  const tBusiness = useTranslations('landing.pricing.plans.business');
  const tAgency = useTranslations('landing.pricing.plans.agency');

  const planNames = [tStarter('name'), tGrowth('name'), tBusiness('name'), tAgency('name')];

  const sections: Section[] = [
    {
      title: t('sections.socialAccounts'),
      rows: [
        {
          label: t('features.allowedSocialAccounts'),
          values: ['5', '20', '75', '250'],
        },
      ],
    },
    {
      title: t('sections.content'),
      rows: [
        {
          label: t('features.scheduledPosts'),
          values: ['100', '500', '5,000', t('values.unlimited')],
        },
        {
          label: t('features.brandDna'),
          values: ['check', 'check', 'check', 'check'],
        },
        {
          label: t('features.aiChatAssistant'),
          values: ['check', 'check', 'check', 'check'],
        },
      ],
    },
    {
      title: t('sections.ai'),
      rows: [
        {
          label: t('features.aiCreditsPerMonth'),
          tooltip: t('tooltip.aiCredits'),
          values: ['200', '800', '3,000', '8,000'],
        },
      ],
    },
    {
      title: t('sections.collaboration'),
      rows: [
        {
          label: t('features.workspaces'),
          values: ['1', '5', '15', '50'],
        },
        {
          label: t('features.teamMembers'),
          values: ['dash', `5 ${t('values.perWorkspace')}`, `15 ${t('values.perWorkspace')}`, `30 ${t('values.perWorkspace')}`],
        },
        {
          label: t('features.rolesAndPermissions'),
          values: ['dash', 'dash', 'dash', 'check'],
        },
        {
          label: t('features.clientApprovals'),
          values: ['dash', 'dash', 'dash', 'check'],
        },
        {
          label: t('features.whiteLabel'),
          values: ['dash', 'dash', 'dash', 'check'],
        },
        {
          label: t('features.brandedReports'),
          values: ['dash', 'dash', 'dash', 'check'],
        },
      ],
    },
    {
      title: t('sections.support'),
      rows: [
        {
          label: t('features.priority'),
          values: [t('values.medium'), t('values.high'), t('values.highest'), t('values.highest')],
        },
      ],
    },
  ];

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
              {planNames.map((name, i) => (
                <th key={i} className={`text-center py-4 px-4 font-semibold text-palette-cream ${i === 2 ? 'bg-palette-orange/10' : ''}`}>
                  {name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sections.map((section, si) => (
              <React.Fragment key={si}>
                <tr className="border-b border-palette-cream/10">
                  <td colSpan={5} className="py-3 px-4 font-bold text-palette-cream bg-palette-dark-lighter/50">
                    {section.title}
                  </td>
                </tr>
                {section.rows.map((row, ri) => (
                  <tr key={ri} className="border-b border-palette-cream/10 hover:bg-palette-dark-lighter/50 transition-colors">
                    <td className="py-3 px-4 text-palette-cream/70">
                      {row.tooltip ? (
                        <span className="flex items-center gap-2">
                          {row.label}
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Info className="w-4 h-4 text-palette-cream/50 cursor-help" />
                            </TooltipTrigger>
                            <TooltipContent className="max-w-xs bg-palette-dark-lighter border-palette-cream/10 text-palette-cream">
                              <p>{row.tooltip}</p>
                            </TooltipContent>
                          </Tooltip>
                        </span>
                      ) : row.label}
                    </td>
                    {row.values.map((value, vi) => (
                      <td key={vi} className={`text-center py-3 px-4 ${vi === 2 ? 'bg-palette-orange/10' : ''}`}>
                        <CellContent value={value} />
                      </td>
                    ))}
                  </tr>
                ))}
              </React.Fragment>
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobile View */}
      <div className="md:hidden bg-palette-dark-lighter border border-palette-cream/10 rounded-lg shadow-lg overflow-x-auto">
        <table className="w-full border-collapse">
          <thead>
            <tr className="border-b-2 border-palette-cream/10">
              <th className="text-left py-3 px-3 font-semibold text-palette-cream text-sm sticky left-0 bg-palette-dark-lighter z-10"></th>
              {planNames.map((name, i) => (
                <th key={i} className={`text-center py-3 px-3 font-semibold text-palette-cream text-sm min-w-[80px] ${i === 2 ? 'bg-palette-orange/10' : ''}`}>
                  {name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="text-sm">
            {sections.map((section, si) => (
              <React.Fragment key={si}>
                <tr className="border-b border-palette-cream/10">
                  <td colSpan={5} className="py-2 px-3 font-bold text-palette-cream bg-palette-dark-lighter/50 text-xs">
                    {section.title}
                  </td>
                </tr>
                {section.rows.map((row, ri) => (
                  <tr key={ri} className="border-b border-palette-cream/10 hover:bg-palette-dark-lighter/50 transition-colors">
                    <td className="py-2 px-3 text-palette-cream/70 text-xs sticky left-0 bg-palette-dark-lighter">
                      {row.tooltip ? (
                        <span className="flex items-center gap-1">
                          {row.label}
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Info className="w-3 h-3 text-palette-cream/50 cursor-help flex-shrink-0" />
                            </TooltipTrigger>
                            <TooltipContent className="max-w-xs text-xs bg-palette-dark-lighter border-palette-cream/10 text-palette-cream">
                              <p>{row.tooltip}</p>
                            </TooltipContent>
                          </Tooltip>
                        </span>
                      ) : row.label}
                    </td>
                    {row.values.map((value, vi) => (
                      <td key={vi} className={`text-center py-2 px-3 ${vi === 2 ? 'bg-palette-orange/10' : ''}`}>
                        <CellContent value={value} size="sm" />
                      </td>
                    ))}
                  </tr>
                ))}
              </React.Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </div>
    </TooltipProvider>
  );
}
