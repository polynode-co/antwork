import React from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Lock, Star, Zap, ArrowRight, TrendingUp, Users, Search, Building, Rocket } from 'lucide-react';
import { useSubscription } from '@/hooks/use-subscription';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';

interface StageAccessGateProps {
  children: React.ReactNode;
  stage: string;
  fallback?: React.ReactNode;
  showUpgradePrompt?: boolean;
  className?: string;
}

export function StageAccessGate({ 
  children, 
  stage, 
  fallback, 
  showUpgradePrompt = true,
  className 
}: StageAccessGateProps) {
  const { canAccessStage } = useSubscription();
  const router = useRouter();
  const t = useTranslations('subscription.stages');

  if (canAccessStage()) {
    return <>{children}</>;
  }

  if (fallback) {
    return <>{fallback}</>;
  }

  if (!showUpgradePrompt) {
    return null;
  }

  const getStageInfo = () => {
    switch (stage) {
      case 'demand-validation':
        return {
          title: t('demandValidation.title'),
          description: t('demandValidation.description'),
          icon: TrendingUp,
          features: t.raw('demandValidation.features') as string[]
        };
      case 'target-customer':
        return {
          title: t('targetCustomer.title'),
          description: t('targetCustomer.description'),
          icon: Users,
          features: t.raw('targetCustomer.features') as string[]
        };
      case 'competitor-analysis':
        return {
          title: t('competitorAnalysis.title'),
          description: t('competitorAnalysis.description'),
          icon: Search,
          features: t.raw('competitorAnalysis.features') as string[]
        };
      case 'business-model':
        return {
          title: t('businessModel.title'),
          description: t('businessModel.description'),
          icon: Building,
          features: t.raw('businessModel.features') as string[]
        };
      case 'mvp-planning':
        return {
          title: t('mvpPlanning.title'),
          description: t('mvpPlanning.description'),
          icon: Rocket,
          features: t.raw('mvpPlanning.features') as string[]
        };
      case 'go-to-market':
        return {
          title: t('goToMarket.title'),
          description: t('goToMarket.description'),
          icon: Users,
          features: t.raw('goToMarket.features') as string[]
        };
      default:
        return {
          title: t('default.title'),
          description: t('default.description'),
          icon: Lock,
          features: t.raw('default.features') as string[]
        };
    }
  };

  const stageInfo = getStageInfo();
  const Icon = stageInfo.icon;

  const handleUpgrade = () => {
    router.push('/#pricing');
  };

  return (
    <div className={className}>
      <Card className="border-2 border-dashed border-gray-300 bg-gradient-to-br from-gray-50 to-white">
        <CardHeader className="text-center pb-6">
          <div className="mx-auto w-16 h-16 bg-gradient-to-br from-blue-500 to-purple-600 rounded-full flex items-center justify-center mb-4">
            <Icon className="w-8 h-8 text-white" />
          </div>
          <CardTitle className="text-2xl font-bold text-gray-800">
            {stageInfo.title}
          </CardTitle>
          <CardDescription className="text-lg text-gray-600 max-w-2xl mx-auto">
            {stageInfo.description}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          {/* Features */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {stageInfo.features.map((feature, index) => (
              <div key={index} className="flex items-center gap-3 p-3 bg-white rounded-lg border border-gray-200">
                <Star className="w-5 h-5 text-yellow-500 flex-shrink-0" />
                <span className="text-gray-700 font-medium">{feature}</span>
              </div>
            ))}
          </div>

          {/* Upgrade CTA */}
          <div className="text-center space-y-4">
            <div className="bg-gradient-to-r from-blue-50 to-purple-50 p-4 rounded-lg border border-blue-200">
              <h3 className="font-semibold text-blue-800 mb-2">
                {t('cta.readyToContinue')}
              </h3>
              <p className="text-blue-700 text-sm">
                {t('cta.upgradeToAccess', { title: stageInfo.title })}
              </p>
            </div>
            
            <Button 
              onClick={handleUpgrade}
              size="lg"
              className="bg-gradient-to-r from-blue-600 to-purple-600 hover:from-blue-700 hover:to-purple-700 text-white px-8 py-3 text-lg"
            >
              <Zap className="w-5 h-5 mr-2" />
              Upgrade Now
              <ArrowRight className="w-5 h-5 ml-2" />
            </Button>
            
            <p className="text-sm text-gray-500">
              {t('cta.startStarterPlan')}
            </p>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
