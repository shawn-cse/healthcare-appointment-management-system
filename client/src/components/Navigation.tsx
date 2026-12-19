import { useLayoutEffect, useRef, type ComponentProps, type ReactNode } from 'react';
import { Link, useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import type { UserRole } from '../types/index.ts';

export function rolePath(role: UserRole, path: string): string {
  const clean = path.replace(/^\/+/, '');
  return `/${role}/${clean}`;
}

export function dashboardPath(role: UserRole): string {
  return rolePath(role, 'dashboard');
}

export function profilePath(role: UserRole): string {
  return rolePath(role, 'profile');
}

const scrollPositions = new Map<string, number>();

export function canonicalPageUrl({ pathname, search, hash }: Pick<Location, 'pathname' | 'search' | 'hash'>) {
  if (!hash) return null;
  const path = pathname.replace(/^\/+/, '/').replace(/\/$/, '') || '/';
  if (/^\/doctors\/[^/]+$/.test(path) && (hash === '#booking' || hash === '#weekly-schedule')) {
    return `${path}/booking${search}`;
  }
  if (path === '/' && hash === '#care') return '/specialties';
  if (path === '/hospital-info') {
    if (hash === '#about-us') return '/about';
    if (hash === '#hospital-policy') return '/policy';
    if (hash === '#contact-us') return '/contact';
  }
  if (/^\/appointments\/[A-Za-z0-9]+$/.test(path) && /^#payment-\d+$/.test(hash)) {
    const params = new URLSearchParams(search);
    params.set('transaction', hash.slice('#payment-'.length));
    return `${path}?${params}`;
  }
  return pathname.replace(/^\/+/, '/') + search;
}

export function PageContent({ children }: { children: ReactNode }) {
  const content = useRef<HTMLDivElement>(null);
  const previousPath = useRef<string>(null);
  const pageMotion = useRef<Animation>(null);
  const { key, pathname } = useLocation();
  const action = useNavigationType();

  useLayoutEffect(() => {
    const original = window.history.scrollRestoration;
    window.history.scrollRestoration = 'manual';
    return () => {
      window.history.scrollRestoration = original;
      previousPath.current = null;
      pageMotion.current?.cancel();
    };
  }, []);

  useLayoutEffect(() => {
    const page = content.current!;
    const saved = action === 'POP' ? scrollPositions.get(key) : undefined;
    const changedPage = previousPath.current !== pathname;
    const shouldAnimate = changedPage && (previousPath.current !== null || action !== 'POP')
      && window.matchMedia('(prefers-reduced-motion: no-preference)').matches;
    let restoring = saved !== undefined;
    if (changedPage) {
      pageMotion.current?.cancel();
      if (!restoring) window.scrollTo({ top: 0, behavior: 'instant' });
    }
    previousPath.current = pathname;

    function rememberScroll() {
      if (!restoring) scrollPositions.set(key, window.scrollY);
    }

    function onScroll() {
      if ((window.history.state?.key ?? 'default') === key) rememberScroll();
    }

    const observer = new MutationObserver(showPage);
    function showPage() {
      // Wait for the destination content before restoring scroll and starting its entrance.
      if (page.querySelector('.loading-screen')) return;
      observer.disconnect();
      if (saved !== undefined) window.scrollTo({ top: saved, behavior: 'instant' });
      restoring = false;
      rememberScroll();
      if (shouldAnimate) {
        pageMotion.current = page.animate?.(
          [
            { opacity: 0, transform: 'translateY(10px)' },
            { opacity: 1, transform: 'translateY(0)' },
          ],
          { duration: 360, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'both' },
        ) ?? null;
      }
    }

    if (restoring || shouldAnimate) {
      observer.observe(page, { childList: true, subtree: true });
      showPage();
    } else {
      rememberScroll();
    }
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('popstate', rememberScroll, true);
    document.addEventListener('click', rememberScroll, true);
    return () => {
      observer.disconnect();
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('popstate', rememberScroll, true);
      document.removeEventListener('click', rememberScroll, true);
    };
  }, [key, pathname, action]);

  return <div ref={content} className="page-content">{children}</div>;
}

export function ReturnLink({ to, ...props }: Omit<ComponentProps<typeof Link>, 'onClick' | 'to'> & { to: string }) {
  const { state } = useLocation();
  const navigate = useNavigate();
  const returnTo: unknown = state?.returnTo;
  const canGoBack = typeof returnTo === 'string' && returnTo.startsWith('/') && !returnTo.startsWith('//');
  return <Link {...props} to={canGoBack ? returnTo : to} onClick={(event) => {
    if (canGoBack && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
      event.preventDefault();
      navigate(-1);
    }
  }} />;
}
