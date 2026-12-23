import { useMemo, useState } from 'react';
import { ArrowUpRight, BookOpen, CheckCircle2, GitBranch } from 'lucide-react';
import type { DrawerTarget, PracticeState, StudyDataset } from '../types/study';
import { RichMathMarkdown } from './RichMathMarkdown';

interface ProofMapViewProps {
  dataset: StudyDataset;
  practice: PracticeState;
  onJumpQuestion: (qid: string) => void;
  onOpenDrawer: (target: DrawerTarget) => void;
}

export function ProofMapView({
  dataset,
  practice,
  onJumpQuestion,
  onOpenDrawer,
}: ProofMapViewProps) {
  const [activeChainId, setActiveChainId] = useState<string>('ALL');
  const qById = useMemo(
    () => Object.fromEntries(dataset.questions.map((q) => [q.id, q])),
    [dataset.questions],
  );

  const visibleChains = useMemo(
    () =>
      activeChainId === 'ALL'
        ? dataset.proofChains
        : dataset.proofChains.filter((c) => c.id === activeChainId),
    [dataset.proofChains, activeChainId],
  );

  return (
    <div className="proofmap-layout">
      <section className="panel proofmap-hero">
        <div className="proofmap-hero__head">
          <GitBranch size={18} />
          <h1>{dataset.summary.totalPapers} 个模块与论文定理脉络导览</h1>
        </div>
        <p className="proofmap-hero__desc">
          按 {dataset.proofChains.length} 条研究脉络梳理新版主论文、全套 5 张图、33 个 MATLAB 与 R 脚本以及 49 篇本地参考文献的核心假设、引理、命题、定理、代码实现与证明步骤。点击任意题号直接跳转至对应题目，点击页码按钮打开原 PDF 对应页面。
        </p>
        <div className="chip-row" style={{ marginTop: '12px' }}>
          <button
            type="button"
            className={activeChainId === 'ALL' ? 'filter-chip filter-chip--active' : 'filter-chip'}
            onClick={() => setActiveChainId('ALL')}
          >
            全部专题脉络
          </button>
          {dataset.proofChains.map((c) => (
            <button
              key={c.id}
              type="button"
              className={activeChainId === c.id ? 'filter-chip filter-chip--active' : 'filter-chip'}
              onClick={() => setActiveChainId(c.id)}
            >
              {c.code} {c.title}
            </button>
          ))}
        </div>
      </section>

      <div className="chain-list">
        {visibleChains.map((chain) => {
          const allIds = chain.nodes.flatMap((n) => n.questionIds);
          const done = allIds.filter((id) => practice.doneKeys[id]).length;
          const pct = Math.round((done / Math.max(1, allIds.length)) * 100);

          return (
            <section key={chain.id} className="panel panel--framed chain-card">
              <header className="chain-card__head">
                <div>
                  <div className="chain-card__badges">
                    <span className="chain-code mono">{chain.code}</span>
                    <span className="meta-chip mono">
                      已练 {done} / {allIds.length} 题 | {pct}%
                    </span>
                  </div>
                  <h2 className="chain-card__title">{chain.title}</h2>
                  <p className="chain-card__summary">{chain.summary}</p>
                </div>
              </header>

              <div className="chain-nodes">
                {chain.nodes.map((node, idx) => {
                  const nodeDone = node.questionIds.filter((id) => practice.doneKeys[id]).length;
                  return (
                    <div key={`${chain.id}-${idx}`} className="chain-node">
                      <div className="chain-node__top">
                        <span className="chain-node__step mono">{node.paperCode}</span>
                        <strong className="chain-node__label">{node.label}</strong>
                        <span className="chain-node__stat mono">
                          {nodeDone}/{node.questionIds.length}
                        </span>
                        <button
                          type="button"
                          className="btn btn--secondary btn--xs"
                          onClick={() =>
                            onOpenDrawer({
                              docId: node.docId,
                              page: node.page,
                              initialMode: 'full',
                              role: node.paperCode === 'P00' ? '初稿主论文' : '核心参考文献',
                              whyRelevant: node.summary,
                            })
                          }
                        >
                          <BookOpen size={12} />
                          <span>打开原文 p.{node.page}</span>
                        </button>
                      </div>

                      {node.summary && (
                        <p className="chain-node__summary">
                          <RichMathMarkdown content={node.summary} inline />
                        </p>
                      )}

                      <div className="chain-node__pills">
                        {node.questionIds.map((qid) => {
                          const q = qById[qid];
                          if (!q) return null;
                          const isDone = Boolean(practice.doneKeys[qid]);
                          return (
                            <button
                              key={qid}
                              type="button"
                              className={isDone ? 'q-pill q-pill--done' : 'q-pill'}
                              onClick={() => onJumpQuestion(qid)}
                              title={q.title}
                            >
                              {isDone && <CheckCircle2 size={12} />}
                              <span className="mono">{qid}</span>
                              <span className="q-pill__type">{q.type}</span>
                              <span className="q-pill__title">
                                <RichMathMarkdown content={q.title} inline />
                              </span>
                              <ArrowUpRight size={12} />
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
