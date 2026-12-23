import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  BookOpenCheck,
  Clock,
  FileText,
  GitBranch,
  Library,
  Lock,
  Moon,
  Search,
  Sun,
  X,
} from 'lucide-react';
import { PDF_CATALOG } from './data/pdfCatalog.generated';
import type { AppView, DrawerTarget, PracticeState, StudyDataset } from './types/study';
import { lockVault, onVaultLock, tryRestoreVaultSession } from './utils/cryptoVault';
import {
  loadPracticeState,
  loadTheme,
  savePracticeState,
  saveTheme,
  type ThemeMode,
} from './utils/storage';
import { LibraryView } from './components/LibraryView';
import { MockExamBank } from './components/MockExamBank';
import { PasswordGate } from './components/PasswordGate';
import { ProofMapView } from './components/ProofMapView';
import { ProvenanceDrawer } from './components/ProvenanceDrawer';
import { ProgressRing } from './components/UiPrimitives';

function readInitialView(): AppView {
  if (typeof window === 'undefined') return 'mockbank';
  const v = new URLSearchParams(window.location.search).get('view');
  if (v === 'proofmap' || v === 'library' || v === 'mockbank') return v;
  return 'mockbank';
}

export function App() {
  const [theme, setTheme] = useState<ThemeMode>(() => loadTheme());
  const [authReady, setAuthReady] = useState(false);
  const [unlocked, setUnlocked] = useState(false);
  const [view, setView] = useState<AppView>(() => readInitialView());
  const [dataset, setDataset] = useState<StudyDataset | null>(null);
  const [dataError, setDataError] = useState<string | null>(null);
  const [practice, setPractice] = useState<PracticeState>(() => loadPracticeState());
  const [drawerTarget, setDrawerTarget] = useState<DrawerTarget | null>(null);
  const [jumpQuestionId, setJumpQuestionId] = useState<string | null>(null);
  const [jumpTab, setJumpTab] = useState<'srs' | null>(null);
  const [openCodeFile, setOpenCodeFile] = useState<string | null>(null);
  const [quickOpen, setQuickOpen] = useState(false);
  const [quickQuery, setQuickQuery] = useState('');

  useEffect(() => {
    saveTheme(theme);
  }, [theme]);

  useEffect(() => {
    let active = true;
    tryRestoreVaultSession()
      .then((ok) => {
        if (active) {
          setUnlocked(ok);
          setAuthReady(true);
        }
      })
      .catch(() => {
        if (active) {
          setUnlocked(false);
          setAuthReady(true);
        }
      });
    const unsub = onVaultLock(() => {
      setUnlocked(false);
      setDrawerTarget(null);
    });
    return () => {
      active = false;
      unsub();
    };
  }, []);

  useEffect(() => {
    if (!unlocked) return;
    let active = true;
    fetch('./mock-exams.json')
      .then((r) => {
        if (!r.ok) throw new Error(`题库文件加载失败，状态码 ${r.status}`);
        return r.json() as Promise<StudyDataset>;
      })
      .then((d) => {
        if (active) setDataset(d);
      })
      .catch((err) => {
        if (active) setDataError(err instanceof Error ? err.message : '题库加载失败');
      });
    return () => {
      active = false;
    };
  }, [unlocked]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setQuickOpen((v) => !v);
      } else if (e.key === 'Escape' && quickOpen) {
        setQuickOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [quickOpen]);

  const switchView = useCallback((next: AppView) => {
    setView(next);
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('view', next);
      window.history.replaceState(null, '', url.toString());
    } catch {
      // ignore history errors
    }
  }, []);

  const handleChangePractice = useCallback((updater: (prev: PracticeState) => PracticeState) => {
    setPractice((prev) => {
      const next = updater(prev);
      savePracticeState(next);
      return next;
    });
  }, []);

  const handleJumpQuestion = useCallback(
    (qid: string) => {
      switchView('mockbank');
      setJumpQuestionId(qid);
    },
    [switchView],
  );

  const handleOpenCodeFile = useCallback(
    (filePath: string) => {
      setOpenCodeFile(filePath);
      switchView('library');
    },
    [switchView],
  );

  const headerStats = useMemo(() => {
    const total = dataset?.summary.totalQuestions ?? 570;
    const doneCount = dataset
      ? dataset.questions.filter(
          (q) =>
            Boolean(practice.doneKeys[q.id]) ||
            Boolean(practice.submittedKeys[q.id]) ||
            Boolean(practice.selfRatings[q.id]),
        ).length
      : Object.keys(practice.doneKeys).length;
    const now = Date.now();
    const srsDue = Object.values(practice.srsNextDue).filter((ts) => ts <= now).length;
    const latestAcc =
      practice.paperSubmissions.length > 0 ? practice.paperSubmissions[0].accuracyPct : null;
    return { total, doneCount, srsDue, latestAcc };
  }, [dataset, practice]);

  const quickResults = useMemo(() => {
    const kw = quickQuery.trim().toLowerCase();
    if (!kw || !dataset) return { qs: [], docs: [] };
    const qs = dataset.questions
      .filter(
        (q) =>
          q.id.toLowerCase().includes(kw) ||
          q.paperCode.toLowerCase().includes(kw) ||
          q.title.toLowerCase().includes(kw) ||
          q.sectionTag.toLowerCase().includes(kw) ||
          q.proofNode.toLowerCase().includes(kw) ||
          q.provenance.some((p) => p.quote.toLowerCase().includes(kw)),
      )
      .slice(0, 10);
    const docs = PDF_CATALOG.filter(
      (d) =>
        d.code.toLowerCase().includes(kw) ||
        d.shortTitle.toLowerCase().includes(kw) ||
        d.title.toLowerCase().includes(kw) ||
        d.authorOrMeta.toLowerCase().includes(kw) ||
        d.subGroup.toLowerCase().includes(kw),
    ).slice(0, 8);
    return { qs, docs };
  }, [quickQuery, dataset]);

  const toggleTheme = () => setTheme((t) => (t === 'dark' ? 'light' : 'dark'));

  if (!authReady) {
    return (
      <div className="gate-shell">
        <main className="gate-stage">
          <div className="panel gate-card">正在检查本地会话密钥状态…</div>
        </main>
      </div>
    );
  }

  if (!unlocked) {
    return (
      <PasswordGate
        theme={theme}
        onToggleTheme={toggleTheme}
        onUnlocked={() => setUnlocked(true)}
      />
    );
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar__inner">
          <div className="brand" onClick={() => switchView('mockbank')} role="button" tabIndex={0}>
            <span className="brand__mark" aria-hidden="true">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
                <rect x="2.2" y="4.5" width="4.4" height="4.4" stroke="currentColor" strokeWidth="1.8" />
                <rect x="9.1" y="3.5" width="5.8" height="6.4" fill="currentColor" />
                <rect x="17.4" y="4.5" width="4.4" height="4.4" stroke="currentColor" strokeWidth="1.8" />
                <path d="M6.6 6.7h2.5M14.9 6.7h2.5M12 9.9v2.4" stroke="currentColor" strokeWidth="1.8" />
                <rect x="10.8" y="12.1" width="2.4" height="2.4" fill="currentColor" />
                <path d="M8.5 16.4a4.6 4.6 0 0 0 7 0" stroke="currentColor" strokeWidth="1.8" strokeLinecap="square" />
                <path d="M5.6 19.2a8.4 8.4 0 0 0 12.8 0" stroke="currentColor" strokeWidth="1.8" strokeLinecap="square" />
              </svg>
            </span>
            <span className="brand__name">卫星通信</span>
          </div>

          <nav className="primary-tabs" role="tablist" aria-label="主功能导航">
            <button
              type="button"
              role="tab"
              aria-selected={view === 'mockbank'}
              className="primary-tab"
              onClick={() => switchView('mockbank')}
            >
              <BookOpenCheck size={15} aria-hidden="true" />
              <span>全文献刷题</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={view === 'proofmap'}
              className="primary-tab"
              onClick={() => switchView('proofmap')}
            >
              <GitBranch size={15} aria-hidden="true" />
              <span>证明脉络</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={view === 'library'}
              className="primary-tab"
              onClick={() => switchView('library')}
            >
              <Library size={15} aria-hidden="true" />
              <span>原件与代码库</span>
            </button>
          </nav>

          <div className="topbar__actions">
            {headerStats.srsDue > 0 && (
              <button
                type="button"
                className="srs-due-pill num"
                onClick={() => {
                  switchView('mockbank');
                  setJumpTab('srs');
                }}
                title="点击进入 SRS 今日到期复习队列"
              >
                <Clock size={13} aria-hidden="true" />
                <span>待复习 {headerStats.srsDue}</span>
              </button>
            )}

            <button
              type="button"
              className="progress-widget num"
              onClick={() => switchView('mockbank')}
              title="当前练习总进度"
            >
              <ProgressRing value={headerStats.doneCount} max={headerStats.total} size={22} />
              <span className="progress-widget__pair">
                <strong>{headerStats.doneCount}</strong>/{headerStats.total}
              </span>
              {headerStats.latestAcc !== null && (
                <>
                  <span className="progress-widget__sep">|</span>
                  <span className="progress-widget__acc">近 {headerStats.latestAcc}%</span>
                </>
              )}
            </button>

            <button
              type="button"
              className="topbar-search-btn"
              onClick={() => setQuickOpen(true)}
              title="全局检索题目、图表、代码与原文献"
            >
              <Search size={14} aria-hidden="true" />
              <kbd className="kbd-hint">Ctrl K</kbd>
            </button>

            <button
              type="button"
              className="theme-cycle-btn"
              aria-label={theme === 'dark' ? '切换浅色纸面模式' : '切换深色炭纸模式'}
              onClick={toggleTheme}
            >
              {theme === 'dark' ? <Sun size={15} aria-hidden="true" /> : <Moon size={15} aria-hidden="true" />}
              <span className="theme-cycle-btn__label">{theme === 'dark' ? '深色' : '浅色'}</span>
            </button>

            <button
              type="button"
              className="btn btn--secondary btn--sm"
              onClick={() => lockVault()}
              title="锁定加密文档库并清除内存密钥"
            >
              <Lock size={14} aria-hidden="true" />
              <span className="hide-mobile">锁定</span>
            </button>
          </div>
        </div>
      </header>

      <main className="workspace">
        {dataError && (
          <div className="panel pdf-error-box" role="alert">
            <p className="pdf-error-title">{dataError}</p>
          </div>
        )}

        {!dataset && !dataError && (
          <div className="panel empty-state">正在加载新版主论文、全图表、代码与参考文献题库…</div>
        )}

        {dataset && view === 'mockbank' && (
          <MockExamBank
            dataset={dataset}
            practice={practice}
            onChangePractice={handleChangePractice}
            onOpenDrawer={setDrawerTarget}
            onOpenCodeFile={handleOpenCodeFile}
            jumpQuestionId={jumpQuestionId}
            jumpTab={jumpTab}
            onClearJump={() => {
              setJumpQuestionId(null);
              setJumpTab(null);
            }}
          />
        )}

        {dataset && view === 'proofmap' && (
          <ProofMapView
            dataset={dataset}
            practice={practice}
            onJumpQuestion={handleJumpQuestion}
            onOpenDrawer={setDrawerTarget}
          />
        )}

        {view === 'library' && (
          <LibraryView
            initialCodeFile={openCodeFile}
            onClearInitialCodeFile={() => setOpenCodeFile(null)}
          />
        )}
      </main>

      {/* Mobile Bottom Tab Navigation (< 860px) */}
      <nav className="mobile-bottom-nav" role="tablist" aria-label="移动端主导航">
        <button
          type="button"
          role="tab"
          aria-selected={view === 'mockbank'}
          className="mobile-bottom-nav__btn"
          onClick={() => switchView('mockbank')}
        >
          <BookOpenCheck size={17} aria-hidden="true" />
          <span>刷题</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={view === 'proofmap'}
          className="mobile-bottom-nav__btn"
          onClick={() => switchView('proofmap')}
        >
          <GitBranch size={17} aria-hidden="true" />
          <span>脉络</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={view === 'library'}
          className="mobile-bottom-nav__btn"
          onClick={() => switchView('library')}
        >
          <Library size={17} aria-hidden="true" />
          <span>原件</span>
        </button>
      </nav>

      <ProvenanceDrawer target={drawerTarget} onClose={() => setDrawerTarget(null)} />

      {quickOpen && (
        <div
          className="modal-scrim"
          onClick={() => setQuickOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="全局快捷检索"
        >
          <div className="palette-modal" onClick={(e) => e.stopPropagation()}>
            <div className="palette-modal__head">
              <Search size={16} aria-hidden="true" />
              <input
                autoFocus
                type="search"
                className="palette-modal__input"
                placeholder="检索题目、定理、图表、代码文件名或原文献，例如：brake.m、Theorem 1、Fig. 3、DREM、HJB…"
                value={quickQuery}
                onChange={(e) => setQuickQuery(e.target.value)}
              />
              <button
                type="button"
                className="icon-btn icon-btn--sm"
                aria-label="关闭检索框"
                onClick={() => setQuickOpen(false)}
              >
                <X size={15} aria-hidden="true" />
              </button>
            </div>

            <div className="palette-modal__list">
              {!quickQuery.trim() ? (
                <p className="quick-modal__hint">
                  输入关键词即可直达对应题目、图表精解、代码填空或打开全套加密 PDF 原件。
                </p>
              ) : (
                <>
                  {quickResults.qs.length > 0 && (
                    <div className="quick-group">
                      <div className="quick-group__title">匹配题目</div>
                      {quickResults.qs.map((q) => (
                        <button
                          key={q.id}
                          type="button"
                          className="palette-item"
                          onClick={() => {
                            setQuickOpen(false);
                            handleJumpQuestion(q.id);
                          }}
                        >
                          <span className="palette-item__icon">
                            <BookOpenCheck size={15} aria-hidden="true" />
                          </span>
                          <span className="palette-item__body">
                            <span className="palette-item__title">
                              <span className="mono">{q.id}</span> {q.title}
                            </span>
                            <span className="palette-item__meta">
                              {q.paperCode} | {q.type} | {q.sectionTag}
                            </span>
                          </span>
                          <ArrowRight size={14} className="palette-item__go" aria-hidden="true" />
                        </button>
                      ))}
                    </div>
                  )}

                  {quickResults.docs.length > 0 && (
                    <div className="quick-group">
                      <div className="quick-group__title">匹配论文原件 PDF</div>
                      {quickResults.docs.map((d) => (
                        <button
                          key={d.id}
                          type="button"
                          className="palette-item"
                          onClick={() => {
                            setQuickOpen(false);
                            setDrawerTarget({
                              docId: d.id,
                              page: 1,
                              initialMode: 'full',
                            });
                          }}
                        >
                          <span className="palette-item__icon">
                            <FileText size={15} aria-hidden="true" />
                          </span>
                          <span className="palette-item__body">
                            <span className="palette-item__title">
                              <span className="mono">{d.code}</span> {d.shortTitle}
                            </span>
                            <span className="palette-item__meta num">
                              {d.subGroup} | {d.pages} 页 | {d.sizeMb} MB
                            </span>
                          </span>
                          <ArrowRight size={14} className="palette-item__go" aria-hidden="true" />
                        </button>
                      ))}
                    </div>
                  )}

                  {quickResults.qs.length === 0 && quickResults.docs.length === 0 && (
                    <p className="quick-modal__hint">未找到匹配结果，请更换关键词重试。</p>
                  )}
                </>
              )}
            </div>

            <div className="palette-modal__foot num">
              按 Esc 关闭 | 刷题页支持 A-D / 1-4 作答与左右方向键切题
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
