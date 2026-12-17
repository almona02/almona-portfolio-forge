/**
 * FP-029 W5-C — Per-route SEO with canonical URL and noindex for operational surfaces.
 * Must render inside BrowserRouter.
 */

import SEO from '@/components/SEO';
import { useLocation } from 'react-router-dom';

const siteOrigin = String(import.meta.env.VITE_APP_URL || 'https://www.almona02.com');

/** Authenticated / operational paths must not be indexed. */
export function isOperationalPath(pathname: string): boolean {
  if (pathname === '/login' || pathname.startsWith('/login/')) return true;
  if (pathname.startsWith('/fabricator/studio')) return true;
  if (pathname.startsWith('/admin')) return true;
  if (pathname.startsWith('/fabricator-admin')) return true;
  if (pathname.startsWith('/executive')) return true;
  if (pathname.startsWith('/technician')) return true;
  if (pathname.startsWith('/national-dashboard')) return true;
  if (pathname.startsWith('/onboarding')) return true;
  if (pathname.startsWith('/pilot')) return true;
  return false;
}

const PUBLIC_OVERRIDES: Record<
  string,
  { title: string; description: string; keywords?: string }
> = {
  '/': {
    title: 'ALMONA | YILMAZ Machinery Egypt & Fabricator Pro',
    description:
      'ALMONA supplies YILMAZ machinery in Egypt and Fabricator Pro for aluminium and UPVC fabrication workshops, with maintenance, training and support.',
  },
  '/products': {
    title: 'YILMAZ Machines | ALMONA Egypt',
    description:
      'Browse YILMAZ aluminium and UPVC fabrication machines available through ALMONA in Egypt. Request model-specific documentation and quotations.',
  },
  '/about': {
    title: 'About ALMONA',
    description:
      'ALMONA has supplied industrial fabrication equipment in Egypt since 1991 as an authorized YILMAZ dealer.',
  },
};

export function RouteAwareSEO() {
  const { pathname } = useLocation();
  const operational = isOperationalPath(pathname);
  const override = PUBLIC_OVERRIDES[pathname];
  const canonical = `${siteOrigin}${pathname === '/' ? '' : pathname}`;

  return (
    <SEO
      title={
        operational
          ? 'ALMONA Fabricator Studio'
          : override?.title
      }
      description={
        operational
          ? 'Authenticated Fabricator Pro workspace. Not for public indexing.'
          : override?.description
      }
      keywords={override?.keywords}
      url={canonical}
      noindex={operational}
    />
  );
}

export default RouteAwareSEO;
