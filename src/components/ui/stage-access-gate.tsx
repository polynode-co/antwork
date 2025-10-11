import React from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Lock, Star, Zap, ArrowRight, TrendingUp, Users, Search, Building, Rocket } from 'lucide-react';
import { useSubscription } from '@/hooks/use-subscription';
import { useRouter } from 'next/navigation';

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
          title: 'Demand Validation',
          description: 'Validate market demand with data-driven research and customer interviews',
          icon: TrendingUp,
          features: [
            'Market research and validation',
            'Customer interview planning',
            'Demand testing strategies',
            'Competitor analysis'
          ]
        };
      case 'target-customer':
        return {
          title: 'Target Customer Analysis',
          description: 'Define and segment your ideal customer profiles',
          icon: Users,
          features: [
            'Customer persona creation',
            'Market segmentation',
            'Pain point analysis',
            'Customer journey mapping'
          ]
        };
      case 'competitor-analysis':
        return {
          title: 'Competitor Analysis',
          description: 'Analyze competition and market positioning',
          icon: Search,
          features: [
            'Competitive landscape mapping',
            'SWOT analysis',
            'Market positioning',
            'Competitive advantages'
          ]
        };
      case 'business-model':
        return {
          title: 'Business Model Design',
          description: 'Design your revenue model and business strategy',
          icon: Building,
          features: [
            'Revenue model design',
            'Pricing strategy',
            'Cost structure analysis',
            'Value proposition design'
          ]
        };
      case 'mvp-planning':
        return {
          title: 'MVP Planning',
          description: 'Plan your minimum viable product features',
          icon: Rocket,
          features: [
            'Feature prioritization',
            'MVP scope definition',
            'Development roadmap',
            'Success metrics'
          ]
        };
      case 'go-to-market':
        return {
          title: 'Go-to-Market Strategy',
          description: 'Plan your launch and growth strategy',
          icon: Users,
          features: [
            'Launch strategy',
            'Marketing channels',
            'Growth tactics',
            'Success metrics'
          ]
        };
      default:
        return {
          title: 'Premium Stage',
          description: 'This stage requires a subscription to access',
          icon: Lock,
          features: [
            'Advanced features',
            'Premium content',
            'Expert guidance',
            'Priority support'
          ]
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
                🚀 Ready to continue your journey?
              </h3>
              <p className="text-blue-700 text-sm">
                Upgrade to access {stageInfo.title} and all premium stages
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
              Start with our Starter plan at $19/month
            </p>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
