'use client';

import React from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Check, Star, Rocket, Building2, Network } from 'lucide-react';
import { useTranslations } from 'next-intl';

export interface PlanCardProps {
  planId: 'starter' | 'growth' | 'business' | 'agency';
  name: string;
  description: string;
  price: string;
  features: readonly string[] | string[];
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
    iconBgColor: 'bg-pink-100',
    iconColor: 'text-pink-600',
  },
  growth: {
    icon: Rocket,
    iconBgColor: 'bg-red-100',
    iconColor: 'text-red-600',
  },
  business: {
    icon: Building2,
    iconBgColor: 'bg-white',
    iconColor: 'text-palette-blue',
  },
  agency: {
    icon: Network,
    iconBgColor: 'bg-green-100',
    iconColor: 'text-green-600',
  },
};

export function PlanCard({
  planId,
  name,
  description,
  price,
  features,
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

  // Determine colors based on plan and variant
  const textColor = isBusiness ? 'text-white' : 'text-palette-navy';
  const descriptionColor = isBusiness ? 'text-white/80' : 'text-gray-500';
  const priceColor = isBusiness ? 'text-white' : 'text-palette-navy';
  const priceSubColor = isBusiness ? 'text-white/70' : 'text-gray-500';
  const featuresTextColor = isBusiness ? 'text-white/90' : 'text-gray-600';
  const checkColor = isBusiness ? 'text-white' : 'text-palette-gold';
  const buttonBg = isBusiness ? 'bg-white text-palette-blue hover:bg-white/90 font-semibold' : 'bg-palette-navy text-white hover:bg-palette-navy/90';
  
  const cardClasses = isBusiness
    ? 'relative border-2 shadow-xl transition-all duration-300 border-palette-blue bg-palette-blue flex flex-col'
    : 'relative border-2 shadow-lg hover:shadow-xl transition-all duration-300 border-gray-200 bg-white flex flex-col';

  if (isOnboarding) {
    // Onboarding variant uses plain div structure
    return (
      <div className={`p-6 rounded-xl border-2 transition-all ${isBusiness ? 'border-palette-blue bg-palette-blue' : 'bg-white border-gray-200'} flex flex-col ${isBusiness ? 'relative' : ''} relative`}>
        {isCurrentPlan && (
          <div className="absolute -top-3 right-4 bg-green-500 text-white text-xs font-bold px-3 py-1 rounded-full shadow-md z-10">
            {t('currentPlan')}
          </div>
        )}
        {!isCurrentPlan && isPopular && (
          <div className="absolute -top-3 right-4 bg-palette-gold text-palette-navy text-xs font-bold px-3 py-1 rounded-full">
            {t('popular')}
          </div>
        )}
        <div className="flex items-center gap-3 mb-4">
          <div className={`w-12 h-12 rounded-lg ${isBusiness ? config.iconBgColor : config.iconBgColor} flex items-center justify-center`}>
            <Icon className={`w-6 h-6 ${isBusiness ? config.iconColor : config.iconColor}`} />
          </div>
          <div>
            <h3 className={`font-bold text-lg ${textColor}`}>{name}</h3>
            <p className={`text-sm ${descriptionColor}`}>{description}</p>
          </div>
        </div>
        <div className={`text-3xl font-bold mb-4 ${priceColor}`}>
          {price} <span className={`text-sm font-normal ${priceSubColor}`}>{t('perMonth')}</span>
        </div>
        <ul className={`space-y-2 text-sm ${featuresTextColor} mb-6`}>
          {features.map((feature, index) => (
            <li key={index} className="flex items-center gap-2">
              <Check className={`w-4 h-4 ${checkColor}`} />
              <span>{feature}</span>
            </li>
          ))}
        </ul>
        {customButton ? (
          customButton
        ) : (
          <Button
            onClick={buttonOnClick}
            disabled={disabled || isLoading}
            className={`w-full ${buttonBg} mt-auto ${disabled || isLoading ? 'disabled:opacity-50' : ''}`}
          >
            {isLoading ? tButtons('loading') : buttonText}
          </Button>
        )}
      </div>
    );
  }

  // Default variant uses shadcn Card components
  return (
    <Card className={cardClasses}>
      {isCurrentPlan && (
        <div className="absolute -top-3 right-4 bg-green-500 text-white text-xs font-bold px-3 py-1 rounded-full shadow-md">
          {t('currentPlan')}
        </div>
      )}
      {!isCurrentPlan && isPopular && (
        <div className="absolute -top-3 right-4 bg-palette-gold text-palette-navy text-xs font-bold px-3 py-1 rounded-full">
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
        <div className={`text-3xl font-bold mb-4 ${priceColor}`}>
          {price} <span className={`text-sm font-normal ${priceSubColor}`}>{t('perMonth')}</span>
        </div>
      </CardHeader>
      <CardContent className="flex-1 flex flex-col">
        <ul className={`space-y-2 text-sm ${featuresTextColor} mb-6 flex-1`}>
          {features.map((feature, index) => (
            <li key={index} className="flex items-center gap-2">
              <Check className={`w-4 h-4 ${checkColor} flex-shrink-0`} />
              <span>{feature}</span>
            </li>
          ))}
        </ul>
        {customButton ? (
          customButton
        ) : (
          <Button
            onClick={buttonOnClick}
            disabled={disabled}
            className={`w-full ${buttonBg}`}
          >
            {buttonText}
          </Button>
        )}
      </CardContent>
    </Card>
  );
}

