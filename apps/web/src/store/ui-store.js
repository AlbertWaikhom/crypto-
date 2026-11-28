import { create } from 'zustand';
export const useUiStore = create((set, get) => ({
  theme: 'dark',
  mobileNavOpen: false,
  sidebarCollapsed: false,
  balanceHidden: false,
  accessToken: null,
  user: null,
  hydrated: false,
  setTheme: (theme) => {
    if (typeof window !== 'undefined') {
      localStorage.setItem('navrix_theme', theme);
      document.documentElement.setAttribute('data-theme', theme);
    }
    set({ theme });
  },
  toggleTheme: () => {
    const next = get().theme === 'dark' ? 'light' : 'dark';
    get().setTheme(next);
  },
  setMobileNavOpen: (open) => set({ mobileNavOpen: open }),
  setSidebarCollapsed: (collapsed) => {
    if (typeof window !== 'undefined') {
      localStorage.setItem('navrix_sidebar_collapsed', collapsed ? '1' : '0');
    }
    set({ sidebarCollapsed: Boolean(collapsed) });
  },
  toggleSidebarCollapsed: () => {
    get().setSidebarCollapsed(!get().sidebarCollapsed);
  },
  setBalanceHidden: (hidden) => {
    if (typeof window !== 'undefined') {
      localStorage.setItem('navrix_balance_hidden', hidden ? '1' : '0');
    }
    set({ balanceHidden: Boolean(hidden) });
  },
  toggleBalanceHidden: () => {
    get().setBalanceHidden(!get().balanceHidden);
  },
  setSession: (accessToken, user) => {
    if (typeof window !== 'undefined') {
      if (accessToken) {
        sessionStorage.setItem('navrix_access_token', accessToken);
      } else {
        sessionStorage.removeItem('navrix_access_token');
      }
      if (user) {
        sessionStorage.setItem('navrix_user', JSON.stringify(user));
      } else {
        sessionStorage.removeItem('navrix_user');
      }
    }
    set({ accessToken, user });
  },
  clearSession: () => {
    if (typeof window !== 'undefined') {
      sessionStorage.removeItem('navrix_access_token');
      sessionStorage.removeItem('navrix_user');
    }
    set({ accessToken: null, user: null });
  },
  hydrate: () => {
    if (typeof window === 'undefined') return;
    document.documentElement.setAttribute('data-theme', 'dark');
    localStorage.removeItem('navrix_theme');
    const savedToken = sessionStorage.getItem('navrix_access_token');
    const savedUserRaw = sessionStorage.getItem('navrix_user');
    const savedCollapsed = localStorage.getItem('navrix_sidebar_collapsed') === '1';
    const savedHidden = localStorage.getItem('navrix_balance_hidden') === '1';
    let parsedUser = null;
    if (savedUserRaw) {
      try {
        parsedUser = JSON.parse(savedUserRaw);
      } catch {
        parsedUser = null;
      }
    }
    set({
      theme: 'dark',
      sidebarCollapsed: savedCollapsed,
      balanceHidden: savedHidden,
      accessToken: savedToken,
      user: parsedUser,
      hydrated: true,
    });
  },
}));
