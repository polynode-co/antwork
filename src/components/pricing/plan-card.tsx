'use client';

import React from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Check, Info, Star, Rocket, Building2, Network } from 'lucide-react';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { useTranslations } from 'next-intl';

export interface PlanFeature {
  label: string;
  tooltip?: string;
}

export interface PlanCardProps {
  planId: 'starter' | 'growth' | 'business' | 'agency';
  name: string;
  description: string;
  price: string;
  features: PlanFeature[] | readonly string[] | string[];
  isPopular?: boolean;
  buttonText?: string;
  buttonOnClick?: () => void;
  isLoading?: boolean;
  disabled?: boolean;
  variant?: 'default' | 'onboarding';
  isCurrentPlan?: boolean;
  customButton?: React.ReactNode;
}

const planConfig = {
  starter: {
    icon: Star,
    iconBgColor: 'bg-palette-orange/20',
    iconColor: 'text-palette-orange',
  },
  growth: {
    icon: Rocket,
    iconBgColor: 'bg-palette-orange/20',
    iconColor: 'text-palette-orange',
  },
  business: {
    icon: Building2,
    iconBgColor: 'bg-white',
    iconColor: 'text-palette-orange',
  },
  agency: {
    icon: Network,
    iconBgColor: 'bg-palette-orange/20',
    iconColor: 'text-palette-orange',
  },
};

function normalizeFeatures(features: PlanFeature[] | readonly string[] | string[]): PlanFeature[] {
  if (features.length === 0) return [];
  if (typeof features[0] === 'string') {
    return (features as string[]).map((label) => ({ label }));
  }
  return features as PlanFeature[];
}

function FeatureRow({ feature, checkColor, isBusiness, infoColor }: {
  feature: PlanFeature;
  checkColor: string;
  isBusiness: boolean;
  infoColor: string;
}) {
  return (
    <li className="flex items-center gap-2.5">
      <div className={`w-5 h-5 rounded-full ${isBusiness ? 'bg-white/20' : 'bg-palette-orange/15'} flex items-center justify-center flex-shrink-0`}>
        <Check className={`w-3 h-3 ${checkColor}`} />
      </div>
      <span className="flex-1">{feature.label}</span>
      {feature.tooltip && (
        <Tooltip>
          <TooltipTrigger asChild>
            <Info className={`w-3.5 h-3.5 ${infoColor} cursor-help flex-shrink-0`} />
          </TooltipTrigger>
          <TooltipContent side="right" className="max-w-[200px] bg-palette-dark-lighter border-palette-cream/10 text-palette-cream text-xs">
            <p>{feature.tooltip}</p>
          </TooltipContent>
        </Tooltip>
      )}
    </li>
  );
}

export function PlanCard({
  planId,
  name,
  description,
  price,
  features: rawFeatures,
  isPopular = false,
  buttonText = 'Choose plan',
  buttonOnClick,
  isLoading = false,
  disabled = false,
  variant = 'default',
  isCurrentPlan = false,
  customButton,
}: PlanCardProps) {
  const t = useTranslations('landing.pricing.planCard');
  const tButtons = useTranslations('landing.pricing.buttons');
  const config = planConfig[planId];
  const Icon = config.icon;
  const isBusiness = planId === 'business';
  const isOnboarding = variant === 'onboarding';
  const features = normalizeFeatures(rawFeatures);

  // Determine colors based on plan and variant
  const textColor = isBusiness ? 'text-white' : 'text-palette-cream';
  const descriptionColor = isBusiness ? 'text-white/80' : 'text-palette-cream/70';
  const priceColor = isBusiness ? 'text-white' : 'text-palette-cream';
  const priceSubColor = isBusiness ? 'text-white/70' : 'text-palette-cream/70';
  const featuresTextColor = isBusiness ? 'text-white/90' : 'text-palette-cream/80';
  const checkColor = isBusiness ? 'text-white' : 'text-palette-orange';
  const infoColor = isBusiness ? 'text-white/40' : 'text-palette-cream/40';
  const dividerColor = isBusiness ? 'border-white/20' : 'border-palette-cream/10';
  const buttonBg = isPopular
    ? 'bg-palette-dark text-[#f3e7d0] hover:bg-palette-dark/90 font-semibold'
    : isBusiness
      ? 'bg-white text-palette-orange hover:bg-white/90 font-semibold'
      : 'bg-palette-orange text-white hover:bg-palette-orange/90';

  const cardClasses = isBusiness
    ? 'relative border-2 shadow-xl transition-all duration-300 border-palette-orange bg-palette-orange flex flex-col'
    : 'relative border-2 shadow-lg hover:shadow-xl transition-all duration-300 border-palette-cream/10 bg-palette-dark-lighter flex flex-col';

  if (isOnboarding) {
    return (
      <TooltipProvider delayDuration={200}>
        <div className={`p-6 rounded-xl border-2 transition-all ${isBusiness ? 'border-palette-orange bg-palette-orange' : 'bg-palette-dark-lighter border-palette-cream/10'} flex flex-col relative`}>
          {isCurrentPlan && (
            <div className="absolute -top-3 right-4 bg-green-500 text-white text-xs font-bold px-3 py-1 rounded-full shadow-md z-10">
              {t('currentPlan')}
            </div>
          )}
          {!isCurrentPlan && isPopular && (
            <div className="absolute -top-3 right-4 bg-palette-dark text-white text-xs font-bold px-3 py-1 rounded-full">
              {t('popular')}
            </div>
          )}
          <div className="flex items-center gap-3 mb-4">
            <div className={`w-12 h-12 rounded-lg ${config.iconBgColor} flex items-center justify-center`}>
              <Icon className={`w-6 h-6 ${config.iconColor}`} />
            </div>
            <div>
              <h3 className={`font-bold text-lg ${textColor}`}>{name}</h3>
              <p className={`text-sm ${descriptionColor}`}>{description}</p>
            </div>
          </div>
          <div className={`text-3xl font-bold mb-4 ${priceColor}`}>
            {price} <span className={`text-sm font-normal ${priceSubColor}`}>{t('perMonth')}</span>
          </div>
          <div className={`border-t ${dividerColor} mb-4`} />
          <ul className={`space-y-2.5 text-sm ${featuresTextColor} mb-6`}>
            {features.map((feature, index) => (
              <FeatureRow key={index} feature={feature} checkColor={checkColor} isBusiness={isBusiness} infoColor={infoColor} />
            ))}
          </ul>
          {customButton ? (
            customButton
          ) : (
            <Button
              onClick={buttonOnClick}
              disabled={disabled || isLoading}
              className={`w-full ${buttonBg} mt-auto text-sm ${disabled || isLoading ? 'disabled:opacity-50' : ''}`}
            >
              {isLoading ? tButtons('loading') : buttonText}
            </Button>
          )}
        </div>
      </TooltipProvider>
    );
  }

  return (
    <TooltipProvider delayDuration={200}>
      <Card className={cardClasses}>
        {isCurrentPlan && (
          <div className="absolute -top-3 right-4 bg-green-500 text-white text-xs font-bold px-3 py-1 rounded-full shadow-md">
            {t('currentPlan')}
          </div>
        )}
        {!isCurrentPlan && isPopular && (
          <div className="absolute -top-3 right-4 bg-palette-dark text-white text-xs font-bold px-3 py-1 rounded-full">
            {t('popular')}
          </div>
        )}
        <CardHeader className="pb-4">
          <div className="flex items-center gap-3 mb-4">
            <div className={`w-12 h-12 rounded-lg ${config.iconBgColor} flex items-center justify-center flex-shrink-0`}>
              <Icon className={`w-6 h-6 ${config.iconColor}`} />
            </div>
            <div>
              <CardTitle className={`text-lg font-bold ${textColor}`}>{name}</CardTitle>
              <p className={`text-sm ${descriptionColor}`}>{description}</p>
            </div>
          </div>
          <div className={`text-3xl font-bold ${priceColor}`}>
            {price} <span className={`text-sm font-normal ${priceSubColor}`}>{t('perMonth')}</span>
          </div>
        </CardHeader>
        <CardContent className="flex-1 flex flex-col">
          <div className={`border-t ${dividerColor} mb-4`} />
          <ul className={`space-y-2.5 text-sm ${featuresTextColor} mb-6 flex-1`}>
            {features.map((feature, index) => (
              <FeatureRow key={index} feature={feature} checkColor={checkColor} isBusiness={isBusiness} infoColor={infoColor} />
            ))}
          </ul>
          {customButton ? (
            customButton
          ) : (
            <Button
              onClick={buttonOnClick}
              disabled={disabled}
              className={`w-full ${buttonBg} text-sm`}
            >
              {buttonText}
            </Button>
          )}
        </CardContent>
      </Card>
    </TooltipProvider>
  );
}
