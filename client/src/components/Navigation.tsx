import { useLayoutEffect, useRef, type ComponentProps, type ReactNode } from 'react';
import { Link, useLocation, useNavigate, useNavigationType } from 'react-router-dom';

const scrollPositions = new Map<string, number>();

export function PageContent({ children }: { children: ReactNode }) {
  const content = useRef<HTMLDivElement>(null);
  const previous = useRef<{ pathname: string; hash: string }>(null);
  const animation = useRef<Animation>(null);
  const { key, pathname, hash } = useLocation();
  const action = useNavigationType();

  useLayoutEffect(() => {
    const original = window.history.scrollRestoration;
    window.history.scrollRestoration = 'manual';
    return () => {
      window.history.scrollRestoration = original;
      animation.current?.cancel();
      previous.current = null;
    };
  }, []);

  useLayoutEffect(() => {
    const page = content.current!;
    const routeChanged = previous.current?.pathname !== pathname;
    const anchorChanged = routeChanged || previous.current?.hash !== hash;
    previous.current = { pathname, hash };

    const saved = action === 'POP' ? scrollPositions.get(key) : undefined;
    const anchor = hash && (anchorChanged || action === 'POP') ? hash.slice(1) : '';
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let restoring = routeChanged || saved !== undefined || !!anchor;

    if (routeChanged) {
      animation.current?.cancel();
      if (saved === undefined && !anchor) window.scrollTo({ top: 0, behavior: 'instant' });
    }

    function rememberScroll() {
      if (!restoring) scrollPositions.set(key, window.scrollY);
    }

    function onScroll() {
      if ((window.history.state?.key ?? 'default') === key) rememberScroll();
    }

    function showPage() {
      // Restore positions only after async pages have rendered their full height.
      if (page.querySelector('.loading-screen')) return;
      observer.disconnect();
      if (saved !== undefined) {
        window.scrollTo({ top: saved, behavior: 'instant' });
      } else if (anchor) {
        const target = document.getElementById(anchor);
        if (target && page.contains(target)) {
          target.scrollIntoView({
            behavior: routeChanged || reducedMotion || action === 'POP' ? 'instant' : 'smooth',
            block: target.dataset.scrollBlock === 'center' ? 'center' : 'start',
          });
        } else if (routeChanged) {
          window.scrollTo({ top: 0, behavior: 'instant' });
        }
      }
      restoring = false;
      rememberScroll();

      if (routeChanged && !reducedMotion) {
        animation.current = page.animate?.([{ opacity: 0.2 }, { opacity: 1 }], {
          duration: 340,
          easing: 'cubic-bezier(0.25, 0.55, 0.35, 1)',
        }) ?? null;
      }
    }

    const observer = new MutationObserver(showPage);
    if (restoring) {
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
  }, [key, pathname, hash, action]);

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
