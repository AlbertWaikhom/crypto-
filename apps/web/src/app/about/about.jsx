'use client';

import * as React from 'react';
import Link from 'next/link';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowRight,
  Award,
  Check,
  CheckCircle2,
  Coins,
  Cpu,
  Globe,
  Layers,
  Lock,
  ShieldCheck,
  TrendingUp,
  Users,
  XCircle,
  Zap,
} from 'lucide-react';
import { BRAND_CONFIG } from '@navrix/config';
import { SiteFooter } from '../../components/SiteFooter';
import { SiteHeader } from '../../components/SiteHeader';
import styles from './about.module.css';

/* ============================================================================
 * VERIFIED INSTITUTIONAL DATA (Strict Adherence to NAVRIX Content)
 * ============================================================================ */

const HERO_STATS = [
  { value: '25,000+', label: 'Global Users', icon: Users },
  { value: '8 Entities', label: 'Autonomous Models', icon: Layers },
  { value: '60+', label: 'Jurisdictions', icon: Globe },
  { value: '100%', label: 'Ledger Solvency', icon: ShieldCheck },
];

const ECOSYSTEM_ENTITIES = [
  {
    name: 'Systematic Algo',
    entities: 'Botxp · Tradex0.3',
    icon: Cpu,
  },
  {
    name: 'Autonomous Hedge',
    entities: 'ARB24x5 Neutral',
    icon: TrendingUp,
  },
  {
    name: 'Hybrid & Prop',
    entities: 'Novex · Funded Master',
    icon: Layers,
  },
  {
    name: 'Signals & Academy',
    entities: 'Blaze · Stockarth · Finup',
    icon: Award,
  },
];

const LEDGER_STREAM_ROWS = [
  {
    type: 'CREDIT',
    ref: 'DEP-20261107 · BEP-20 Verified',
    amount: '+10,000.00000000',
    positive: true,
  },
  {
    type: 'ALLOC',
    ref: 'INV-ARB24X5 · Vault Lock',
    amount: '-5,000.00000000',
    positive: false,
  },
  {
    type: 'YIELD',
    ref: 'YLD-00492 · Cycle Settlement',
    amount: '+412.50000000',
    positive: true,
  },
];

const SERPO_PILLARS = [
  {
    letter: 'S',
    title: 'Strategy Framework',
    short: 'Decoupled quantitative logic per entity',
    headline: 'Zero Single-Model Dependency Across Market Regimes',
    desc: 'Every company in the NAVRIX ecosystem maintains a self-contained quantitative thesis—ranging from semi-automated MT5 momentum (Botxp, Tradex0.3) to 24/5 correlation hedging (ARB24x5) and duration-matched pools (Novex Portfolio).',
    checks: [
      'Independent signal generation & parameter governance',
      'No shared strategy black-box across separate entities',
      'Designed to withstand macroeconomic regime rotations',
      'Enforced across all platform treasury & settlement operations',
    ],
  },
  {
    letter: 'E',
    title: 'Execution Model',
    short: 'Autonomous brokerage bridges & routing',
    headline: 'Dedicated Execution Conduits & Session Stability',
    desc: 'Execution venues, liquidity bridges, and latency thresholds are configured natively by each operating entity to match its order-flow profile—eliminating cross-desk queue congestion.',
    checks: [
      'Institutional MT5 bridges & direct market routing',
      'Zero discretionary trade execution by NAVRIX Gateway',
      '24/5 continuous session telemetry across global hubs',
    ],
  },
  {
    letter: 'R',
    title: 'Risk Structure',
    short: 'Ring-fenced drawdown & escrow caps',
    headline: 'Strict Liability Isolation & Circuit Breakers',
    desc: 'Risk exposure is strictly ring-fenced within each participating model. Drawdowns or volatility events in an aggressive tactical sleeve never spill over into hedge or pooled capital mandates.',
    checks: [
      'Zero cross-entity commingling of liabilities or margin',
      'Entity-level equity circuit breakers & stop governance',
      'Atomic escrow locking on all outbound USDT withdrawals',
    ],
  },
  {
    letter: 'P',
    title: 'Performance Reporting',
    short: 'Append-only double-entry ledger proofs',
    headline: 'Immutable Row-Locked Accounting (0.00000000 Variance)',
    desc: 'Within the NAVRIX Investor Portal, balances are never overwritten in place. Every verified BEP-20 deposit, vault lock, yield accrual, and payout creates an auditable double-entry credit or debit.',
    checks: [
      'Continuous Master Admin wallet-to-ledger reconciliation',
      '66-character BSC transaction hash verification trail',
      'Transparent cycle reporting aligned with each entity model',
    ],
  },
  {
    letter: 'O',
    title: 'Operational Policies',
    short: 'Transparent legal & eligibility boundaries',
    headline: 'Clear Contractual Scope & Participant Due Diligence',
    desc: 'Each ecosystem company publishes independent participation terms, lock-up schedules, and risk disclosures—empowering allocators to evaluate every engine on its own merits.',
    checks: [
      'Explicit separation between infrastructure & capital management',
      'Mandatory risk disclosure visibility prior to onboarding',
      'Dedicated compliance & institutional relations desk',
    ],
  },
];

const EVOLUTION_PHASES = [
  {
    phase: 'PHASE 01',
    title: 'Systematic Execution Foundations',
    period: 'Algorithmic Core',
    summary:
      'Established structured semi-automated and high-performance trading architectures (Botxp & Tradex0.3) built around disciplined MT5 execution and monitored drawdown caps.',
  },
  {
    phase: 'PHASE 02',
    title: 'Autonomous Hedge & Pooled Vaults',
    period: 'Capital Resilience',
    summary:
      'Expanded into 24/5 delta-balanced hedge automation (ARB24x5) and duration-tiered hybrid capital pools (Novex Portfolio) for passive USDT allocators.',
  },
  {
    phase: 'PHASE 03',
    title: 'Funded Talent & Practitioner Academies',
    period: 'Global Reach (25,000+)',
    summary:
      'Integrated meritocratic prop evaluations (Funded Master), real-time macro intelligence (Volatility Blaze), and live cohorts (Stockarth Academy & Finup Global).',
  },
  {
    phase: 'PHASE 04',
    title: 'Unified Sovereign BEP-20 Gateway',
    period: 'Current Architecture',
    summary:
      'Consolidated onboarding, deterministic USR-xxxx BEP-20 USDT deposit routing, and row-locked double-entry MySQL solvency verification under one sovereign portal.',
  },
];

const WHAT_WE_ENABLE = [
  'Unified sovereign identity (USR-xxxx) and BEP-20 USDT deposit verification',
  'Append-only double-entry ledger visibility with 0.00000000 reconciliation variance',
  'Structured discovery across 8 independent trading, hedge, prop, and academy entities',
  'Atomic escrow-locked withdrawal workflows with verified BSC transaction hashes',
  'Standardized S.E.R.P.O. transparency and mandatory risk disclosure frameworks',
];

const WHAT_WE_NEVER_DO = [
  'Directly execute discretionary client trades or commingle cross-entity liabilities',
  'Overwrite wallet balances without an immutable double-entry audit record',
  'Promise fixed, risk-free, or guaranteed investment returns across market regimes',
  'Act as a commercial fiat bank or provide unlicensed personal investment advice',
  'Obscure independent entity terms, lock-up horizons, or drawdown parameters',
];

const PHILOSOPHY_CARDS = [
  {
    num: '01',
    title: 'Regimes Shift Constantly',
    body: 'Global liquidity cycles alternate between directional momentum, range compression, and macro shocks—demanding multi-model adaptability.',
  },
  {
    num: '02',
    title: 'Single Strategies Break',
    body: 'Relying on a single trading algorithm exposes capital to tail-risk vulnerability when market microstructure changes.',
  },
  {
    num: '03',
    title: 'Isolation Builds Longevity',
    body: 'Ring-fencing independent strategy companies prevents operational or risk contagion across uncorrelated sleeves.',
  },
  {
    num: '04',
    title: 'Proof Replaces Trust',
    body: 'Cryptographic BEP-20 transaction hashes and double-entry ledger reconciliation turn solvency into verifiable math.',
  },
];

export default function AboutPage() {
  const [activeSerpoIdx, setActiveSerpoIdx] = React.useState(0);
  const [phaseIdx, setPhaseIdx] = React.useState(3);

  const activeSerpo = SERPO_PILLARS[activeSerpoIdx] || SERPO_PILLARS[0];
  const activePhase = EVOLUTION_PHASES[phaseIdx] || EVOLUTION_PHASES[3];

  return (
    <div className={styles.pageRoot}>
      {/* SECTION 1 — Solid Dark-Navy Institutional Navbar (No Transparent Mode) */}
      <SiteHeader mode="sticky" />

      <main className={styles.mainContent}>
        {/* =================================================================
            SECTION 2 — INSTITUTIONAL HERO + STATISTICS STRIP
           ================================================================= */}
        <section className={styles.heroSection}>
          <div className={styles.heroMedia} aria-hidden="true">
            <picture>
              <source
                media="(max-width: 640px)"
                srcSet="/images/about-hero-mobile.webp"
                type="image/webp"
              />
              <source srcSet="/images/about-hero.webp" type="image/webp" />
              <img
                src="/images/about-hero.jpg"
                alt=""
                className={styles.heroImg}
                width="1920"
                height="1080"
                fetchPriority="high"
                decoding="async"
              />
            </picture>
            <div className={styles.heroScrim} />
          </div>

          <div className={styles.shell}>
            <motion.div
              className={styles.heroContent}
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.55 }}
            >
              <span className={styles.eyebrowDark}>
                INSTITUTIONAL ARCHITECTURE &amp; GOVERNANCE
              </span>

              <h1 className={styles.heroTitle}>
                The Sovereign Gateway Behind Eight Specialized Financial{' '}
                <span className={styles.goldText}>Ecosystems.</span>
              </h1>

              <p className={styles.heroDesc}>
                We believe the future of digital wealth is not a single strategy—it is an ecosystem
                of decoupled systems. {BRAND_CONFIG.name} engineers the non-custodial routing,
                double-entry ledger accounting, and governance standards that connect 25,000+ global
                participants with specialized financial entities.
              </p>
            </motion.div>
          </div>
        </section>

        {/* Horizontal 4-Card Statistics Strip */}
        <div className={styles.statsStripWrap}>
          <div className={styles.shell}>
            <div className={styles.statsGrid}>
              {HERO_STATS.map((stat) => {
                const Icon = stat.icon;
                return (
                  <div key={stat.label} className={styles.statCard}>
                    <div className={styles.statIconTile} aria-hidden="true">
                      <Icon size={20} />
                    </div>
                    <div>
                      <div className={styles.statValue}>{stat.value}</div>
                      <div className={styles.statLabel}>{stat.label}</div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* =================================================================
            SECTION 3 — SOVEREIGN GATEWAY ARCHITECTURE (3-COLUMN)
           ================================================================= */}
        <section className={styles.archSection} aria-label="Sovereign Gateway Architecture">
          <div className={styles.shell}>
            <div className={styles.archGrid}>
              {/* Left — 3D Layered Gateway Visualization */}
              <div className={styles.gatewayVisualCard}>
                <div className={styles.gatewayPillsCol}>
                  <div className={styles.gatewayNodePill}>
                    <span className={styles.gatewayNodeIcon} aria-hidden="true">
                      <ShieldCheck size={15} />
                    </span>
                    <div>
                      <div className={styles.gatewayNodeTitle}>Ring-Fenced Gateway Topology</div>
                      <div className={styles.gatewayNodeSub}>Isolated entity boundaries</div>
                    </div>
                  </div>

                  <div className={styles.gatewayNodePill}>
                    <span className={styles.gatewayNodeIcon} aria-hidden="true">
                      <Lock size={15} />
                    </span>
                    <div>
                      <div className={styles.gatewayNodeTitle}>Zero Cross-Entity Commingling</div>
                      <div className={styles.gatewayNodeSub}>Segregated liability sleeves</div>
                    </div>
                  </div>

                  <div className={styles.gatewayNodePill}>
                    <span className={styles.gatewayNodeIcon} aria-hidden="true">
                      <Zap size={15} />
                    </span>
                    <div>
                      <div className={styles.gatewayNodeTitle}>BEP-20 USDT</div>
                      <div className={styles.gatewayNodeSub}>USR-xxxx Sovereign ID</div>
                    </div>
                  </div>
                </div>

                <div className={styles.gatewayStackCol}>
                  <div className={styles.gatewayLogoOrb} aria-hidden="true">
                    <img
                      src="/brand/logo-mark.png"
                      alt=""
                      width="28"
                      height="28"
                      loading="lazy"
                      decoding="async"
                    />
                  </div>
                  <div className={styles.gatewayCylinderTier}>SOVEREIGN GATEWAY</div>
                  <div className={styles.gatewayCylinderCore}>NAVRIX CORE</div>
                  <div className={styles.gatewayCylinderLedger}>Double-Entry Audit Ledger</div>
                  <div className={styles.gatewayStackFooter}>Non-Custodial Orchestration</div>
                </div>
              </div>

              {/* Middle — Eight Ecosystem Entities */}
              <div className={styles.entitiesCol}>
                {ECOSYSTEM_ENTITIES.map((ent) => {
                  const Icon = ent.icon;
                  return (
                    <div key={ent.name} className={styles.entityCard}>
                      <div className={styles.entityIconBox} aria-hidden="true">
                        <Icon size={18} />
                      </div>
                      <div>
                        <div className={styles.entityName}>{ent.name}</div>
                        <div className={styles.entityList}>{ent.entities}</div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Right — Append-Only Ledger Stream */}
              <div className={styles.ledgerCard}>
                <div className={styles.ledgerHead}>
                  <div className={styles.entityIconBox} aria-hidden="true">
                    <Coins size={18} />
                  </div>
                  <div>
                    <div className={styles.ledgerTitle}>Append-Only Ledger Stream</div>
                    <div className={styles.ledgerStatus}>
                      <span className={styles.ledgerDot} aria-hidden="true" />
                      <span>0.00000000 Variance</span>
                    </div>
                  </div>
                </div>

                <div className={styles.ledgerList}>
                  {LEDGER_STREAM_ROWS.map((row) => (
                    <div
                      key={row.ref}
                      className={`${styles.ledgerRow} ${
                        row.positive ? styles.ledgerRowCredit : styles.ledgerRowAlloc
                      }`}
                    >
                      <div className={styles.ledgerRowLeft}>
                        <span
                          className={`${styles.ledgerBadge} ${
                            row.positive ? styles.ledgerBadgeCredit : styles.ledgerBadgeAlloc
                          }`}
                        >
                          {row.type}
                        </span>
                        <span className={styles.ledgerRef}>{row.ref}</span>
                      </div>
                      <span className={row.positive ? styles.ledgerAmtPos : styles.ledgerAmtNeg}>
                        {row.amount}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* =================================================================
            SECTION 4 — S.E.R.P.O. GOVERNANCE STANDARD
           ================================================================= */}
        <section id="serpo" className={styles.serpoSection}>
          <div className={styles.shell}>
            <div className={styles.serpoTopSplit}>
              <div>
                <span className={styles.eyebrow}>S.E.R.P.O. GOVERNANCE STANDARD</span>
                <h2 className={styles.sectionTitle}>Five Pillars of Operational Separation</h2>
                <p className={styles.sectionSubtitle}>
                  Select any pillar of our S.E.R.P.O. framework to inspect how {BRAND_CONFIG.name}{' '}
                  enforces strict structural boundaries across every ecosystem company.
                </p>
              </div>

              <div
                className={styles.serpoPillarStrip}
                role="tablist"
                aria-label="S.E.R.P.O. Pillars"
              >
                {SERPO_PILLARS.map((item, idx) => {
                  const active = idx === activeSerpoIdx;
                  return (
                    <button
                      key={item.letter}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setActiveSerpoIdx(idx)}
                      className={`${styles.serpoCardTab} ${
                        active ? styles.serpoCardTabActive : ''
                      }`}
                    >
                      <span className={styles.serpoLetterCircle}>{item.letter}</span>
                      <div className={styles.serpoTabTitle}>{item.title}</div>
                      <div className={styles.serpoTabShort}>{item.short}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            <AnimatePresence mode="wait">
              <motion.div
                key={activeSerpo.letter}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.2 }}
                className={styles.serpoDetailCard}
              >
                <div className={styles.serpoArtworkFrame}>
                  <img
                    src="/images/about-serpo-chart.webp"
                    alt="Quantitative market architecture curve"
                    loading="lazy"
                    decoding="async"
                    width="480"
                    height="360"
                  />
                </div>

                <div>
                  <span className={styles.serpoPillarTag}>
                    Pillar {activeSerpo.letter} · {activeSerpo.title}
                  </span>
                  <h3 className={styles.serpoDetailHeading}>{activeSerpo.headline}</h3>
                  <p className={styles.serpoDetailDesc}>{activeSerpo.desc}</p>
                </div>

                <div className={styles.serpoRightCol}>
                  <ul className={styles.serpoCheckList}>
                    {activeSerpo.checks.map((chk) => (
                      <li key={chk} className={styles.serpoCheckItem}>
                        <span className={styles.goldCheckBadge} aria-hidden="true">
                          <Check size={11} strokeWidth={3} />
                        </span>
                        <span>{chk}</span>
                      </li>
                    ))}
                  </ul>

                  <Link href="/investments" className={styles.btnGoldCompact}>
                    <span>Explore Vault Plans</span>
                    <ArrowRight size={15} aria-hidden="true" />
                  </Link>
                </div>
              </motion.div>
            </AnimatePresence>
          </div>
        </section>

        {/* =================================================================
            SECTION 5 — ECOSYSTEM ROADMAP & EVOLUTION
           ================================================================= */}
        <section className={styles.roadmapSection}>
          <div className={styles.shell}>
            <div className={styles.roadmapTopSplit}>
              <div>
                <span className={styles.eyebrow}>ECOSYSTEM ROADMAP &amp; EVOLUTION</span>
                <h2 className={styles.sectionTitle}>How We Built a Multi-Engine Standard</h2>
                <p className={styles.sectionSubtitle}>
                  From specialized algorithmic trading desks to a unified BEP-20 sovereign wealth
                  gateway serving 25,000+ global participants.
                </p>
              </div>

              <div className={styles.timelineTrack} role="tablist" aria-label="Ecosystem phases">
                {EVOLUTION_PHASES.map((item, idx) => {
                  const isActive = idx === phaseIdx;
                  return (
                    <button
                      key={item.phase}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      onClick={() => setPhaseIdx(idx)}
                      className={`${styles.timelineStepBtn} ${isActive ? styles.isActive : ''}`}
                    >
                      <span className={styles.timelineNodeDot} aria-hidden="true">
                        <span className={styles.timelineNodeInner} />
                      </span>
                      <div>
                        <div className={styles.timelinePhaseTag}>{item.phase}</div>
                        <div className={styles.timelinePhaseTitle}>{item.title}</div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className={styles.roadmapBanner}>
              <img
                src="/images/about-mountain-banner.webp"
                alt=""
                className={styles.bannerBgImg}
                loading="lazy"
                decoding="async"
                width="1800"
                height="480"
                aria-hidden="true"
              />
              <div className={styles.bannerScrim} aria-hidden="true" />
              <div className={styles.bannerInner}>
                <span className={styles.eyebrowDark}>
                  {activePhase.phase} · {activePhase.period}
                </span>
                <h3 className={styles.bannerTitle}>{activePhase.title}</h3>
                <p className={styles.bannerCopy}>{activePhase.summary}</p>
              </div>
            </div>
          </div>
        </section>

        {/* =================================================================
            SECTION 6 — GATEWAY SPECIFICATION
           ================================================================= */}
        <section className={styles.specSection}>
          <div className={styles.shell}>
            <div className={styles.specGrid}>
              <div className={styles.specHeaderCol}>
                <span className={styles.eyebrow}>GATEWAY SPECIFICATION</span>
                <h2 className={styles.sectionTitle}>Clear Institutional Boundaries</h2>
                <p className={styles.sectionSubtitle}>
                  Absolute clarity on what {BRAND_CONFIG.name} Platform orchestrates versus what
                  remains strictly decoupled at the entity level.
                </p>
              </div>

              {/* Panel A — Orchestrated Capabilities */}
              <div className={styles.specPanelGreen}>
                <div className={styles.specPanelTitleGreen}>
                  <CheckCircle2 size={18} color="#059669" aria-hidden="true" />
                  <span>What {BRAND_CONFIG.name} Gateway Orchestrates</span>
                </div>
                <ul className={styles.specList}>
                  {WHAT_WE_ENABLE.map((item) => (
                    <li key={item} className={styles.specListItem}>
                      <CheckCircle2
                        size={16}
                        color="#059669"
                        style={{ flexShrink: 0, marginTop: '2px' }}
                        aria-hidden="true"
                      />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>

              {/* Panel B — Prohibited Non-Custodial Guardrails */}
              <div className={styles.specPanelRed}>
                <div className={styles.specPanelTitleRed}>
                  <XCircle size={18} color="#dc2626" aria-hidden="true" />
                  <span>Strict Non-Custodial Guardrails</span>
                </div>
                <ul className={styles.specList}>
                  {WHAT_WE_NEVER_DO.map((item) => (
                    <li key={item} className={styles.specListItem}>
                      <XCircle
                        size={16}
                        color="#dc2626"
                        style={{ flexShrink: 0, marginTop: '2px' }}
                        aria-hidden="true"
                      />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </section>

        {/* =================================================================
            SECTION 7 — FOUNDATIONAL PRINCIPLES
           ================================================================= */}
        <section className={styles.philSection}>
          <div className={styles.shell}>
            <div className={styles.philHeaderSplit}>
              <div>
                <span className={styles.eyebrow}>FOUNDATIONAL PRINCIPLES</span>
                <h2 className={styles.sectionTitle}>Our Quantitative Philosophy</h2>
              </div>

              <div className={styles.philGrid}>
                {PHILOSOPHY_CARDS.map((card) => (
                  <div key={card.num} className={styles.philCard}>
                    <div className={styles.philHeadRow}>
                      <span className={styles.philNumBadge}>{card.num}</span>
                      <div className={styles.philCardTitle}>{card.title}</div>
                    </div>
                    <p className={styles.philCardBody}>{card.body}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* =================================================================
            SECTION 8 — SOVEREIGN WEALTH CTA BANNER
           ================================================================= */}
        <section className={styles.ctaSection}>
          <div className={styles.shell}>
            <div className={styles.ctaBanner}>
              <img
                src="/images/about-mountain-banner.webp"
                alt=""
                className={styles.bannerBgImg}
                loading="lazy"
                decoding="async"
                width="1800"
                height="480"
                aria-hidden="true"
              />
              <div className={styles.bannerScrim} aria-hidden="true" />

              <div className={styles.ctaCopy}>
                <span className={styles.eyebrowDark}>Sovereign Wealth Infrastructure</span>
                <h2 className={styles.ctaHeading}>
                  Deploy Capital Across Decoupled Quantitative &amp; Hedge Engines
                </h2>
                <p className={styles.ctaDesc}>
                  Dedicated USR-xxxx BEP-20 USDT treasury routing, row-locked double-entry MySQL
                  accounting, and eight specialized market ecosystems under one roof.
                </p>
              </div>

              <div className={styles.ctaActions}>
                <Link href="/register" className={styles.btnGoldCompact}>
                  <span>Open Sovereign Account</span>
                  <ArrowRight size={15} aria-hidden="true" />
                </Link>
                <Link href="/contact" className={styles.ctaOutlineBtn}>
                  <span>Institutional Desk</span>
                </Link>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* SECTION 9 — Institutional Footer */}
      <SiteFooter hideTopCta />
    </div>
  );
}
