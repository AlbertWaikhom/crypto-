'use client';

import * as React from 'react';
import { ChevronDown, ChevronRight, Network, Search } from 'lucide-react';
import { formatUsdt } from '@navrix/ui';
import styles from '../referrals.module.css';

function TreeNode({ node, depth = 0, searchQuery = '', expandedMap, onToggle }) {
  const children = node.children || [];
  const matches =
    !searchQuery ||
    node.name?.toLowerCase().includes(searchQuery) ||
    node.publicUid?.toLowerCase().includes(searchQuery) ||
    `l${node.level}`.includes(searchQuery);

  const hasMatchingDescendant = (curr) =>
    (curr.children || []).some(
      (c) =>
        c.name?.toLowerCase().includes(searchQuery) ||
        c.publicUid?.toLowerCase().includes(searchQuery) ||
        `l${c.level}`.includes(searchQuery) ||
        hasMatchingDescendant(c),
    );

  if (searchQuery && !matches && !hasMatchingDescendant(node)) {
    return null;
  }

  const isExpanded = searchQuery ? true : expandedMap[node.publicUid] !== false;

  return (
    <div style={{ marginLeft: depth > 0 ? '1rem' : 0 }}>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.07] bg-[#07080b]/80 px-3 py-2">
        <div className="flex items-center gap-2 min-w-0">
          {children.length > 0 ? (
            <button
              type="button"
              onClick={() => onToggle(node.publicUid)}
              aria-label={isExpanded ? 'Collapse member branch' : 'Expand member branch'}
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-white/10 bg-white/[0.04] text-slate-300 hover:bg-white/[0.08]"
            >
              {isExpanded ? (
                <ChevronDown className="h-3.5 w-3.5" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5" />
              )}
            </button>
          ) : (
            <span className="inline-block h-2 w-2 rounded-full bg-amber-400/60 mx-2 shrink-0" />
          )}
          <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
            L{node.level}
          </span>
          <span className="truncate text-xs sm:text-sm font-semibold text-slate-100">
            {node.name}
          </span>
          <span className="font-mono text-[11px] text-slate-400">{node.publicUid}</span>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs">
          <span className="text-slate-400">
            Volume:{' '}
            <span className="font-mono font-semibold text-slate-200">
              ${formatUsdt(node.totalInvested ?? node.totalInvestedUsdt ?? 0)} USDT
            </span>
          </span>
          <span className="text-slate-400">
            Earned:{' '}
            <span className="font-mono font-semibold text-emerald-400">
              $
              {formatUsdt(
                node.totalCommissionGeneratedForYou ?? node.commissionEarnedFromUserUsdt ?? 0,
              )}{' '}
              USDT
            </span>
          </span>
        </div>
      </div>

      {children.length > 0 && isExpanded ? (
        <div className="border-l border-white/[0.08] pl-2.5">
          {children.map((child) => (
            <TreeNode
              key={`${child.publicUid}-${child.level}`}
              node={child}
              depth={depth + 1}
              searchQuery={searchQuery}
              expandedMap={expandedMap}
              onToggle={onToggle}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function MyNetworkOverview({ breakdown = [], hierarchy = [] }) {
  const [showTree, setShowTree] = React.useState(false);
  const [treeSearch, setTreeSearch] = React.useState('');
  const [expandedMap, setExpandedMap] = React.useState({});

  const bucketCounts = React.useMemo(() => {
    const byLevel = new Map(
      (breakdown || []).map((b) => [
        Number(b.level),
        Number(b.referralsCount ?? b.usersCount ?? 0),
      ]),
    );
    const l1 = byLevel.get(1) || 0;
    const l2_3 = (byLevel.get(2) || 0) + (byLevel.get(3) || 0);
    const l4_5 = (byLevel.get(4) || 0) + (byLevel.get(5) || 0);
    const l6_10 =
      (byLevel.get(6) || 0) +
      (byLevel.get(7) || 0) +
      (byLevel.get(8) || 0) +
      (byLevel.get(9) || 0) +
      (byLevel.get(10) || 0);
    return [
      { label: 'Level 1', count: l1 },
      { label: 'Level 2 - 3', count: l2_3 },
      { label: 'Level 4 - 5', count: l4_5 },
      { label: 'Level 6 - 10', count: l6_10 },
    ];
  }, [breakdown]);

  const handleToggleNode = React.useCallback((uid) => {
    setExpandedMap((prev) => ({
      ...prev,
      [uid]: prev[uid] === false ? true : false,
    }));
  }, []);

  const hasMembers = (hierarchy || []).length > 0;

  return (
    <section className={`${styles.card} overflow-hidden`} aria-label="My Network Overview">
      <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5">
        <div className="flex items-center gap-2.5">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-amber-500/10 border border-amber-400/25 text-amber-400">
            <Network className="h-3.5 w-3.5" />
          </span>
          <h2 className="text-sm sm:text-base font-semibold text-slate-100">
            My Network (Level 1 - 10)
          </h2>
        </div>

        {hasMembers ? (
          <button
            type="button"
            onClick={() => setShowTree((v) => !v)}
            className="text-xs font-semibold text-amber-300 hover:text-amber-200 cursor-pointer"
          >
            {showTree ? 'Hide Network Tree' : `View Network Tree (${hierarchy.length})`}
          </button>
        ) : null}
      </div>

      <div className={styles.networkStrip}>
        {bucketCounts.map((cell) => (
          <div key={cell.label} className={styles.networkCell}>
            <div className="text-xs font-medium text-slate-400">{cell.label}</div>
            <div className="mt-1.5 text-xl font-bold font-mono text-slate-50">{cell.count}</div>
            <div className="mt-0.5 text-[11px] text-slate-500">Referrals</div>
          </div>
        ))}
      </div>

      {hasMembers && showTree ? (
        <div className="border-t border-white/[0.08] p-4 bg-[#0a0c12]">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div
              className={`${styles.inputSurface} flex items-center gap-2 px-3 py-1.5 w-full sm:w-72`}
            >
              <Search className="h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={treeSearch}
                onChange={(e) => setTreeSearch(e.target.value)}
                placeholder="Filter member name, UID, or level..."
                className="w-full bg-transparent text-xs text-slate-200 outline-none"
              />
            </div>
          </div>
          <div className="max-h-96 overflow-y-auto pr-1">
            {hierarchy.map((node) => (
              <TreeNode
                key={node.publicUid}
                node={node}
                searchQuery={treeSearch.trim().toLowerCase()}
                expandedMap={expandedMap}
                onToggle={handleToggleNode}
              />
            ))}
          </div>
        </div>
      ) : null}
    </section>
  );
}
