import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion, useInView } from 'framer-motion';
import { AreaSeries, ColorType, CrosshairMode, LineStyle, createChart } from 'lightweight-charts';
import { create } from 'zustand';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  Check,
  CheckCircle2,
  Coins,
  Layers,
  LayoutDashboard,
  LineChart,
  Lock,
  Minus,
  PieChart,
  Plus,
  Settings,
  ShieldCheck,
  Sparkles,
  Star,
  TrendingUp,
  UserPlus,
  Wallet,
  Zap,
} from 'lucide-react';
import { SiteHeader } from '../../components/SiteHeader';
import { SiteFooter } from '../../components/SiteFooter';
import './landingpage.css';

/* ============================================================================
 * 1. ACCESSIBILITY & MOTION PRIMITIVES (Self-contained)
 * ============================================================================ */

function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReduced(mq.matches);
    const onChange = (e) => setReduced(e.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  return reduced;
}

function AnimatedReveal({ children, className = '', delay = 0, y = 22 }) {
  const ref = useRef(null);
  const inView = useInView(ref, { once: true, amount: 0.14 });
  const reduced = usePrefersReducedMotion();

  if (reduced) {
    return <div className={className}>{children}</div>;
  }

  return (
    <motion.div
      ref={ref}
      className={className}
      initial={{ opacity: 0, y }}
      animate={inView ? { opacity: 1, y: 0 } : { opacity: 0, y }}
      transition={{ duration: 0.55, delay, ease: [0.22, 1, 0.36, 1] }}
    >
      {children}
    </motion.div>
  );
}

function CountUp({ to, decimals = 0, prefix = '', suffix = '', durationMs = 1100 }) {
  const ref = useRef(null);
  const inView = useInView(ref, { once: true, amount: 0.2 });
  const reduced = usePrefersReducedMotion();
  const [display, setDisplay] = useState(reduced ? to : 0);

  useEffect(() => {
    if (reduced) {
      setDisplay(to);
      return undefined;
    }
    if (!inView) return undefined;
    let raf = 0;
    const start = performance.now();
    const tick = (now) => {
      const progress = Math.min(1, (now - start) / durationMs);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplay(to * eased);
      if (progress < 1) {
        raf = requestAnimationFrame(tick);
      } else {
        setDisplay(to);
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [durationMs, inView, reduced, to]);

  return (
    <span ref={ref}>
      {prefix}
      {display.toLocaleString('en-US', {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      })}
      {suffix}
    </span>
  );
}

/* ============================================================================
 * 2. MARKET DATA, DUMMY DASHBOARD DATA & LIVE BINANCE WEBSOCKET STORE
 * ============================================================================ */

function buildTimeSeries(pointsCount, startValue, endValue, stepSeconds, volatility = 0.008) {
  const nowSec = Math.floor(Date.now() / 1000);
  const points = [];
  for (let i = 0; i < pointsCount; i += 1) {
    const t = pointsCount > 1 ? i / (pointsCount - 1) : 1;
    const eased = startValue + (endValue - startValue) * Math.pow(t, 0.92);
    const wave = Math.sin(i * 0.42) * volatility * 0.6 + Math.cos(i * 0.91) * volatility * 0.4;
    const val = i === pointsCount - 1 ? endValue : Math.max(0.01, eased * (1 + wave));
    points.push({
      time: nowSec - (pointsCount - 1 - i) * stepSeconds,
      value: Number(val.toFixed(2)),
    });
  }
  return points;
}

const MARKET_ASSETS = {
  BND: {
    symbol: 'BND',
    name: 'BND Coin',
    subtitle: 'Native NAVRIX Platform Token',
    category: 'bnd',
    color: '#f5b82e',
    badgeText: 'B',
    price: 42.83,
    changePct: 8.6,
    feed: 'native-pulse',
    seriesByTf: {
      '1D': buildTimeSeries(48, 39.42, 42.83, 1800, 0.012),
      '7D': buildTimeSeries(56, 36.15, 42.83, 10800, 0.018),
      '1M': buildTimeSeries(60, 29.8, 42.83, 43200, 0.025),
      '3M': buildTimeSeries(72, 22.4, 42.83, 108000, 0.032),
      '1Y': buildTimeSeries(96, 14.9, 42.83, 328500, 0.042),
    },
  },
  BTC: {
    symbol: 'BTC',
    name: 'Bitcoin (BTC)',
    subtitle: 'Digital Gold · Live Binance Feed',
    category: 'crypto',
    color: '#f7931a',
    badgeText: '₿',
    price: 102884.2,
    changePct: 2.48,
    feed: 'binance-ws',
    wsSymbol: 'btcusdt',
    seriesByTf: {
      '1D': buildTimeSeries(48, 100420, 102884.2, 1800, 0.008),
      '7D': buildTimeSeries(56, 97650, 102884.2, 10800, 0.014),
      '1M': buildTimeSeries(60, 91200, 102884.2, 43200, 0.022),
      '3M': buildTimeSeries(72, 81400, 102884.2, 108000, 0.029),
      '1Y': buildTimeSeries(96, 62400, 102884.2, 328500, 0.038),
    },
  },
  ETH: {
    symbol: 'ETH',
    name: 'Ethereum (ETH)',
    subtitle: 'Smart Contract Layer-1 · Live Feed',
    category: 'crypto',
    color: '#627eea',
    badgeText: 'Ξ',
    price: 3482.11,
    changePct: 1.92,
    feed: 'binance-ws',
    wsSymbol: 'ethusdt',
    seriesByTf: {
      '1D': buildTimeSeries(48, 3416.5, 3482.11, 1800, 0.01),
      '7D': buildTimeSeries(56, 3290.0, 3482.11, 10800, 0.016),
      '1M': buildTimeSeries(60, 3040.0, 3482.11, 43200, 0.024),
      '3M': buildTimeSeries(72, 2690.0, 3482.11, 108000, 0.031),
      '1Y': buildTimeSeries(96, 2240.0, 3482.11, 328500, 0.042),
    },
  },
  SOL: {
    symbol: 'SOL',
    name: 'Solana (SOL)',
    subtitle: 'High-Throughput L1 · Live Feed',
    category: 'crypto',
    color: '#14b8a6',
    badgeText: 'S',
    price: 174.2,
    changePct: 3.14,
    feed: 'binance-ws',
    wsSymbol: 'solusdt',
    seriesByTf: {
      '1D': buildTimeSeries(48, 168.9, 174.2, 1800, 0.013),
      '7D': buildTimeSeries(56, 159.4, 174.2, 10800, 0.02),
      '1M': buildTimeSeries(60, 146.0, 174.2, 43200, 0.028),
      '3M': buildTimeSeries(72, 128.0, 174.2, 108000, 0.035),
      '1Y': buildTimeSeries(96, 98.0, 174.2, 328500, 0.045),
    },
  },
  SPX: {
    symbol: 'SPX',
    name: 'S&P 500 Index',
    subtitle: 'US Large-Cap Equities Index',
    category: 'stocks',
    color: '#0f172a',
    badgeText: 'SP',
    price: 6042.18,
    changePct: 0.94,
    feed: 'index-pulse',
    seriesByTf: {
      '1D': buildTimeSeries(48, 5985.8, 6042.18, 1800, 0.004),
      '7D': buildTimeSeries(56, 5932.0, 6042.18, 10800, 0.007),
      '1M': buildTimeSeries(60, 5810.0, 6042.18, 43200, 0.011),
      '3M': buildTimeSeries(72, 5580.0, 6042.18, 108000, 0.015),
      '1Y': buildTimeSeries(96, 4980.0, 6042.18, 328500, 0.022),
    },
  },
  AAPL: {
    symbol: 'AAPL',
    name: 'Apple Inc. (AAPL)',
    subtitle: 'NASDAQ Global Equities',
    category: 'stocks',
    color: '#334155',
    badgeText: 'AA',
    price: 234.65,
    changePct: 1.18,
    feed: 'index-pulse',
    seriesByTf: {
      '1D': buildTimeSeries(48, 231.9, 234.65, 1800, 0.005),
      '7D': buildTimeSeries(56, 226.4, 234.65, 10800, 0.009),
      '1M': buildTimeSeries(60, 219.2, 234.65, 43200, 0.014),
      '3M': buildTimeSeries(72, 208.5, 234.65, 108000, 0.018),
      '1Y': buildTimeSeries(96, 184.0, 234.65, 328500, 0.025),
    },
  },
};

const TICKER_SYMBOLS = ['BND', 'BTC', 'ETH', 'SOL', 'SPX', 'AAPL'];

const INITIAL_LIVE_PRICES = Object.fromEntries(
  Object.values(MARKET_ASSETS).map((a) => [
    a.symbol,
    { price: a.price, changePct: a.changePct, source: a.feed },
  ]),
);

const useLandingMarketStore = create((set) => ({
  livePrices: INITIAL_LIVE_PRICES,
  wsStatus: 'connecting',
  selectedAsset: 'BTC',
  selectedTimeframe: '1M',
  selectedCategory: 'all',
  setLivePrice: (symbol, price, changePct, source = 'binance-ws') =>
    set((state) => ({
      livePrices: {
        ...state.livePrices,
        [symbol]: { price, changePct, source },
      },
    })),
  setWsStatus: (wsStatus) => set({ wsStatus }),
  setSelectedAsset: (selectedAsset) => set({ selectedAsset }),
  setSelectedTimeframe: (selectedTimeframe) => set({ selectedTimeframe }),
  setSelectedCategory: (selectedCategory) => set({ selectedCategory }),
}));

function formatCurrency(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return '$0.00';
  return `$${n.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function useLiveMarketWebSocket() {
  const setLivePrice = useLandingMarketStore((s) => s.setLivePrice);
  const setWsStatus = useLandingMarketStore((s) => s.setWsStatus);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof WebSocket === 'undefined') return undefined;
    let closed = false;
    let ws = null;
    let reconnectTimer = null;

    const connect = () => {
      try {
        setWsStatus('connecting');
        ws = new WebSocket(
          'wss://stream.binance.com:9443/stream?streams=btcusdt@ticker/ethusdt@ticker/solusdt@ticker',
        );
        ws.onopen = () => {
          if (!closed) setWsStatus('connected');
        };
        ws.onmessage = (event) => {
          if (closed) return;
          try {
            const payload = JSON.parse(event.data);
            const d = payload?.data;
            if (!d?.s || !d?.c) return;
            const sym = d.s.replace('USDT', '');
            const price = Number.parseFloat(d.c);
            const pct = Number.parseFloat(d.P);
            if (Number.isFinite(price) && price > 0) {
              setLivePrice(sym, price, Number.isFinite(pct) ? pct : 0, 'binance-ws');
            }
          } catch {
            // ignore malformed websocket ticks
          }
        };
        ws.onerror = () => {
          if (!closed) setWsStatus('simulated');
        };
        ws.onclose = () => {
          if (closed) return;
          setWsStatus('simulated');
          reconnectTimer = window.setTimeout(connect, 18000);
        };
      } catch {
        setWsStatus('simulated');
      }
    };

    connect();

    const pulseId = window.setInterval(() => {
      const current = useLandingMarketStore.getState().livePrices;
      ['BND', 'SPX', 'AAPL'].forEach((sym) => {
        const cur = current[sym];
        if (!cur) return;
        const delta = (Math.random() - 0.48) * 0.0018;
        const nextPrice = Number((cur.price * (1 + delta)).toFixed(2));
        const nextPct = Number((cur.changePct + delta * 12).toFixed(2));
        setLivePrice(sym, nextPrice, nextPct, cur.source);
      });
    }, 5200);

    return () => {
      closed = true;
      window.clearInterval(pulseId);
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      try {
        ws?.close();
      } catch {
        // ignore close errors
      }
    };
  }, [setLivePrice, setWsStatus]);
}

function useMarketOverviewData(assetSymbol, timeframe) {
  return useQuery({
    queryKey: ['navrix-landing-chart', assetSymbol, timeframe],
    queryFn: async () => {
      const asset = MARKET_ASSETS[assetSymbol] || MARKET_ASSETS.BTC;
      const basePoints = asset.seriesByTf[timeframe] || asset.seriesByTf['1M'];
      if (asset.wsSymbol) {
        const intervalMap = {
          '1D': { interval: '30m', limit: 48 },
          '7D': { interval: '4h', limit: 42 },
          '1M': { interval: '1d', limit: 30 },
          '3M': { interval: '1d', limit: 90 },
          '1Y': { interval: '1w', limit: 52 },
        };
        const cfg = intervalMap[timeframe] || intervalMap['1M'];
        try {
          const res = await fetch(
            `https://api.binance.com/api/v3/klines?symbol=${asset.wsSymbol.toUpperCase()}&interval=${cfg.interval}&limit=${cfg.limit}`,
          );
          if (res.ok) {
            const rows = await res.json();
            if (Array.isArray(rows) && rows.length > 5) {
              return rows.map((k) => ({
                time: Math.floor(k[0] / 1000),
                value: Number.parseFloat(k[4]),
              }));
            }
          }
        } catch {
          // graceful offline / fallback series
        }
      }
      return basePoints;
    },
    staleTime: 60000,
    refetchOnWindowFocus: false,
  });
}

/* ============================================================================
 * 3. STATIC PRESENTATION DATA (Dashboard Mockup, Features, Steps, FAQ)
 * ============================================================================ */

const DASHBOARD_TIMEFRAMES = {
  '1D': {
    totalValue: '$12,846.32',
    changeLabel: '+7.83% (24h)',
    invested: '$11,920.00',
    pnl: '+$926.32',
    points: [18, 22, 20, 26, 25, 31, 30, 36, 39, 44, 48],
  },
  '1W': {
    totalValue: '$12,846.32',
    changeLabel: '+11.42% (7d)',
    invested: '$11,530.00',
    pnl: '+$1,316.32',
    points: [14, 16, 19, 17, 24, 28, 26, 33, 37, 42, 49],
  },
  '1M': {
    totalValue: '$12,846.32',
    changeLabel: '+18.65% (30d)',
    invested: '$10,827.00',
    pnl: '+$2,019.32',
    points: [10, 14, 13, 21, 23, 29, 32, 30, 38, 44, 51],
  },
  ALL: {
    totalValue: '$12,846.32',
    changeLabel: '+42.10% (All)',
    invested: '$9,040.00',
    pnl: '+$3,806.32',
    points: [8, 12, 15, 19, 22, 27, 34, 33, 40, 45, 53],
  },
};

const DASHBOARD_HOLDINGS = [
  {
    symbol: 'BND Coin',
    allocation: '32%',
    value: '$4,110.82',
    change: '+8.60%',
    barColor: '#f5b82e',
    spark: '0,16 14,13 28,14 42,8 56,6 70,2',
  },
  {
    symbol: 'Bitcoin (BTC)',
    allocation: '28%',
    value: '$3,596.97',
    change: '+2.48%',
    barColor: '#f7931a',
    spark: '0,15 14,14 28,10 42,11 56,6 70,3',
  },
  {
    symbol: 'Ethereum (ETH)',
    allocation: '18%',
    value: '$2,312.34',
    change: '+1.92%',
    barColor: '#627eea',
    spark: '0,17 14,12 28,13 42,9 56,7 70,4',
  },
  {
    symbol: 'Global Stocks',
    allocation: '22%',
    value: '$2,826.19',
    change: '+1.18%',
    barColor: '#10b981',
    spark: '0,16 14,15 28,12 42,10 56,8 70,5',
  },
];

const FEATURE_BENEFITS = [
  {
    title: 'Grow Your Wealth',
    desc: 'Diversify across global stock indices, BND Coin, and digital assets.',
    icon: BarChart3,
  },
  {
    title: 'Real-Time Insights',
    desc: 'Live institutional-grade charts, alerts, and portfolio telemetry.',
    icon: Zap,
  },
  {
    title: 'Secure & Trusted',
    desc: 'Hardware cold custody, 2FA verification, and continuous audits.',
    icon: ShieldCheck,
  },
  {
    title: 'Flexible Investing',
    desc: 'Start small with fractional allocations or scale with confidence.',
    icon: Layers,
  },
];

const HOW_IT_WORKS_STEPS = [
  {
    step: '1. Create an Account',
    desc: 'Sign up securely in seconds with guided verification and zero hidden lock-ins.',
    icon: UserPlus,
  },
  {
    step: '2. Add Funds',
    desc: 'Deposit seamlessly via verified payment wallets with transparent tracking.',
    icon: Wallet,
  },
  {
    step: '3. Start Investing',
    desc: 'Allocate across stocks, BND Coin, and top crypto assets from one portfolio.',
    icon: TrendingUp,
  },
];

const FAQ_ITEMS = [
  {
    q: 'Is NAVRIX safe and secure to use?',
    a: 'Yes. NAVRIX enforces multi-factor authentication, hardware-backed cold custody segregation, encrypted session handling, and full withdrawal audit trails across user accounts.',
  },
  {
    q: 'Can I invest in both crypto and global stocks from one account?',
    a: 'Yes. Your NAVRIX portfolio tracks global equity benchmarks alongside Bitcoin, Ethereum, Solana, and our native BND Coin inside a unified dashboard.',
  },
  {
    q: 'What are the fees for deposits, trading, and withdrawals?',
    a: 'Account opening is free (0%), verified wallet deposits carry 0% platform markup fees, and spot trading fees start at a transparent flat 0.10%.',
  },
  {
    q: 'How do I deposit funds or request a withdrawal?',
    a: 'Once logged in, select Deposit or Withdraw in your investor portal, follow the verified network wallet instructions, and track approval status live with instant email receipts.',
  },
];

/* ============================================================================
 * 4. TRADINGVIEW LIGHTWEIGHT CHART COMPONENT (Inline)
 * ============================================================================ */

function LiveAssetChart({ data, color }) {
  const containerRef = useRef(null);
  const chartRef = useRef(null);
  const seriesRef = useRef(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return undefined;

    const chart = createChart(el, {
      layout: {
        background: { type: ColorType.Solid, color: '#ffffff' },
        textColor: '#64748b',
        fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, sans-serif',
      },
      grid: {
        vertLines: { color: 'rgba(15, 23, 42, 0.04)' },
        horzLines: { color: 'rgba(15, 23, 42, 0.06)' },
      },
      rightPriceScale: {
        borderVisible: false,
      },
      timeScale: {
        borderVisible: false,
        timeVisible: true,
        secondsVisible: false,
      },
      crosshair: {
        mode: CrosshairMode.Magnet,
        vertLine: {
          color: 'rgba(245, 184, 46, 0.55)',
          style: LineStyle.Dashed,
        },
        horzLine: {
          color: 'rgba(245, 184, 46, 0.55)',
          style: LineStyle.Dashed,
        },
      },
      handleScroll: false,
      handleScale: false,
      width: el.clientWidth,
      height: el.clientHeight || 245,
    });

    const areaSeries = chart.addSeries(AreaSeries, {
      lineColor: color,
      topColor: `${color}3d`,
      bottomColor: `${color}05`,
      lineWidth: 2.5,
    });

    chartRef.current = chart;
    seriesRef.current = areaSeries;

    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.contentRect.width > 0) {
          chart.applyOptions({ width: Math.floor(entry.contentRect.width) });
        }
      }
    });
    ro.observe(el);

    return () => {
      ro.disconnect();
      chart.remove();
      chartRef.current = null;
      seriesRef.current = null;
    };
  }, [color]);

  useEffect(() => {
    if (!seriesRef.current || !Array.isArray(data) || data.length === 0) return;
    seriesRef.current.setData(data);
    chartRef.current?.timeScale().fitContent();
  }, [data]);

  return (
    <div ref={containerRef} className="nv-tv-container" aria-label="Live market price chart" />
  );
}

/* ============================================================================
 * 5. MAIN CONSOLIDATED LANDING PAGE COMPONENT
 * ============================================================================ */

export default function LandingPage() {
  useLiveMarketWebSocket();

  const livePrices = useLandingMarketStore((s) => s.livePrices);
  const wsStatus = useLandingMarketStore((s) => s.wsStatus);
  const selectedAsset = useLandingMarketStore((s) => s.selectedAsset);
  const selectedTimeframe = useLandingMarketStore((s) => s.selectedTimeframe);
  const selectedCategory = useLandingMarketStore((s) => s.selectedCategory);
  const setSelectedAsset = useLandingMarketStore((s) => s.setSelectedAsset);
  const setSelectedTimeframe = useLandingMarketStore((s) => s.setSelectedTimeframe);
  const setSelectedCategory = useLandingMarketStore((s) => s.setSelectedCategory);

  const [mockTab, setMockTab] = useState('Dashboard');
  const [mockTf, setMockTf] = useState('1D');
  const [openFaq, setOpenFaq] = useState(0);

  const reducedMotion = usePrefersReducedMotion();
  const activeAsset = MARKET_ASSETS[selectedAsset] || MARKET_ASSETS.BTC;
  const activeLive = livePrices[activeAsset.symbol] || {
    price: activeAsset.price,
    changePct: activeAsset.changePct,
    source: activeAsset.feed,
  };
  const { data: chartSeries } = useMarketOverviewData(activeAsset.symbol, selectedTimeframe);
  const activeMock = DASHBOARD_TIMEFRAMES[mockTf] || DASHBOARD_TIMEFRAMES['1D'];

  const filteredAssetKeys = useMemo(() => {
    const keys = Object.keys(MARKET_ASSETS);
    if (selectedCategory === 'all') return keys;
    return keys.filter((k) => MARKET_ASSETS[k].category === selectedCategory);
  }, [selectedCategory]);

  const mockSvgPath = useMemo(() => {
    const pts = activeMock.points;
    const width = 320;
    const height = 104;
    const coords = pts.map((v, idx) => {
      const x = (idx / (pts.length - 1)) * width;
      const y = height - ((v - 4) / 52) * (height - 16) - 6;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    });
    const line = `M ${coords.join(' L ')}`;
    const area = `${line} L ${width},${height} L 0,${height} Z`;
    return { line, area };
  }, [activeMock.points]);

  const tickerItems = useMemo(
    () =>
      TICKER_SYMBOLS.map((sym) => {
        const meta = MARKET_ASSETS[sym];
        const live = livePrices[sym] || { price: meta.price, changePct: meta.changePct };
        return { ...meta, price: live.price, changePct: live.changePct };
      }),
    [livePrices],
  );

  return (
    <div className="nv-landing-root">
      {/* Dynamic transparent-at-top -> solid-on-scroll header */}
      <SiteHeader mode="sticky" />

      <main className="nv-landing-main">
        {/* =================================================================
            1 & 2. HERO + LIVE TICKER (Unified One-Screen Above-the-Fold Block)
           ================================================================= */}
        <div className="nv-above-fold">
          <section className="nv-hero" id="top">
            <div className="nv-hero-media" aria-hidden="true">
              <picture>
                <source
                  media="(max-width: 640px)"
                  srcSet="/images/hero-bg-mobile.webp"
                  type="image/webp"
                />
                <source
                  media="(max-width: 1024px)"
                  srcSet="/images/hero-bg-tablet.webp"
                  type="image/webp"
                />
                <source srcSet="/images/hero-bg.webp" type="image/webp" />
                <img
                  src="/images/hero-bg.jpg"
                  alt=""
                  className="nv-hero-img"
                  width="1920"
                  height="1080"
                  fetchPriority="high"
                  decoding="async"
                />
              </picture>
              <div className="nv-hero-scrim" />
            </div>

            <div className="nv-shell">
              <motion.div
                className="nv-hero-content"
                initial={reducedMotion ? false : { opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
              >
                <span className="nv-hero-pill">
                  <Star size={13} fill="currentColor" aria-hidden="true" />
                  Smart Stock Market, BND Coin &amp; Crypto Platform
                </span>

                <h1 className="nv-hero-title">
                  Build your stock &amp; crypto portfolio with{' '}
                  <span className="nv-hero-title-highlight">clarity.</span>
                </h1>

                <p className="nv-hero-subtitle">
                  Invest across global stock market indices, BND Coin, and digital assets from one
                  secure platform designed for speed, precision, and long-term conviction.
                </p>

                <div className="nv-hero-actions">
                  <Link to="/register" className="nv-btn-gold">
                    <span>Get Started Free</span>
                    <ArrowRight size={17} aria-hidden="true" />
                  </Link>
                  <a href="#markets" className="nv-btn-glass">
                    <span>Explore Markets</span>
                  </a>
                </div>

                <div className="nv-hero-trust">
                  <div className="nv-hero-trust-item">
                    <ShieldCheck size={16} className="nv-hero-trust-icon" aria-hidden="true" />
                    <span>Bank-Level Security</span>
                  </div>
                  <div className="nv-hero-trust-item">
                    <Zap size={16} className="nv-hero-trust-icon" aria-hidden="true" />
                    <span>Real-Time Data</span>
                  </div>
                  <div className="nv-hero-trust-item">
                    <Layers size={16} className="nv-hero-trust-icon" aria-hidden="true" />
                    <span>Transparent &amp; Simple Investing</span>
                  </div>
                </div>
              </motion.div>
            </div>
          </section>

          <section className="nv-ticker-section" aria-label="Live market prices">
            <div className="nv-shell">
              <div className="nv-ticker-bar">
                <div className="nv-ticker-status">
                  <span
                    className={`nv-live-dot ${wsStatus !== 'connected' ? 'is-connecting' : ''}`}
                    aria-hidden="true"
                  />
                  <span>{wsStatus === 'connected' ? 'Live Markets' : 'Market Feed'}</span>
                </div>

                <div className="nv-ticker-track-wrap">
                  <div className="nv-ticker-track">
                    {[...tickerItems, ...tickerItems].map((item, idx) => {
                      const isUp = item.changePct >= 0;
                      return (
                        <a
                          key={`${item.symbol}-${idx}`}
                          href="#markets"
                          className="nv-ticker-pill"
                          onClick={() => setSelectedAsset(item.symbol)}
                        >
                          <span
                            className="nv-ticker-badge"
                            style={{ background: item.color }}
                            aria-hidden="true"
                          >
                            {item.badgeText}
                          </span>
                          <span className="nv-ticker-sym">{item.symbol}</span>
                          <span className="nv-ticker-price">{formatCurrency(item.price)}</span>
                          <span className={`nv-ticker-chg ${isUp ? 'up' : 'down'}`}>
                            {isUp ? '+' : ''}
                            {item.changePct.toFixed(2)}%
                          </span>
                        </a>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          </section>
        </div>

        {/* =================================================================
            3. THE SMARTER WAY TO INVEST + USER DASHBOARD MOCKUP
           ================================================================= */}
        <section className="nv-smarter-section" id="platform">
          <div className="nv-shell">
            <div className="nv-smarter-grid">
              {/* Left: Realistic NAVRIX User Dashboard Preview Mockup */}
              <AnimatedReveal className="nv-mockup-stage">
                <div className="nv-mockup-glow" aria-hidden="true" />
                <div className="nv-mockup-frame">
                  <div className="nv-mockup-window">
                    <div className="nv-mockup-topbar">
                      <div className="nv-window-dots" aria-hidden="true">
                        <span className="nv-window-dot" style={{ background: '#ef4444' }} />
                        <span className="nv-window-dot" style={{ background: '#f59e0b' }} />
                        <span className="nv-window-dot" style={{ background: '#10b981' }} />
                      </div>
                      <span className="nv-mockup-url">app.navrix.net/portfolio</span>
                      <span className="nv-mockup-env">
                        <span className="nv-live-dot" aria-hidden="true" />
                        Live Preview
                      </span>
                    </div>

                    <div className="nv-mockup-body">
                      {/* Mockup Left Sidebar */}
                      <aside
                        className="nv-mockup-sidebar"
                        aria-label="Dashboard navigation preview"
                      >
                        <div>
                          <div className="nv-mock-brand">
                            <span className="nv-mock-brand-icon">N</span>
                            <span className="nv-mock-brand-name">NAVRIX</span>
                          </div>
                          <div className="nv-mock-nav-list">
                            {[
                              { id: 'Dashboard', icon: LayoutDashboard },
                              { id: 'Portfolio', icon: PieChart },
                              { id: 'Markets', icon: LineChart },
                              { id: 'Earn', icon: Coins },
                              { id: 'Settings', icon: Settings },
                            ].map((nav) => {
                              const Icon = nav.icon;
                              return (
                                <button
                                  key={nav.id}
                                  type="button"
                                  onClick={() => setMockTab(nav.id)}
                                  className={`nv-mock-nav-item ${mockTab === nav.id ? 'is-active' : ''}`}
                                >
                                  <Icon size={13} aria-hidden="true" />
                                  <span>{nav.id}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div className="nv-mock-sidebar-note">
                          2FA &amp; Cold Custody active across verified investor wallets.
                        </div>
                      </aside>

                      {/* Mockup Main Data Canvas */}
                      <div className="nv-mockup-content">
                        {/* Primary Portfolio KPI Strip */}
                        <div className="nv-mock-kpi-grid">
                          <div className="nv-mock-kpi-card is-primary">
                            <div className="nv-mock-kpi-label">Total Portfolio Value</div>
                            <div className="nv-mock-kpi-val">{activeMock.totalValue}</div>
                            <div className="nv-mock-kpi-delta">
                              <ArrowUpRight size={12} aria-hidden="true" />
                              <span>{activeMock.changeLabel}</span>
                            </div>
                          </div>

                          <div className="nv-mock-kpi-card">
                            <div className="nv-mock-kpi-label">Total Invested</div>
                            <div className="nv-mock-kpi-val">{activeMock.invested}</div>
                            <div className="nv-mock-kpi-delta" style={{ color: '#94a3b8' }}>
                              Verified Principal
                            </div>
                          </div>

                          <div className="nv-mock-kpi-card">
                            <div className="nv-mock-kpi-label">Total Profit / Loss</div>
                            <div className="nv-mock-kpi-val" style={{ color: '#34d399' }}>
                              {activeMock.pnl}
                            </div>
                            <div className="nv-mock-kpi-delta">
                              <Sparkles size={11} aria-hidden="true" />
                              <span>+7.83% Today</span>
                            </div>
                          </div>
                        </div>

                        {/* Portfolio Performance Chart + Allocation Breakdown */}
                        <div className="nv-mock-chart-row">
                          <div className="nv-mock-chart-panel">
                            <div className="nv-mock-panel-head">
                              <span className="nv-mock-panel-title">Portfolio Growth</span>
                              <div className="nv-mock-tf-tabs">
                                {Object.keys(DASHBOARD_TIMEFRAMES).map((tf) => (
                                  <button
                                    key={tf}
                                    type="button"
                                    onClick={() => setMockTf(tf)}
                                    className={`nv-mock-tf-btn ${mockTf === tf ? 'is-active' : ''}`}
                                  >
                                    {tf}
                                  </button>
                                ))}
                              </div>
                            </div>

                            <svg
                              viewBox="0 0 320 104"
                              className="nv-mock-svg-wrap"
                              preserveAspectRatio="none"
                              role="img"
                              aria-label="Sample portfolio performance growth chart"
                            >
                              <defs>
                                <linearGradient id="nvMockAreaFill" x1="0" y1="0" x2="0" y2="1">
                                  <stop offset="0%" stopColor="#10b981" stopOpacity="0.42" />
                                  <stop offset="100%" stopColor="#10b981" stopOpacity="0.02" />
                                </linearGradient>
                              </defs>
                              <path d={mockSvgPath.area} fill="url(#nvMockAreaFill)" />
                              <path
                                d={mockSvgPath.line}
                                fill="none"
                                stroke="#34d399"
                                strokeWidth="2.4"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              />
                            </svg>
                          </div>

                          <div className="nv-mock-alloc-panel">
                            <div className="nv-mock-panel-head">
                              <span className="nv-mock-panel-title">Asset Allocation</span>
                            </div>
                            <div className="nv-mock-alloc-list">
                              {DASHBOARD_HOLDINGS.map((h) => (
                                <div key={h.symbol} className="nv-alloc-row">
                                  <div className="nv-alloc-meta">
                                    <span>{h.symbol}</span>
                                    <span>{h.allocation}</span>
                                  </div>
                                  <div className="nv-alloc-track">
                                    <div
                                      className="nv-alloc-fill"
                                      style={{ width: h.allocation, background: h.barColor }}
                                    />
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        </div>

                        {/* Holdings Mini Trend Strip */}
                        <div className="nv-mock-holdings-grid">
                          {DASHBOARD_HOLDINGS.map((h) => (
                            <div key={h.symbol} className="nv-mock-holding-card">
                              <div className="nv-holding-top">
                                <span className="nv-holding-sym">{h.symbol.split(' ')[0]}</span>
                                <span className="nv-holding-pct">{h.change}</span>
                              </div>
                              <div className="nv-holding-val">{h.value}</div>
                              <svg
                                viewBox="0 0 70 20"
                                className="nv-holding-spark"
                                aria-hidden="true"
                              >
                                <polyline
                                  fill="none"
                                  stroke={h.barColor}
                                  strokeWidth="2"
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  points={h.spark}
                                />
                              </svg>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </AnimatedReveal>

              {/* Right: Copy & Key Capabilities */}
              <AnimatedReveal delay={0.08}>
                <span className="nv-eyebrow">The Smarter Way to Invest</span>
                <h2 className="nv-section-title">One Platform. Multiple Opportunities.</h2>
                <p className="nv-section-copy">
                  Track your entire net worth in real time across BND Coin, leading
                  cryptocurrencies, and global stock market exposures—without fragmented apps or
                  noisy spreadsheets.
                </p>

                <ul className="nv-smarter-bullets">
                  {[
                    'Buy, sell, and hold stocks, BND Coin & crypto seamlessly',
                    'Monitor total invested capital and live P&L performance',
                    'Actionable market trends and allocation analytics',
                    'Designed for transparent, long-term portfolio compounding',
                  ].map((point) => (
                    <li key={point} className="nv-smarter-bullet">
                      <span className="nv-bullet-check" aria-hidden="true">
                        <Check size={13} strokeWidth={3} />
                      </span>
                      <span>{point}</span>
                    </li>
                  ))}
                </ul>
              </AnimatedReveal>
            </div>
          </div>
        </section>

        {/* =================================================================
            4. INVESTMENT FEATURES & BENEFITS (4 CARDS)
           ================================================================= */}
        <section className="nv-features-section" aria-label="Platform capabilities">
          <div className="nv-shell">
            <div className="nv-features-grid">
              {FEATURE_BENEFITS.map((feat, idx) => {
                const Icon = feat.icon;
                return (
                  <AnimatedReveal key={feat.title} delay={idx * 0.06} y={16}>
                    <div className="nv-feature-card">
                      <div className="nv-feature-icon" aria-hidden="true">
                        <Icon size={21} />
                      </div>
                      <div>
                        <h3 className="nv-feature-title">{feat.title}</h3>
                        <p className="nv-feature-desc">{feat.desc}</p>
                      </div>
                    </div>
                  </AnimatedReveal>
                );
              })}
            </div>
          </div>
        </section>

        {/* =================================================================
            5. MARKET OVERVIEW + INTERACTIVE CHART
           ================================================================= */}
        <section className="nv-market-section" id="markets">
          <div className="nv-shell">
            <div className="nv-market-grid">
              <AnimatedReveal>
                <span className="nv-eyebrow">Market Overview</span>
                <h2 className="nv-section-title">Track. Invest. Grow.</h2>
                <p className="nv-section-copy">
                  Switch effortlessly between BND Coin, Bitcoin, Ethereum, Solana, and stock market
                  benchmarks with interactive historical curves and live tick updates.
                </p>

                <div className="nv-cat-row" role="tablist" aria-label="Asset categories">
                  {[
                    { id: 'all', label: 'All Assets' },
                    { id: 'bnd', label: 'BND Coin' },
                    { id: 'crypto', label: 'Crypto' },
                    { id: 'stocks', label: 'Stock Indices' },
                  ].map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      role="tab"
                      aria-selected={selectedCategory === cat.id}
                      className={`nv-cat-btn ${selectedCategory === cat.id ? 'is-active' : ''}`}
                      onClick={() => {
                        setSelectedCategory(cat.id);
                        const matching = Object.keys(MARKET_ASSETS).find(
                          (k) => cat.id === 'all' || MARKET_ASSETS[k].category === cat.id,
                        );
                        if (matching) setSelectedAsset(matching);
                      }}
                    >
                      {cat.label}
                    </button>
                  ))}
                </div>

                <div className="nv-asset-selector-list">
                  {filteredAssetKeys.slice(0, 4).map((sym) => {
                    const meta = MARKET_ASSETS[sym];
                    const live = livePrices[sym] || {
                      price: meta.price,
                      changePct: meta.changePct,
                    };
                    const isUp = live.changePct >= 0;
                    return (
                      <button
                        key={sym}
                        type="button"
                        onClick={() => setSelectedAsset(sym)}
                        className={`nv-asset-row-btn ${selectedAsset === sym ? 'is-active' : ''}`}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                          <span
                            className="nv-ticker-badge"
                            style={{ background: meta.color }}
                            aria-hidden="true"
                          >
                            {meta.badgeText}
                          </span>
                          <div style={{ textAlign: 'left' }}>
                            <div style={{ fontSize: '0.86rem', fontWeight: 800, color: '#0b1324' }}>
                              {meta.name}
                            </div>
                            <div style={{ fontSize: '0.72rem', color: '#64748b' }}>
                              {meta.subtitle}
                            </div>
                          </div>
                        </div>

                        <div style={{ textAlign: 'right' }}>
                          <div
                            style={{
                              fontSize: '0.86rem',
                              fontWeight: 800,
                              color: '#0b1324',
                              fontVariantNumeric: 'tabular-nums',
                            }}
                          >
                            {formatCurrency(live.price)}
                          </div>
                          <div className={`nv-ticker-chg ${isUp ? 'up' : 'down'}`}>
                            {isUp ? '+' : ''}
                            {live.changePct.toFixed(2)}%
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </AnimatedReveal>

              <AnimatedReveal delay={0.08}>
                <div className="nv-chart-card">
                  <div className="nv-chart-header">
                    <div>
                      <div className="nv-chart-asset-meta">
                        <span
                          className="nv-chart-asset-badge"
                          style={{ background: activeAsset.color }}
                          aria-hidden="true"
                        >
                          {activeAsset.badgeText}
                        </span>
                        <div>
                          <div className="nv-chart-asset-name">{activeAsset.name}</div>
                          <div className="nv-chart-asset-type">{activeAsset.subtitle}</div>
                        </div>
                      </div>

                      <div className="nv-chart-price">{formatCurrency(activeLive.price)}</div>
                      <div
                        className={`nv-chart-change ${activeLive.changePct >= 0 ? 'up' : 'down'}`}
                      >
                        <span>
                          {activeLive.changePct >= 0 ? '+' : ''}
                          {activeLive.changePct.toFixed(2)}% (24h)
                        </span>
                      </div>
                    </div>

                    <div className="nv-tf-group" role="group" aria-label="Chart timeframe">
                      {['1D', '7D', '1M', '3M', '1Y'].map((tf) => (
                        <button
                          key={tf}
                          type="button"
                          onClick={() => setSelectedTimeframe(tf)}
                          className={`nv-tf-pill ${selectedTimeframe === tf ? 'is-active' : ''}`}
                        >
                          {tf}
                        </button>
                      ))}
                    </div>
                  </div>

                  <LiveAssetChart
                    data={chartSeries || activeAsset.seriesByTf[selectedTimeframe]}
                    color={activeAsset.changePct >= 0 ? '#10b981' : '#ef4444'}
                  />

                  <div className="nv-chart-foot">
                    <span>
                      Feed:{' '}
                      <strong>
                        {activeAsset.feed === 'binance-ws'
                          ? 'Real-time Binance WebSocket'
                          : 'NAVRIX Index Feed'}
                      </strong>
                    </span>
                    <Link
                      to="/register"
                      style={{
                        color: '#b45309',
                        fontWeight: 700,
                        textDecoration: 'none',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.3rem',
                      }}
                    >
                      <span>Start Investing in {activeAsset.symbol}</span>
                      <ArrowRight size={14} aria-hidden="true" />
                    </Link>
                  </div>
                </div>
              </AnimatedReveal>
            </div>
          </div>
        </section>

        {/* =================================================================
            6. HOW IT WORKS / GETTING STARTED
           ================================================================= */}
        <section className="nv-steps-section" id="how-it-works">
          <div className="nv-shell">
            <AnimatedReveal className="nv-center-head">
              <span className="nv-eyebrow">How It Works</span>
              <h2 className="nv-section-title">Get Started in 3 Simple Steps</h2>
            </AnimatedReveal>

            <div className="nv-steps-grid">
              {HOW_IT_WORKS_STEPS.map((item, idx) => {
                const Icon = item.icon;
                return (
                  <AnimatedReveal key={item.step} delay={idx * 0.08}>
                    <div className="nv-step-card">
                      <div className="nv-step-icon-circle" aria-hidden="true">
                        <Icon size={22} />
                      </div>
                      <div>
                        <h3 className="nv-step-title">{item.step}</h3>
                        <p className="nv-step-desc">{item.desc}</p>
                      </div>
                    </div>
                  </AnimatedReveal>
                );
              })}
            </div>
          </div>
        </section>

        {/* =================================================================
            7. SECURITY & WHY CHOOSE NAVRIX?
           ================================================================= */}
        <section className="nv-why-section" id="security">
          <div className="nv-shell">
            <div className="nv-why-grid">
              <AnimatedReveal>
                <span className="nv-eyebrow">Security &amp; Trust</span>
                <h2 className="nv-section-title">
                  Why Choose <span className="nv-gold-accent">NAVRIX?</span>
                </h2>
                <p className="nv-section-copy">
                  A modern investment architecture engineered for institutional protection, clarity,
                  and multi-asset execution across global markets.
                </p>

                <ul className="nv-why-checklist">
                  {[
                    'Low, predictable 0.10% trading fees with zero hidden spreads',
                    'Hardware cold-storage segregation & 2FA session enforcement',
                    'Full deposit & withdrawal verification with instant alerts',
                    'Unified portfolio covering stocks, BND Coin, and digital assets',
                  ].map((line) => (
                    <li key={line} className="nv-why-check-item">
                      <span className="nv-bullet-check" aria-hidden="true">
                        <Check size={13} strokeWidth={3} />
                      </span>
                      <span>{line}</span>
                    </li>
                  ))}
                </ul>

                <div className="nv-security-pills">
                  <div className="nv-sec-chip">
                    <Lock size={16} color="#b45309" aria-hidden="true" />
                    <span>256-Bit TLS Custody</span>
                  </div>
                  <div className="nv-sec-chip">
                    <ShieldCheck size={16} color="#059669" aria-hidden="true" />
                    <span>2FA Account Guard</span>
                  </div>
                </div>
              </AnimatedReveal>

              <AnimatedReveal delay={0.1}>
                <div className="nv-why-visual-trio">
                  <div className="nv-why-photo-card">
                    <img
                      src="/images/why-coin.webp"
                      alt="Physical gold cryptocurrency coin"
                      loading="lazy"
                      decoding="async"
                      width="360"
                      height="480"
                    />
                    <div className="nv-why-photo-caption">Digital &amp; BND Assets</div>
                  </div>
                  <div className="nv-why-photo-card">
                    <img
                      src="/images/why-bull.webp"
                      alt="Golden bull representing equity growth"
                      loading="lazy"
                      decoding="async"
                      width="360"
                      height="480"
                    />
                    <div className="nv-why-photo-caption">Global Stock Exposure</div>
                  </div>
                  <div className="nv-why-photo-card">
                    <img
                      src="/images/why-candles.webp"
                      alt="Gold market candlestick precision telemetry"
                      loading="lazy"
                      decoding="async"
                      width="360"
                      height="480"
                    />
                    <div className="nv-why-photo-caption">Real-Time Analytics</div>
                  </div>
                </div>
              </AnimatedReveal>
            </div>
          </div>
        </section>

        {/* =================================================================
            8. TRANSPARENT & FAIR FEES
           ================================================================= */}
        <section className="nv-fees-section" id="fees">
          <div className="nv-shell">
            <AnimatedReveal className="nv-fees-card">
              <div className="nv-fees-head">
                <div>
                  <span
                    className="nv-eyebrow"
                    style={{
                      background: 'rgba(245, 184, 46, 0.16)',
                      color: '#fde68a',
                      borderColor: 'rgba(245, 184, 46, 0.35)',
                    }}
                  >
                    Transparent Pricing
                  </span>
                  <h2 className="nv-section-title" style={{ color: '#ffffff' }}>
                    Clear, Institutional Fee Structure
                  </h2>
                </div>
                <p style={{ margin: 0, maxWidth: 420, fontSize: '0.9rem', color: '#cbd5e1' }}>
                  Keep more of your compounding returns with simple, zero-surprise account pricing.
                </p>
              </div>

              <div className="nv-fees-grid">
                <div className="nv-fee-tile">
                  <div className="nv-fee-val">
                    <CountUp to={0.1} decimals={2} suffix="%" />
                  </div>
                  <div className="nv-fee-label">Spot Trading Fee</div>
                  <div className="nv-fee-sub">Flat execution pricing across pairs</div>
                </div>

                <div className="nv-fee-tile">
                  <div className="nv-fee-val">
                    <CountUp to={0} suffix="%" />
                  </div>
                  <div className="nv-fee-label">Account Maintenance</div>
                  <div className="nv-fee-sub">Zero monthly custody charges</div>
                </div>

                <div className="nv-fee-tile">
                  <div className="nv-fee-val">
                    <CountUp to={0} suffix="%" />
                  </div>
                  <div className="nv-fee-label">Deposit Fee</div>
                  <div className="nv-fee-sub">Zero platform deposit markups</div>
                </div>

                <div className="nv-fee-tile">
                  <div className="nv-fee-val">
                    <CountUp to={25400} suffix="+" />
                  </div>
                  <div className="nv-fee-label">Active Investors</div>
                  <div className="nv-fee-sub">Growing global portfolio community</div>
                </div>
              </div>
            </AnimatedReveal>
          </div>
        </section>

        {/* =================================================================
            9. FREQUENTLY ASKED QUESTIONS
           ================================================================= */}
        <section className="nv-faq-section" id="faq">
          <div className="nv-shell">
            <div className="nv-faq-grid">
              <AnimatedReveal>
                <span className="nv-eyebrow">FAQ</span>
                <h2 className="nv-section-title">Frequently Asked Questions</h2>
                <p className="nv-section-copy">
                  Find clear answers to common questions about NAVRIX accounts, asset coverage,
                  fees, and security controls.
                </p>
                <div style={{ marginTop: '1.25rem' }}>
                  <Link
                    to="/contact"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.4rem',
                      fontSize: '0.9rem',
                      fontWeight: 700,
                      color: '#b45309',
                      textDecoration: 'none',
                    }}
                  >
                    <span>Need dedicated desk assistance? Contact Support</span>
                    <ArrowRight size={15} aria-hidden="true" />
                  </Link>
                </div>
              </AnimatedReveal>

              <AnimatedReveal delay={0.08} className="nv-faq-list">
                {FAQ_ITEMS.map((item, idx) => {
                  const isOpen = openFaq === idx;
                  return (
                    <div key={item.q} className={`nv-faq-item ${isOpen ? 'is-open' : ''}`}>
                      <button
                        type="button"
                        className="nv-faq-btn"
                        aria-expanded={isOpen}
                        onClick={() => setOpenFaq(isOpen ? -1 : idx)}
                      >
                        <span>{item.q}</span>
                        {isOpen ? (
                          <Minus size={18} className="nv-faq-icon" aria-hidden="true" />
                        ) : (
                          <Plus size={18} className="nv-faq-icon" aria-hidden="true" />
                        )}
                      </button>

                      <AnimatePresence initial={false}>
                        {isOpen && (
                          <motion.div
                            initial={{ height: 0, opacity: 0 }}
                            animate={{ height: 'auto', opacity: 1 }}
                            exit={{ height: 0, opacity: 0 }}
                            transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                            style={{ overflow: 'hidden' }}
                          >
                            <div className="nv-faq-answer">{item.a}</div>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                  );
                })}
              </AnimatedReveal>
            </div>
          </div>
        </section>

        {/* =================================================================
            10. FINAL CTA HORIZON BANNER
           ================================================================= */}
        <section className="nv-cta-section">
          <div className="nv-shell">
            <AnimatedReveal className="nv-cta-banner">
              <img
                src="/images/cta-horizon.webp"
                alt=""
                className="nv-cta-bg"
                loading="lazy"
                decoding="async"
                width="1600"
                height="480"
                aria-hidden="true"
              />
              <div className="nv-cta-scrim" aria-hidden="true" />

              <div className="nv-cta-inner">
                <h2 className="nv-cta-title">Start Your Investment Journey Today</h2>
                <p className="nv-cta-copy">
                  Join thousands of investors building diversified stock, BND Coin, and digital
                  asset portfolios with NAVRIX.
                </p>
                <Link to="/register" className="nv-btn-gold">
                  <span>Get Started Now</span>
                  <ArrowRight size={17} aria-hidden="true" />
                </Link>
              </div>
            </AnimatedReveal>
          </div>
        </section>
      </main>

      {/* =================================================================
          11. FOOTER
         ================================================================= */}
      <SiteFooter hideTopCta />
    </div>
  );
}
