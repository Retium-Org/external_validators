import { useState, useEffect, useMemo } from 'react';
import { useValidator } from '../../context/ValidatorContext';
import { getWalletInfo, getWalletRewards, getBlockValidators, getBlock, getTransaction } from '../../api/rpc';
import type { WalletInfo } from '../../api/rpc';
import type { WalletRewardsResponse, RewardEvent } from '../../types';

async function fetchWorkerTxIds(blockId: number, workerId: string): Promise<string[]> {
  // Strategy 1: GET /api/block/{id}/validators (RAM: fast, has tx_id per proof)
  try {
    const data = await getBlockValidators(blockId);
    if (data) {
      const workers = data.validators?.workers || [];
      const txIds: string[] = workers
        .filter((w: { validator_id: string; tx_id?: string }) => w.validator_id === workerId && w.tx_id)
        .map((w: { tx_id: string }) => w.tx_id);
      if (txIds.length > 0) return txIds;
    }
  } catch { /* fall through to strategy 2 */ }

  // Strategy 2: Block was pruned from RAM. Fetch block TXs, then check each TX detail
  // GET /api/block/{id} has DB fallback -> get TX list
  // GET /api/transaction/{tx_id} has DB fallback -> check validators_paid for this worker
  try {
    const blockData = await getBlock(blockId);
    if (!blockData) return [];
    const txList: { tx_id: string }[] = blockData.transactions || [];
    if (txList.length === 0) return [];

    const matched: string[] = [];
    // Check each TX to see if this worker was paid for it
    const checks = txList.map(async (tx) => {
      try {
        const txData = await getTransaction(tx.tx_id);
        if (!txData) return;
        const paidWorkers: { validator_id: string }[] = txData.validators_paid?.workers || [];
        if (paidWorkers.some(w => w.validator_id === workerId)) {
          matched.push(tx.tx_id);
        }
      } catch { /* skip this TX */ }
    });
    await Promise.all(checks);
    return matched;
  } catch {
    return [];
  }
}

type RewardTab = 'all' | 'work' | 'pie';

export default function EarningsPanel() {
  const { activeValidator } = useValidator();
  const walletId = activeValidator?.wallet_id || null;
  const [wallet, setWallet] = useState<WalletInfo | null>(null);
  const [rewards, setRewards] = useState<RewardEvent[]>([]);
  const [totalRewards, setTotalRewards] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [txIdCache, setTxIdCache] = useState<Record<string, string[]>>({});
  const [loadingIds, setLoadingIds] = useState<Set<string>>(new Set());
  const [loadingMore, setLoadingMore] = useState(false);
  const [activeTab, setActiveTab] = useState<RewardTab>('all');

  const toggleExpand = async (reward: RewardEvent) => {
    const id = reward.event_id;
    if (expandedIds.has(id)) {
      setExpandedIds(prev => { const n = new Set(prev); n.delete(id); return n; });
      return;
    }

    setExpandedIds(prev => new Set(prev).add(id));

    if (!txIdCache[id]) {
      setLoadingIds(prev => new Set(prev).add(id));
      const txIds = await fetchWorkerTxIds(reward.block_id, reward.recipient);
      setTxIdCache(prev => ({ ...prev, [id]: txIds }));
      setLoadingIds(prev => { const n = new Set(prev); n.delete(id); return n; });
    }
  };

  useEffect(() => {
    if (!walletId) return;

    const fetchData = async () => {
      try {
        const [walletInfo, rewardsData] = await Promise.all([
          getWalletInfo(walletId).catch(() => null),
          getWalletRewards(walletId, 20).catch(() => null),
        ]);

        if (walletInfo) setWallet(walletInfo);
        if (rewardsData) {
          setRewards((rewardsData as WalletRewardsResponse).rewards || []);
          setTotalRewards((rewardsData as WalletRewardsResponse).total_count || 0);
        }
        setError(null);
      } catch (err) {
        setError('Failed to fetch earnings data. Is the node running?');
      }
    };

    fetchData();
    const interval = setInterval(fetchData, 30000);
    return () => clearInterval(interval);
  }, [walletId]);

  const loadMore = async () => {
    if (!walletId || loadingMore) return;
    setLoadingMore(true);
    try {
      const data = await getWalletRewards(walletId, 20, rewards.length);
      if (data) {
        const moreRewards = (data as WalletRewardsResponse).rewards || [];
        if (moreRewards.length > 0) {
          setRewards(prev => [...prev, ...moreRewards]);
        }
      }
    } catch (err) {
      // ignore
    } finally {
      setLoadingMore(false);
    }
  };

  // Compute totals and filtered list
  const { workRewards, pieRewards, workTotal, pieTotal, filteredRewards } = useMemo(() => {
    const work = rewards.filter(r => r.reward_type === 'WorkerValidation' || r.reward_type === 'SuitFinalization');
    const pie = rewards.filter(r => r.reward_type === 'PieHolderShare');
    const sumRtm = (arr: RewardEvent[]) => arr.reduce((sum, r) => sum + parseFloat(r.amount_rtm || '0'), 0);

    let filtered = rewards;
    if (activeTab === 'work') filtered = work;
    if (activeTab === 'pie') filtered = pie;

    return {
      workRewards: work,
      pieRewards: pie,
      workTotal: sumRtm(work),
      pieTotal: sumRtm(pie),
      filteredRewards: filtered,
    };
  }, [rewards, activeTab]);

  const tabStyle = (tab: RewardTab) => ({
    padding: '8px 16px',
    fontSize: '12px',
    fontWeight: 'bold' as const,
    cursor: 'pointer' as const,
    borderBottom: activeTab === tab ? '2px solid #4ade80' : '2px solid transparent',
    color: activeTab === tab ? '#e5e7eb' : '#6b7280',
    backgroundColor: 'transparent',
    border: 'none',
    borderBottomWidth: '2px',
    borderBottomStyle: 'solid' as const,
    borderBottomColor: activeTab === tab ? '#4ade80' : 'transparent',
    transition: 'all 0.15s',
  });

  return (
    <div>
      {/* Balance card */}
      <div style={{
        backgroundColor: '#0a0a0a',
        borderRadius: '8px',
        padding: '20px',
        border: '1px solid #374151',
        marginBottom: '20px',
        display: 'flex',
        gap: '40px',
        flexWrap: 'wrap',
      }}>
        <div>
          <div style={{ color: '#6b7280', fontSize: '12px', marginBottom: '4px' }}>RTM BALANCE</div>
          <div style={{ color: '#4ade80', fontSize: '28px', fontWeight: 'bold' }}>
            {wallet?.balance_rtm || '0'} RTM
          </div>
        </div>
        <div>
          <div style={{ color: '#6b7280', fontSize: '12px', marginBottom: '4px' }}>SEATS</div>
          <div style={{ color: '#a78bfa', fontSize: '28px', fontWeight: 'bold' }}>
            {(wallet?.seats?.Worker?.held ?? 0) + (wallet?.seats?.Suit?.held ?? 0)}
          </div>
        </div>
        <div>
          <div style={{ color: '#6b7280', fontSize: '12px', marginBottom: '4px' }}>TOTAL REWARDS</div>
          <div style={{ color: '#facc15', fontSize: '28px', fontWeight: 'bold' }}>
            {totalRewards}
          </div>
        </div>
      </div>

      {/* Reward summary cards */}
      <div style={{
        display: 'flex',
        gap: '16px',
        marginBottom: '20px',
        flexWrap: 'wrap',
      }}>
        <div style={{
          flex: 1,
          minWidth: '200px',
          backgroundColor: '#0a0a0a',
          borderRadius: '8px',
          padding: '16px',
          border: '1px solid #1e3a5f44',
        }}>
          <div style={{ color: '#6b7280', fontSize: '11px', marginBottom: '4px' }}>VALIDATOR WORK REWARDS</div>
          <div style={{ color: '#60a5fa', fontSize: '22px', fontWeight: 'bold' }}>
            {workTotal.toFixed(6)} RTM
          </div>
          <div style={{ color: '#4b5563', fontSize: '11px', marginTop: '4px' }}>
            {workRewards.length} reward{workRewards.length !== 1 ? 's' : ''} (loaded)
          </div>
        </div>
        <div style={{
          flex: 1,
          minWidth: '200px',
          backgroundColor: '#0a0a0a',
          borderRadius: '8px',
          padding: '16px',
          border: '1px solid #4ade8022',
        }}>
          <div style={{ color: '#6b7280', fontSize: '11px', marginBottom: '4px' }}>HOLDING REWARDS</div>
          <div style={{ color: '#4ade80', fontSize: '22px', fontWeight: 'bold' }}>
            {pieTotal.toFixed(6)} RTM
          </div>
          <div style={{ color: '#4b5563', fontSize: '11px', marginTop: '4px' }}>
            {pieRewards.length} reward{pieRewards.length !== 1 ? 's' : ''} (loaded)
          </div>
        </div>
      </div>

      {/* Tabs + Recent rewards */}
      <div style={{
        backgroundColor: '#0a0a0a',
        borderRadius: '8px',
        border: '1px solid #374151',
        overflow: 'hidden',
      }}>
        {/* Tab bar */}
        <div style={{
          display: 'flex',
          borderBottom: '1px solid #1f2937',
          padding: '0 8px',
        }}>
          <button onClick={() => setActiveTab('all')} style={tabStyle('all')}>
            ALL ({rewards.length})
          </button>
          <button onClick={() => setActiveTab('work')} style={tabStyle('work')}>
            VALIDATOR WORK ({workRewards.length})
          </button>
          <button onClick={() => setActiveTab('pie')} style={tabStyle('pie')}>
            HOLDING ({pieRewards.length})
          </button>
        </div>

        {filteredRewards.length === 0 ? (
          <div style={{ padding: '20px', textAlign: 'center', color: '#6b7280', fontSize: '14px' }}>
            {rewards.length === 0
              ? 'No rewards yet. Keep your node running to earn rewards.'
              : `No ${activeTab === 'work' ? 'validator work' : 'holding'} rewards yet.`
            }
          </div>
        ) : (
          <div style={{ maxHeight: '400px', overflow: 'auto' }}>
            {filteredRewards.map((r, i) => {
              const isExpanded = expandedIds.has(r.event_id);
              const isWorker = r.reward_type === 'WorkerValidation' || r.reward_type === 'SuitFinalization';
              const isLoading = loadingIds.has(r.event_id);
              const cachedTxIds = txIdCache[r.event_id];

              return (
                <div key={r.event_id || i} style={{ borderBottom: '1px solid #111' }}>
                  <div
                    style={{
                      padding: '10px 16px',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      fontSize: '13px',
                      cursor: isWorker ? 'pointer' : 'default',
                    }}
                    onClick={() => isWorker && toggleExpand(r)}
                  >
                    <div style={{ display: 'flex', alignItems: 'center' }}>
                      {isWorker ? (
                        <span style={{
                          color: '#60a5fa',
                          fontSize: '10px',
                          marginRight: '6px',
                          display: 'inline-block',
                          width: '12px',
                          transition: 'transform 0.15s',
                          transform: isExpanded ? 'rotate(90deg)' : 'rotate(0deg)',
                          userSelect: 'none',
                        }}>
                          {'\u25B6'}
                        </span>
                      ) : (
                        <span style={{ width: '18px', display: 'inline-block' }} />
                      )}
                      <span style={{
                        padding: '2px 6px',
                        backgroundColor: isWorker ? '#3b82f622' : '#4ade8022',
                        color: isWorker ? '#60a5fa' : '#4ade80',
                        borderRadius: '3px',
                        fontSize: '11px',
                        marginRight: '8px',
                      }}>
                        {r.reward_type}
                      </span>
                      <span style={{ color: '#6b7280' }}>Tick {r.tick} / Block {r.block_id}</span>
                      {r.tx_validations != null && (
                        <span style={{ color: '#9ca3af', fontSize: '11px', marginLeft: '8px' }}>
                          ({r.tx_validations} TX{r.tx_validations !== 1 ? 's' : ''})
                        </span>
                      )}
                    </div>
                    <div style={{ color: '#4ade80', fontFamily: 'monospace' }}>
                      +{r.amount_rtm} RTM
                    </div>
                  </div>

                  {/* Collapsible TX IDs dropdown */}
                  {isExpanded && isWorker && (
                    <div style={{
                      padding: '6px 16px 12px 36px',
                      backgroundColor: '#0d1117',
                      borderTop: '1px solid #1e3a5f44',
                    }}>
                      {isLoading ? (
                        <div style={{ fontSize: '11px', color: '#6b7280' }}>Loading TX IDs...</div>
                      ) : cachedTxIds && cachedTxIds.length > 0 ? (
                        <>
                          <div style={{ fontSize: '10px', color: '#6b7280', marginBottom: '6px' }}>
                            Validated Transaction IDs:
                          </div>
                          {cachedTxIds.map((txId, txIdx) => (
                            <div
                              key={txId}
                              style={{
                                fontFamily: 'monospace',
                                fontSize: '11px',
                                color: '#60a5fa',
                                padding: '4px 8px',
                                backgroundColor: '#1e3a5f22',
                                borderRadius: '3px',
                                marginBottom: txIdx < cachedTxIds.length - 1 ? '3px' : '0',
                                border: '1px solid #1e3a5f44',
                                wordBreak: 'break-all',
                              }}
                            >
                              {txId}
                            </div>
                          ))}
                        </>
                      ) : (
                        <div style={{ fontSize: '11px', color: '#6b7280' }}>
                          TX details not available (block may have been pruned from RAM)
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Load More */}
      {rewards.length > 0 && rewards.length < totalRewards && (
        <div style={{ textAlign: 'center', marginTop: '12px' }}>
          <button
            onClick={loadMore}
            disabled={loadingMore}
            style={{
              backgroundColor: loadingMore ? '#374151' : '#1a1a1a',
              color: loadingMore ? '#6b7280' : '#4ade80',
              border: '1px solid #374151',
              borderRadius: '4px',
              padding: '8px 20px',
              cursor: loadingMore ? 'not-allowed' : 'pointer',
              fontSize: '12px',
            }}
          >
            {loadingMore ? 'Loading...' : `Load More (${rewards.length}/${totalRewards})`}
          </button>
        </div>
      )}

      {error && (
        <div style={{
          padding: '12px',
          backgroundColor: '#7f1d1d',
          borderRadius: '6px',
          color: '#fca5a5',
          marginTop: '16px',
          fontSize: '13px',
        }}>
          {error}
        </div>
      )}
    </div>
  );
}
