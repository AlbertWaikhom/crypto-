'use client';

import * as React from 'react';
import Link from 'next/link';
import { motion } from 'framer-motion';
import {
  AlertCircle,
  ArrowRight,
  Building2,
  CheckCircle2,
  Coins,
  GitBranch,
  GraduationCap,
  Handshake,
  Layers,
  Mail,
  MapPin,
  Send,
  ShieldCheck,
  Sparkles,
  User,
  Zap,
} from 'lucide-react';
import { BRAND_CONFIG } from '@navrix/config';
import { apiRequest } from '../../lib/api';
import { SiteFooter } from '../../components/SiteFooter';
import { SiteHeader } from '../../components/SiteHeader';
import styles from './contact.module.css';

const SPECIALIZED_DESKS = [
  {
    title: 'Institutional & Treasury',
    subtitle: 'Private Treasury Routing',
    desc: 'High-volume BEP-20 USDT onboarding, bespoke multi-engine sleeves, and private treasury routing.',
    email: 'institutional@navrixplatform.com',
    icon: Coins,
  },
  {
    title: 'BD & Integration',
    subtitle: 'Ecosystem Partnerships',
    desc: 'Independent algorithmic desks, brokerage bridges, and liquidity providers applying for S.E.R.P.O. onboarding.',
    email: 'partners@navrixplatform.com',
    icon: Handshake,
  },
  {
    title: 'Legal & Audit',
    subtitle: 'Compliance & Governance',
    desc: 'Double-entry solvency documentation, entity separation inquiries, and jurisdictional due diligence.',
    email: 'compliance@navrixplatform.com',
    icon: ShieldCheck,
  },
  {
    title: 'Cohort Support',
    subtitle: 'Academy & Prop Relations',
    desc: 'Regional educational partnerships, Funded Master cohort programs, and institutional mentorship.',
    email: 'academy@navrixplatform.com',
    icon: GraduationCap,
  },
];

const PARTICIPANT_PROFILES = [
  { value: 'Private / Family Treasury', label: 'Private / Family Office Treasury' },
  { value: 'Individual USDT Allocator', label: 'Individual USDT Allocator' },
  { value: 'Trading Engine / Quant Team', label: 'Independent Trading Engine / Quant Desk' },
  { value: 'Prop Trader / Educator', label: 'Proprietary Trader / Academy Partner' },
];

const ROUTING_DESKS = [
  { value: 'Institutional Treasury Onboarding', label: 'Institutional Treasury Onboarding' },
  { value: 'Ecosystem Partnerships', label: 'Ecosystem Partnerships' },
  { value: 'Compliance & Governance', label: 'Compliance & Governance' },
  { value: 'Academy & Prop Relations', label: 'Academy & Prop Relations' },
];

const CORRIDORS = [
  'London · European Desk',
  'Dubai · MENA / DIFC',
  'Singapore · APAC Hub',
  'New York · Americas',
  'Frankfurt · Continental EU',
  'Mumbai · Equities & FX',
];

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export default function ContactPage() {
  const [name, setName] = React.useState('');
  const [email, setEmail] = React.useState('');
  const [profile, setProfile] = React.useState(PARTICIPANT_PROFILES[0].value);
  const [scope, setScope] = React.useState(ROUTING_DESKS[0].value);
  const [message, setMessage] = React.useState('');
  const [websiteTrap, setWebsiteTrap] = React.useState('');

  const [fieldErrors, setFieldErrors] = React.useState({});
  const [serverError, setServerError] = React.useState('');
  const [loading, setLoading] = React.useState(false);
  const [submittedTicket, setSubmittedTicket] = React.useState(null);

  const validateForm = () => {
    const errors = {};
    const trimmedName = name.trim();
    const trimmedEmail = email.trim();
    const trimmedMessage = message.trim();

    if (trimmedName.length < 2) {
      errors.name = 'Please enter your full name (minimum 2 characters).';
    }
    if (!EMAIL_PATTERN.test(trimmedEmail)) {
      errors.email = 'Please enter a valid work or treasury email address.';
    }
    if (trimmedMessage.length < 15) {
      errors.message = 'Please provide brief mandate details (minimum 15 characters).';
    }
    return errors;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (loading) return;

    setServerError('');
    const errors = validateForm();
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setLoading(true);
    try {
      const data = await apiRequest('/contact/inquiries', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          email: email.trim().toLowerCase(),
          profile,
          scope,
          message: message.trim(),
          website: websiteTrap,
        }),
      });

      setSubmittedTicket(data);
      setName('');
      setEmail('');
      setMessage('');
      setWebsiteTrap('');
      setFieldErrors({});
    } catch (err) {
      setServerError(
        err?.message ||
          'Unable to dispatch your inquiry at this moment. Please retry or email the desk directly.',
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className={styles.pageRoot}>
      <SiteHeader mode="sticky" tone="light" />

      <main className={styles.mainContent}>
        <section className={styles.heroSection}>
          <div className={styles.heroMedia} aria-hidden="true">
            <picture>
              <source srcSet="/images/contact-hero.webp" type="image/webp" />
              <img
                src="/images/contact-hero.jpg"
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
              className={styles.heroCopy}
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5 }}
            >
              <span className={styles.eyebrowGold}>
                <Sparkles size={13} aria-hidden="true" />
                <span>INSTITUTIONAL RELATIONS &amp; ONBOARDING</span>
              </span>

              <h1 className={styles.heroTitle}>
                Connect With the {BRAND_CONFIG.name}{' '}
                <span className={styles.goldHighlight}>Ecosystem Desk.</span>
              </h1>

              <p className={styles.heroDesc}>
                Reach our specialized onboarding, entity integration, and governance teams—whether
                you are structuring a multi-engine USDT treasury or integrating an autonomous
                financial company.
              </p>

              <div className={styles.slaPill}>
                <Zap size={14} color="#b45309" aria-hidden="true" />
                <span>&lt; 24h Desk SLA</span>
              </div>
            </motion.div>
          </div>
        </section>

        <section className={styles.desksSection} aria-label="Specialized Contact Desks">
          <div className={styles.shell}>
            <div className={styles.desksGrid}>
              {SPECIALIZED_DESKS.map((desk) => {
                const Icon = desk.icon;
                return (
                  <div key={desk.title} className={styles.deskCard}>
                    <div>
                      <div className={styles.deskIconBox} aria-hidden="true">
                        <Icon size={20} />
                      </div>
                      <h2 className={styles.deskTitle}>{desk.title}</h2>
                      <div className={styles.deskSubtitle}>{desk.subtitle}</div>
                      <p className={styles.deskDesc}>{desk.desc}</p>
                    </div>

                    <a href={`mailto:${desk.email}`} className={styles.deskMailLink}>
                      <Mail
                        size={14}
                        color="#b45309"
                        style={{ flexShrink: 0 }}
                        aria-hidden="true"
                      />
                      <span>{desk.email}</span>
                    </a>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        <section id="inquiry-form" className={styles.formSection}>
          <div className={styles.shell}>
            <div className={styles.formSplitGrid}>
              {/* Left Column — Functional Routed Form */}
              <div className={styles.formPanel}>
                <span className={styles.eyebrowGold}>Direct Routing Dispatch</span>
                <h2 className={styles.sectionTitle}>Submit an Institutional Brief</h2>
                <p className={styles.sectionCopy}>
                  Inquiries are routed directly to the designated relations desk within one business
                  day.
                </p>

                <div role="status" aria-live="polite">
                  {submittedTicket && (
                    <div className={styles.ticketSuccessBox}>
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '0.55rem',
                          fontWeight: 700,
                          fontSize: '0.95rem',
                          color: '#065f46',
                        }}
                      >
                        <CheckCircle2 size={19} color="#059669" aria-hidden="true" />
                        <span>Dispatch Logged · Reference {submittedTicket.referenceCode}</span>
                      </div>
                      <p
                        style={{
                          margin: '0.55rem 0 0.9rem',
                          fontSize: '0.86rem',
                          lineHeight: 1.55,
                          color: '#064e3b',
                        }}
                      >
                        Thank you, <strong>{submittedTicket.name}</strong>. Your{' '}
                        <strong>{submittedTicket.scope}</strong> brief has been routed to{' '}
                        <strong>{submittedTicket.deskEmail}</strong>. Keep reference{' '}
                        <code>{submittedTicket.referenceCode}</code> for priority follow-up.
                      </p>
                      <button
                        type="button"
                        className={styles.btnLightOutline}
                        onClick={() => setSubmittedTicket(null)}
                      >
                        Submit Another Inquiry
                      </button>
                    </div>
                  )}
                </div>

                {!submittedTicket && (
                  <form onSubmit={handleSubmit} noValidate className={styles.formRows}>
                    {serverError && (
                      <div className={styles.formErrorAlert} role="alert">
                        <AlertCircle size={17} style={{ flexShrink: 0, marginTop: '2px' }} />
                        <span>{serverError}</span>
                      </div>
                    )}

                    {/* Honeypot Anti-Spam Trap */}
                    <div className={styles.honeypotField} aria-hidden="true">
                      <label htmlFor="website-company">Website</label>
                      <input
                        id="website-company"
                        name="website"
                        type="text"
                        tabIndex={-1}
                        autoComplete="off"
                        value={websiteTrap}
                        onChange={(e) => setWebsiteTrap(e.target.value)}
                      />
                    </div>

                    <div className={styles.twoColFields}>
                      <div className={styles.fieldGroup}>
                        <label htmlFor="contact-name" className={styles.fieldLabel}>
                          Full Name
                        </label>
                        <div className={styles.inputWrap}>
                          <User size={15} className={styles.fieldIcon} aria-hidden="true" />
                          <input
                            id="contact-name"
                            name="name"
                            type="text"
                            required
                            value={name}
                            onChange={(e) => {
                              setName(e.target.value);
                              if (fieldErrors.name) {
                                setFieldErrors((prev) => ({ ...prev, name: undefined }));
                              }
                            }}
                            placeholder="Alice Mercer"
                            className={`${styles.inputControl} ${
                              fieldErrors.name ? styles.inputErrorBorder : ''
                            }`}
                          />
                        </div>
                        {fieldErrors.name && (
                          <span className={styles.inlineFieldError}>{fieldErrors.name}</span>
                        )}
                      </div>

                      <div className={styles.fieldGroup}>
                        <label htmlFor="contact-email" className={styles.fieldLabel}>
                          Work or Treasury Email
                        </label>
                        <div className={styles.inputWrap}>
                          <Mail size={15} className={styles.fieldIcon} aria-hidden="true" />
                          <input
                            id="contact-email"
                            name="email"
                            type="email"
                            required
                            value={email}
                            onChange={(e) => {
                              setEmail(e.target.value);
                              if (fieldErrors.email) {
                                setFieldErrors((prev) => ({ ...prev, email: undefined }));
                              }
                            }}
                            placeholder="alice@institution.com"
                            className={`${styles.inputControl} ${
                              fieldErrors.email ? styles.inputErrorBorder : ''
                            }`}
                          />
                        </div>
                        {fieldErrors.email && (
                          <span className={styles.inlineFieldError}>{fieldErrors.email}</span>
                        )}
                      </div>
                    </div>

                    <div className={styles.twoColFields}>
                      <div className={styles.fieldGroup}>
                        <label htmlFor="contact-profile" className={styles.fieldLabel}>
                          Participant Profile
                        </label>
                        <div className={styles.inputWrap}>
                          <Building2 size={15} className={styles.fieldIcon} aria-hidden="true" />
                          <select
                            id="contact-profile"
                            name="profile"
                            value={profile}
                            onChange={(e) => setProfile(e.target.value)}
                            className={styles.selectControl}
                          >
                            {PARTICIPANT_PROFILES.map((item) => (
                              <option key={item.value} value={item.value}>
                                {item.label}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <div className={styles.fieldGroup}>
                        <label htmlFor="contact-scope" className={styles.fieldLabel}>
                          Routing Desk
                        </label>
                        <div className={styles.inputWrap}>
                          <GitBranch size={15} className={styles.fieldIcon} aria-hidden="true" />
                          <select
                            id="contact-scope"
                            name="scope"
                            value={scope}
                            onChange={(e) => setScope(e.target.value)}
                            className={styles.selectControl}
                          >
                            {ROUTING_DESKS.map((item) => (
                              <option key={item.value} value={item.value}>
                                {item.label}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                    </div>

                    <div className={styles.fieldGroup}>
                      <label htmlFor="contact-message" className={styles.fieldLabel}>
                        Mandate or Partnership Brief
                      </label>
                      <div className={styles.inputWrap} style={{ alignItems: 'flex-start' }}>
                        <Layers
                          size={15}
                          className={styles.fieldIcon}
                          style={{ top: '0.9rem' }}
                          aria-hidden="true"
                        />
                        <textarea
                          id="contact-message"
                          name="message"
                          required
                          value={message}
                          onChange={(e) => {
                            setMessage(e.target.value);
                            if (fieldErrors.message) {
                              setFieldErrors((prev) => ({ ...prev, message: undefined }));
                            }
                          }}
                          placeholder="Share your allocation horizon, preferred ecosystem engines, or integration specifications..."
                          className={`${styles.textareaControl} ${
                            fieldErrors.message ? styles.inputErrorBorder : ''
                          }`}
                        />
                      </div>
                      {fieldErrors.message && (
                        <span className={styles.inlineFieldError}>{fieldErrors.message}</span>
                      )}
                    </div>

                    <button type="submit" disabled={loading} className={styles.submitBtn}>
                      <Send size={15} aria-hidden="true" />
                      <span>
                        {loading ? 'Dispatching Inquiry...' : 'Dispatch Inquiry to Ecosystem Desk'}
                      </span>
                      <ArrowRight size={15} aria-hidden="true" />
                    </button>
                  </form>
                )}
              </div>

              {/* Right Column — NAVRIX Globe & Brand Visual */}
              <div className={styles.globeVisualCard}>
                <img
                  src="/images/contact-form-globe.webp"
                  alt="NAVRIX global digital network over alpine mountain peaks"
                  className={styles.globeArtworkImg}
                  loading="lazy"
                  decoding="async"
                  width="920"
                  height="760"
                />

                <div className={styles.globeBottomOverlay}>
                  <div className={styles.globeEmblemBadge}>
                    <img
                      src="/brand/logo-mark.png"
                      alt=""
                      width="32"
                      height="32"
                      loading="lazy"
                      decoding="async"
                    />
                    <div>
                      <div
                        style={{
                          fontSize: '0.8rem',
                          fontWeight: 800,
                          letterSpacing: '0.06em',
                          color: '#fde68a',
                        }}
                      >
                        NAVRIX GATEWAY DESK
                      </div>
                      <div style={{ fontSize: '0.7rem', color: 'rgba(226, 232, 240, 0.85)' }}>
                        Verified BEP-20 Treasury &amp; Partner Routing
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* =================================================================
            SECTION 5 — 24/5 GLOBAL CORRIDOR COVERAGE
           ================================================================= */}
        <section className={styles.corridorSection}>
          <div className={styles.shell}>
            <div className={styles.corridorGridWrap}>
              <div>
                <span className={styles.eyebrowGold}>24/5 Global Corridor Coverage</span>
                <h2 className={styles.sectionTitle}>
                  Our coordination desks align with major international liquidity sessions across
                  Europe, MENA, Asia-Pacific, and the Americas.
                </h2>
              </div>

              <div className={styles.corridorPillsGrid}>
                {CORRIDORS.map((corridor) => (
                  <div key={corridor} className={styles.corridorPill}>
                    <MapPin
                      size={15}
                      color="#b45309"
                      style={{ flexShrink: 0 }}
                      aria-hidden="true"
                    />
                    <span>{corridor}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* =================================================================
            SECTION 6 — INDEPENDENT ENTITY SUPPORT BANNER
           ================================================================= */}
        <section className={styles.entitySupportSection}>
          <div className={styles.shell}>
            <div className={styles.entitySupportCard}>
              <div className={styles.entitySupportLeft}>
                <div className={styles.deskIconBox} style={{ marginBottom: 0 }} aria-hidden="true">
                  <Layers size={21} />
                </div>
                <div>
                  <h2 className={styles.deskTitle} style={{ fontSize: '1.08rem' }}>
                    Independent Entity Support
                  </h2>
                  <p
                    className={styles.sectionCopy}
                    style={{ marginTop: '0.3rem', fontSize: '0.86rem' }}
                  >
                    {BRAND_CONFIG.name} operates as an ecosystem gateway. For strategy-specific MT5
                    credentials, prop challenge rules, or live Zoom schedules, you can also access
                    each operating company directly through our Marketplace.
                  </p>
                </div>
              </div>

              <div className={styles.entitySupportActions}>
                <Link href="/about" className={styles.btnGoldPill}>
                  <span>Ecosystem Marketplace</span>
                  <ArrowRight size={15} aria-hidden="true" />
                </Link>
                <Link href="/risk-disclosure" className={styles.btnLightOutline}>
                  <span>Risk Disclosure</span>
                </Link>
              </div>
            </div>
          </div>
        </section>

        {/* =================================================================
            SECTION 7 — SOVEREIGN WEALTH INFRASTRUCTURE CTA BANNER
           ================================================================= */}
        <section className={styles.ctaSection}>
          <div className={styles.shell}>
            <div className={styles.ctaBanner}>
              <img
                src="/images/about-mountain-banner.webp"
                alt=""
                className={styles.ctaBgImg}
                loading="lazy"
                decoding="async"
                width="1800"
                height="480"
                aria-hidden="true"
              />
              <div className={styles.ctaScrim} aria-hidden="true" />

              <div className={styles.ctaCopy}>
                <span className={styles.ctaEyebrowDark}>Sovereign Wealth Infrastructure</span>
                <h2 className={styles.ctaHeading}>
                  Deploy Capital Across Decoupled{' '}
                  <span className={styles.goldHighlight}>Quantitative &amp; Hedge Engines</span>
                </h2>
                <p className={styles.ctaDesc}>
                  Dedicated USR-xxxx BEP-20 USDT treasury routing, row-locked double-entry MySQL
                  accounting, and eight specialized market ecosystems under one roof.
                </p>
              </div>

              <div className={styles.ctaActions}>
                <Link href="/register" className={styles.btnGoldPill}>
                  <span>Open Sovereign Account</span>
                  <ArrowRight size={15} aria-hidden="true" />
                </Link>
                <a href="#inquiry-form" className={styles.ctaDarkOutlineBtn}>
                  <span>Institutional Desk</span>
                </a>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* SECTION 8 — INSTITUTIONAL FOOTER */}
      <SiteFooter hideTopCta />
    </div>
  );
}
