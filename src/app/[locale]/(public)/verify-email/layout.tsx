import { Metadata } from 'next';
import { IntlScope } from '@/i18n/intl-scope';

export const metadata: Metadata = {
  title: 'Verify Email - Antwork',
  description: 'Verify your email address to activate your Antwork account.',
  robots: {
    index: false,
    follow: false,
  },
};

export default async function VerifyEmailLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  return (
    <IntlScope scope="verifyEmail" locale={locale}>
      {children}
    </IntlScope>
  );
}
