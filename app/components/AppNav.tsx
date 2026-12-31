'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Logo } from './Logo';
import {
  BuildingIcon,
  MailPlusIcon,
  LayoutDashboardIcon,
  PaintbrushIcon,
  GitBranchIcon,
  GiftIcon,
  LogOutIcon,
  PanelLeftCloseIcon,
  PanelLeftOpenIcon,
  MenuIcon,
  XIcon,
  SettingsIcon,
  DatabaseIcon,
} from 'lucide-react';

export type ActivePage = 'vendors' | 'campaign' | 'dashboard' | 'template-builder' | 'sequences' | 'referrals' | 'settings' | 'hatchdb';

interface AppNavProps {
  active: ActivePage;
  userEmail?: string | null;
  onSignOut?: () => void;
  /** Override for Template Builder — opens a modal instead of routing */
  onTemplateBuilder?: () => void;
  /** Extra actions rendered in the fixed top action bar (e.g. live status, New Campaign) */
  rightSlot?: React.ReactNode;
}

const NAV_ITEMS: { key: ActivePage; label: string; icon: React.ReactNode; href?: string }[] = [
  { key: 'vendors',          label: 'Vendor Campaign',   icon: <BuildingIcon className="w-3.5 h-3.5" />,         href: '/vendors' },
  { key: 'campaign',         label: 'New Campaign',      icon: <MailPlusIcon className="w-3.5 h-3.5" />,         href: '/campaign' },
  { key: 'dashboard',        label: 'Dashboard',         icon: <LayoutDashboardIcon className="w-3.5 h-3.5" />,  href: '/dashboard' },
  { key: 'template-builder', label: 'Template Builder',  icon: <PaintbrushIcon className="w-3.5 h-3.5" /> },
  { key: 'sequences',        label: 'Sequences',         icon: <GitBranchIcon className="w-3.5 h-3.5" />,        href: '/sequences' },
  { key: 'referrals',        label: 'Referrals',         icon: <GiftIcon className="w-3.5 h-3.5" />,             href: '/referrals' },
  { key: 'settings',         label: 'Settings',          icon: <SettingsIcon className="w-3.5 h-3.5" />,         href: '/settings' },
  { key: 'hatchdb',          label: 'HatchEvent DB',     icon: <DatabaseIcon className="w-3.5 h-3.5" />,          href: '/hatchdb' },
];

const EXPANDED_W = 248;
const COLLAPSED_W = 72;

/**
 * Liquid-glass collapsible sidebar navigation.
 *
 * - Fixed left rail, frosted-glass (translucent + backdrop blur).
 * - Desktop: hamburger/collapse button shrinks to an icon rail (labels hidden,
 *   tooltips via title); persists the preference to localStorage.
 * - Mobile: hidden by default; floating hamburger opens an overlay drawer.
 * - Publishes `--sidebar-w` / `--topbar-h` CSS vars so pages offset their
 *   content via the `.app-shell` classes (see globals.css).
 */
export function AppNav({ active, userEmail, onSignOut, onTemplateBuilder, rightSlot }: AppNavProps) {
  const router = useRouter();
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return localStorage.getItem('app-sidebar-collapsed') === '1';
    } catch { return false; }
  });
  const [mobileOpen, setMobileOpen] = useState(false);
  const collapsedRef = useRef(collapsed);
  collapsedRef.current = collapsed;

  // Publish sidebar width so pages can offset (content padding / topbar left)
  useEffect(() => {
    const apply = () => {
      const isMobile = window.matchMedia('(max-width: 767px)').matches;
      const width = isMobile ? 0 : collapsedRef.current ? COLLAPSED_W : EXPANDED_W;
      document.documentElement.style.setProperty('--sidebar-w', `${width}px`);
      document.documentElement.style.setProperty('--topbar-h', rightSlot ? '60px' : '0px');
    };
    apply();
    const mq = window.matchMedia('(max-width: 767px)');
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [rightSlot, collapsed]);

  // Close the mobile drawer when crossing up to desktop
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 768px)');
    const onChange = (e: MediaQueryListEvent) => { if (e.matches) setMobileOpen(false); };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const toggle = () => {
    setCollapsed((c) => {
      const next = !c;
      try { localStorage.setItem('app-sidebar-collapsed', next ? '1' : '0'); } catch { /* noop */ }
      return next;
    });
  };

  const navigate = (href?: string) => {
    if (!href) return;
    router.push(href);
    setMobileOpen(false);
  };

  const initials = (userEmail ?? 'U')
    .split('@')[0]
    .slice(0, 2)
    .toUpperCase();

  return (
    <>
      {/* Mobile hamburger */}
      <button
        onClick={() => setMobileOpen(true)}
        aria-label="Open menu"
        className="fixed top-3 left-3 z-50 md:hidden flex items-center justify-center w-10 h-10 rounded-xl
                   bg-white/70 backdrop-blur-xl border border-white/60 shadow-lg text-gray-700 hover:bg-white/90"
      >
        <MenuIcon className="w-5 h-5" />
      </button>

      {/* Mobile backdrop */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 bg-slate-900/30 backdrop-blur-sm md:hidden" onClick={() => setMobileOpen(false)} />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex flex-col overflow-hidden
                    bg-white/70 backdrop-blur-xl
                    border-r border-white/50
                    shadow-[0_0_40px_rgba(2,132,199,0.10)]
                    transition-all duration-300 ease-out
                    ${collapsed ? 'w-[72px]' : 'w-[248px]'}
                    ${mobileOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'}`}
      >
        {/* Soft glass orbs */}
        <div className="pointer-events-none absolute -top-24 -right-16 w-64 h-64 rounded-full bg-brand-200/50 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 -left-20 w-64 h-64 rounded-full bg-sky-200/40 blur-3xl" />

        {/* Header: logo + expand/collapse */}
        <div className="relative shrink-0 h-16 border-b border-white/60">
          {collapsed ? (
            <>
              {/* Collapsed: logo always centered, controls tucked on the right edge */}
              <div className="absolute inset-0 flex items-center justify-center">
                <Logo size="sm" className="w-9 h-9" />
              </div>
              <div className="absolute right-1.5 top-1.5 flex items-center gap-0.5">
                <button
                  onClick={toggle}
                  title="Expand menu"
                  className="hidden md:flex items-center justify-center w-6 h-6 rounded-md text-gray-300 hover:text-brand-600 hover:bg-white/70 transition-colors"
                >
                  <PanelLeftOpenIcon className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => setMobileOpen(false)}
                  title="Close menu"
                  className="md:hidden flex items-center justify-center w-6 h-6 rounded-md text-gray-300 hover:text-gray-700 hover:bg-white/70"
                >
                  <XIcon className="w-3.5 h-3.5" />
                </button>
              </div>
            </>
          ) : (
            <div className="flex items-center gap-2.5 px-4 h-full">
              <Logo size="sm" className="w-9 h-9 shrink-0" />
              <span className="text-sm font-bold text-gray-900 truncate">Bulk Email Engine</span>
              <div className="ml-auto flex items-center gap-1">
                <button
                  onClick={toggle}
                  title="Collapse menu"
                  className="hidden md:flex items-center justify-center w-7 h-7 rounded-lg text-gray-400 hover:text-brand-600 hover:bg-white/70 transition-colors"
                >
                  <PanelLeftCloseIcon className="w-4 h-4" />
                </button>
                <button
                  onClick={() => setMobileOpen(false)}
                  title="Close menu"
                  className="md:hidden flex items-center justify-center w-7 h-7 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-white/70"
                >
                  <XIcon className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Nav items */}
        <nav className="relative flex-1 overflow-y-auto py-4 flex flex-col gap-1">
          {NAV_ITEMS.map(({ key, label, icon, href }) => {
            const isActive = key === active;
            const base =
              `group relative flex items-center gap-3 mx-2 px-3 py-2.5 rounded-xl text-xs transition-all ${collapsed ? 'justify-center' : ''} `;
            const cls = isActive
              ? `${base} bg-white/90 shadow-sm border border-white/60 text-brand-700 font-semibold`
              : `${base} text-gray-500 hover:text-gray-900 hover:bg-white/60 border border-transparent`;

            if (key === 'template-builder') {
              return (
                <button key={key} onClick={onTemplateBuilder} title={collapsed ? label : undefined} className={cls}>
                  <span className="shrink-0">{icon}</span>
                  {!collapsed && <span className="truncate">{label}</span>}
                </button>
              );
            }
            return (
              <button key={key} onClick={() => navigate(href)} title={collapsed ? label : undefined} className={cls}>
                <span className="shrink-0">{icon}</span>
                {!collapsed && <span className="truncate">{label}</span>}
              </button>
            );
          })}
        </nav>

        {/* Footer: user + sign out */}
        {userEmail && (
          <div className={`relative shrink-0 border-t border-white/60 py-3 flex items-center gap-2.5 ${collapsed ? 'flex-col justify-center px-2' : 'px-4'}`}>
            <div className="w-8 h-8 rounded-full bg-brand-100 text-brand-700 flex items-center justify-center text-[11px] font-bold shrink-0">
              {initials}
            </div>
            {!collapsed && (
              <div className="min-w-0 flex-1">
                <p className="text-[11px] font-medium text-gray-700 truncate" title={userEmail}>{userEmail}</p>
              </div>
            )}
            {onSignOut && (
              <button
                onClick={onSignOut}
                title="Sign out"
                className="flex items-center justify-center w-7 h-7 rounded-lg text-gray-400 hover:text-red-500 hover:bg-white/70 transition-colors shrink-0"
              >
                <LogOutIcon className="w-4 h-4" />
              </button>
            )}
          </div>
        )}
      </aside>

      {/* Top action bar (pages that pass rightSlot — dashboard, sequences) */}
      {rightSlot && (
        <div
          className="fixed top-0 right-0 z-30 flex items-center justify-end gap-2 px-4 md:px-6
                     bg-white/55 backdrop-blur-xl border-b border-white/50"
          style={{ left: 'var(--sidebar-w, 248px)', height: 'var(--topbar-h, 60px)' }}
        >
          {rightSlot}
        </div>
      )}
    </>
  );
}