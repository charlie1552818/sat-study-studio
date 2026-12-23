import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Award,
  BookOpen,
  Bookmark,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Download,
  Eye,
  FileDown,
  FileText,
  Grid2x2,
  History,
  Layers,
  List,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  Search,
  Send,
  Shuffle,
  Sparkles,
  Star,
  Timer,
  TrendingUp,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import type {
  DrawerTarget,
  PaperSubmission,
  PracticeState,
  ProvenanceAnchor,
  QuestionType,
  SectionTag,
  SelfRating,
  StudyDataset,
  StudyPaper,
  StudyQuestion,
} from '../types/study';
import { computeNextSrsDue } from '../utils/storage';
import { gradeCodeBlankExercise } from '../utils/codeBlankGrader';
import {
  buildShuffledOptions,
  getSessionShuffleSalt,
  remapShuffledAnswerMarkdown,
} from '../utils/optionShuffle';
import {
  buildDisplayedOptionsFallback,
  captureAndCopyQuestionScreenshot,
  grabRenderedFigureDataUrl,
  type DisplayedOptionItem,
} from '../utils/questionScreenshot';
import { CodeBlankCard } from './CodeBlankCard';
import { QuestionEvidenceBlock } from './QuestionEvidenceBlock';
import { QuestionFigureCard } from './QuestionFigureCard';
import { RichMathMarkdown } from './RichMathMarkdown';
import {
  EmptyState,
  MobileSheet,
  PaperCombobox,
  ScrollStrip,
  ToastNotice,
  ToggleSwitch,
  UsageTipPopover,
} from './UiPrimitives';

type BankTab =
  | 'paper'
  | 'primary'
  | 'figures'
  | 'code'
  | 'proofs'
  | 'custom'
  | 'srs'
  | 'wrong'
  | 'bookmark'
  | 'browse';
type QuizRuleMode = 'instant' | 'exam';
type TypeFilter = 'ALL' | QuestionType;
type SectionFilter = 'ALL' | SectionTag;

const ALL_SECTIONS: SectionTag[] = [
  '引言与动机',
  '系统建模与假设',
  '核心方法与算法',
  '定理与严格证明',
  '仿真与对比实验',
  '图表曲线精解',
  '仿真与绘图代码',
  '结论局限与延伸',
];

const ALL_TYPES: QuestionType[] = ['单选题', '多选题', '代码填空题', '推导证明题', '综合解答题'];

const RATING_LABELS: Record<SelfRating, string> = {
  mastered: '已掌握',
  fuzzy: '有点模糊',
  missed: '不会 加入错题',
};

const SHUFFLE_STORAGE_KEY = 'sat-study-shuffle-v1';
const EVIDENCE_PIN_STORAGE_KEY = 'sat-study-evidence-pin-v1';

interface MockExamBankProps {
  dataset: StudyDataset;
  practice: PracticeState;
  onChangePractice: (updater: (prev: PracticeState) => PracticeState) => void;
  onOpenDrawer: (target: DrawerTarget) => void;
  onOpenCodeFile?: (filePath: string) => void;
  jumpQuestionId?: string | null;
  jumpTab?: BankTab | null;
  onClearJump?: () => void;
}

function isExactMatch(selected: string[], answerKeys: string[]): boolean {
  if (answerKeys.length === 0 || selected.length === 0) return false;
  return [...selected].sort().join('') === [...answerKeys].sort().join('');
}

function isCodeBlankQuestion(q: StudyQuestion): boolean {
  return q.type === '代码填空题' && Boolean(q.codeBlank);
}

function isObjectiveGradable(q: StudyQuestion): boolean {
  return q.options.length > 0 || isCodeBlankQuestion(q);
}

function getGradeResult(q: StudyQuestion, practice: PracticeState): 'ungraded' | 'correct' | 'wrong' {
  const submitted = Boolean(practice.submittedKeys[q.id]);
  if (!submitted) return 'ungraded';
  if (isCodeBlankQuestion(q) && q.codeBlank) {
    const res = gradeCodeBlankExercise(q.codeBlank, practice.blankAnswers[q.id]);
    return res.allCorrect ? 'correct' : 'wrong';
  }
  if (q.options.length === 0 || q.answerKeys.length === 0) return 'ungraded';
  const sel = practice.selectedOptions[q.id] ?? [];
  if (sel.length === 0) return 'ungraded';
  return isExactMatch(sel, q.answerKeys) ? 'correct' : 'wrong';
}

function isCurrentlyWrong(q: StudyQuestion, practice: PracticeState): boolean {
  if (getGradeResult(q, practice) === 'wrong') return true;
  if (practice.selfRatings[q.id] === 'missed') return true;
  const hist = practice.attemptHistory[q.id];
  if (!hist || hist.length === 0) return false;
  const latest = hist[0];
  return latest.isCorrect === false || latest.selfRating === 'missed';
}

function isQuestionDone(q: StudyQuestion, practice: PracticeState): boolean {
  if (isObjectiveGradable(q)) {
    return Boolean(practice.submittedKeys[q.id]);
  }
  return Boolean(
    practice.selfRatings[q.id] ||
      practice.doneKeys[q.id] ||
      practice.submittedKeys[q.id] ||
      (practice.selfDrafts[q.id] && practice.selfDrafts[q.id].trim().length > 0),
  );
}

function shuffleArray<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function formatCountdown(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

function formatTime(ts: number): string {
  const d = new Date(ts);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${mm}/${dd} ${hh}:${mi}`;
}

function formatSrsStatus(nextDue: number | undefined, now: number): string | null {
  if (!nextDue) return null;
  if (nextDue <= now) return 'SRS 今日到期';
  const days = Math.max(1, Math.ceil((nextDue - now) / (24 * 60 * 60 * 1000)));
  return `SRS ${days}天后复习`;
}

function downloadTextFile(filename: string, content: string, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

async function copyToClipboard(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
  }
}

function AccuracyTrendChart({
  submissions,
  onStartFirstRound,
}: {
  submissions: PaperSubmission[];
  onStartFirstRound: () => void;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const ordered = [...submissions].reverse().slice(-15);

  if (ordered.length === 0) {
    return (
      <EmptyState
        icon={<TrendingUp size={22} />}
        title="还没有交卷记录"
        description="完成任意一轮刷题并点击「结算并记入历次正确率」，即可在这里查看每次正确率变化曲线。"
        action={
          <button type="button" className="btn btn--primary btn--sm" onClick={onStartFirstRound}>
            <Play size={14} aria-hidden="true" />
            <span>开始第一轮</span>
          </button>
        }
      />
    );
  }

  const W = 720;
  const H = 204;
  const padL = 44;
  const padR = 24;
  const padT = 26;
  const padB = 34;
  const innerW = W - padL - padR;
  const innerH = H - padT - padB;

  const xOf = (idx: number) =>
    ordered.length === 1 ? padL + innerW / 2 : padL + (idx / (ordered.length - 1)) * innerW;
  const yOf = (pct: number) => padT + innerH * (1 - Math.max(0, Math.min(100, pct)) / 100);

  const pts = ordered.map((s, i) => ({ x: xOf(i), y: yOf(s.accuracyPct), sub: s, idx: i + 1 }));
  const linePath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
  const areaPath =
    pts.length > 1
      ? `${linePath} L ${pts[pts.length - 1].x.toFixed(1)} ${(padT + innerH).toFixed(1)} L ${pts[0].x.toFixed(1)} ${(padT + innerH).toFixed(1)} Z`
      : '';
  const hovered = hoverIdx !== null ? pts[hoverIdx] : null;

  return (
    <div className="accuracy-chart-wrap">
      <svg viewBox={`0 0 ${W} ${H}`} className="accuracy-chart-svg" role="img" aria-label="历次刷题正确率走势图">
        <defs>
          <linearGradient id="satAccAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--color-accent)" stopOpacity="0.24" />
            <stop offset="100%" stopColor="var(--color-accent)" stopOpacity="0.01" />
          </linearGradient>
        </defs>

        {[0, 60, 85, 100].map((v) => {
          const y = yOf(v);
          const stroke =
            v === 85
              ? 'var(--color-success)'
              : v === 60
                ? 'var(--color-warning)'
                : 'var(--color-border)';
          return (
            <g key={v}>
              <line
                x1={padL}
                y1={y}
                x2={W - padR}
                y2={y}
                stroke={stroke}
                strokeWidth={v === 60 || v === 85 ? 1.1 : 0.9}
                strokeDasharray={v === 60 || v === 85 ? '4 4' : undefined}
                opacity={v === 60 || v === 85 ? 0.65 : 0.9}
              />
              <text
                x={padL - 8}
                y={y + 4}
                textAnchor="end"
                fontSize="10.5"
                fill="var(--color-text-3)"
                fontFamily="var(--font-mono)"
              >
                {v}%
              </text>
            </g>
          );
        })}

        <text x={W - padR} y={yOf(85) - 5} textAnchor="end" fontSize="10" fill="var(--color-success)">
          优秀线 85%
        </text>
        <text x={W - padR} y={yOf(60) - 5} textAnchor="end" fontSize="10" fill="var(--color-warning)">
          及格线 60%
        </text>

        {areaPath && <path d={areaPath} fill="url(#satAccAreaGrad)" />}
        {pts.length > 1 && (
          <path
            d={linePath}
            fill="none"
            stroke="var(--color-accent)"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}

        {pts.map((p, i) => {
          const isHover = hoverIdx === i;
          return (
            <g
              key={p.sub.id}
              style={{ cursor: 'pointer' }}
              onMouseEnter={() => setHoverIdx(i)}
              onMouseLeave={() => setHoverIdx(null)}
            >
              <circle
                cx={p.x}
                cy={p.y}
                r={isHover ? 7 : 5}
                fill="var(--color-accent)"
                stroke="var(--color-surface)"
                strokeWidth="2.2"
              />
              <text
                x={p.x}
                y={Math.max(14, p.y - 11)}
                textAnchor="middle"
                fontSize="10.5"
                fontWeight="700"
                fill="var(--color-text)"
                fontFamily="var(--font-mono)"
              >
                {p.sub.accuracyPct}%
              </text>
              <text x={p.x} y={H - 12} textAnchor="middle" fontSize="10" fill="var(--color-text-3)">
                第{p.idx}次
              </text>
            </g>
          );
        })}
      </svg>

      {hovered && (
        <div className="chart-tooltip num">
          <strong>
            {hovered.sub.paperCode} {hovered.sub.paperTitle}
          </strong>
          <span>
            第 {hovered.sub.round ?? 1} 轮 | 客观 {hovered.sub.objectiveCorrect}/{hovered.sub.objectiveTotal} | 解答掌握{' '}
            {hovered.sub.openMastered}/{hovered.sub.openRated} | {hovered.sub.accuracyPct}% | {formatTime(hovered.sub.ts)}
          </span>
        </div>
      )}
    </div>
  );
}

export function MockExamBank({
  dataset,
  practice,
  onChangePractice,
  onOpenDrawer,
  onOpenCodeFile,
  jumpQuestionId,
  jumpTab,
  onClearJump,
}: MockExamBankProps) {
  const [bankTab, setBankTab] = useState<BankTab>('paper');
  const [selectedPaperId, setSelectedPaperId] = useState<number>(0);
  const [quizRuleMode, setQuizRuleMode] = useState<QuizRuleMode>('instant');
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('ALL');
  const [sectionFilter, setSectionFilter] = useState<SectionFilter>('ALL');
  const [capturingShotId, setCapturingShotId] = useState<string | null>(null);
  const [copiedShotId, setCopiedShotId] = useState<string | null>(null);
  const [paperTrackFilter, setPaperTrackFilter] = useState<string>('ALL');
  const [paperGridOpen, setPaperGridOpen] = useState<boolean>(true);
  const [dossierExpanded, setDossierExpanded] = useState<boolean>(false);

  const [shuffleEnabled, setShuffleEnabled] = useState<boolean>(() => {
    try {
      const raw = window.localStorage.getItem(SHUFFLE_STORAGE_KEY);
      return raw === null ? true : raw === '1';
    } catch {
      return true;
    }
  });
  const [alwaysShowEvidence, setAlwaysShowEvidence] = useState<boolean>(() => {
    try {
      const raw = window.localStorage.getItem(EVIDENCE_PIN_STORAGE_KEY);
      return raw === null ? true : raw === '1';
    } catch {
      return true;
    }
  });

  const [curIndex, setCurIndex] = useState<number>(0);
  const [showAnswerMap, setShowAnswerMap] = useState<Record<string, boolean>>({});
  const [showNoteMap, setShowNoteMap] = useState<Record<string, boolean>>({});
  const [showDashboard, setShowDashboard] = useState<boolean>(() => practice.paperSubmissions.length > 0);
  const [lastSubmission, setLastSubmission] = useState<PaperSubmission | null>(null);
  const [lastSubmissionElapsedSec, setLastSubmissionElapsedSec] = useState<number | null>(null);
  const [expandedSubId, setExpandedSubId] = useState<string | null>(null);
  const [mobileSheetOpen, setMobileSheetOpen] = useState<boolean>(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [sessionSalt] = useState<number>(() => getSessionShuffleSalt());
  const [retryNonceMap, setRetryNonceMap] = useState<Record<string, number>>({});
  const [historyExpandedId, setHistoryExpandedId] = useState<string | null>(null);
  const [browseReturnActive, setBrowseReturnActive] = useState<boolean>(false);

  // Wrong-book / SRS redo session tracking (keeps items visible during the redo session)
  const [retainedReviewIds, setRetainedReviewIds] = useState<string[]>([]);
  const [tabRedoAnswered, setTabRedoAnswered] = useState<Record<string, boolean>>({});
  const [reviewRedoRoundNonce, setReviewRedoRoundNonce] = useState<number>(0);

  // Exam countdown timer
  const [timerDurationMin, setTimerDurationMin] = useState<number>(60);
  const [timerRemainingSec, setTimerRemainingSec] = useState<number>(60 * 60);
  const [timerRunning, setTimerRunning] = useState<boolean>(false);
  const autoSubmitRef = useRef<() => void>(() => undefined);

  // Custom quiz generator
  const allTrackNames = useMemo(() => dataset.summary.tracks.map((t) => t.name), [dataset.summary.tracks]);
  const [customTracks, setCustomTracks] = useState<string[]>(() => dataset.summary.tracks.map((t) => t.name));
  const [customSections, setCustomSections] = useState<SectionTag[]>(() => [...ALL_SECTIONS]);
  const [customOnlyMcq, setCustomOnlyMcq] = useState<boolean>(false);
  const [customShuffle, setCustomShuffle] = useState<boolean>(true);
  const [customCount, setCustomCount] = useState<number>(20);
  const [customSessionIds, setCustomSessionIds] = useState<string[]>([]);
  const [customSessionId, setCustomSessionId] = useState<number>(1001);
  const [customSessionTitle, setCustomSessionTitle] = useState<string>('自由组卷冲刺 #1');

  // Full-bank browse & search
  const [browseTrack, setBrowseTrack] = useState<string>('ALL');
  const [browseSection, setBrowseSection] = useState<SectionFilter>('ALL');
  const [browseType, setBrowseType] = useState<TypeFilter>('ALL');
  const [browseQuery, setBrowseQuery] = useState<string>('');
  const [browseOnlyWrong, setBrowseOnlyWrong] = useState<boolean>(false);
  const [browseOnlyBookmarked, setBrowseOnlyBookmarked] = useState<boolean>(false);
  const [browseOnlyUndone, setBrowseOnlyUndone] = useState<boolean>(false);
  const [browsePage, setBrowsePage] = useState<number>(1);
  const [browseEvidenceOpen, setBrowseEvidenceOpen] = useState<Record<string, boolean>>({});

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const quizAreaRef = useRef<HTMLDivElement | null>(null);
  const roundStartTsRef = useRef<number>(Date.now());

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => setToastMsg((cur) => (cur === msg ? null : cur)), 2400);
  }, []);

  const qById = useMemo(() => {
    const map = new Map<string, StudyQuestion>();
    for (const q of dataset.questions) map.set(q.id, q);
    return map;
  }, [dataset.questions]);

  const paperById = useMemo(() => {
    const map = new Map<number, StudyPaper>();
    for (const p of dataset.papers) map.set(p.id, p);
    return map;
  }, [dataset.papers]);

  const paperDoneCounts = useMemo(() => {
    const counts: Record<number, number> = {};
    for (const p of dataset.papers) {
      let done = 0;
      for (const qid of p.questionIds) {
        const q = qById.get(qid);
        if (q && isQuestionDone(q, practice)) done += 1;
      }
      counts[p.id] = done;
    }
    return counts;
  }, [dataset.papers, qById, practice]);

  const nowTs = Date.now();
  const wrongQuestions = useMemo(
    () => dataset.questions.filter((q) => isCurrentlyWrong(q, practice)),
    [dataset.questions, practice],
  );
  const srsDueQuestions = useMemo(
    () =>
      dataset.questions.filter((q) => {
        const due = practice.srsNextDue[q.id];
        return due !== undefined && due <= nowTs;
      }),
    [dataset.questions, practice.srsNextDue, nowTs],
  );
  const srsScheduledCount = useMemo(
    () => Object.keys(practice.srsNextDue).length,
    [practice.srsNextDue],
  );
  const bookmarkedQuestions = useMemo(
    () => dataset.questions.filter((q) => Boolean(practice.bookmarkedKeys[q.id])),
    [dataset.questions, practice.bookmarkedKeys],
  );
  const primaryPaper = useMemo(
    () => dataset.papers.find((p) => p.id === 0) ?? dataset.papers[0],
    [dataset.papers],
  );
  const primaryQuestions = useMemo(
    () =>
      primaryPaper
        ? primaryPaper.questionIds
            .map((id) => qById.get(id))
            .filter((x): x is StudyQuestion => Boolean(x))
        : [],
    [primaryPaper, qById],
  );
  const figureQuestions = useMemo(
    () =>
      dataset.questions.filter(
        (q) => Boolean(q.figureMedia) || q.sectionTag === '图表曲线精解',
      ),
    [dataset.questions],
  );
  const codeQuestions = useMemo(
    () =>
      dataset.questions.filter(
        (q) =>
          q.type === '代码填空题' ||
          Boolean(q.codeProvenance) ||
          q.sectionTag === '仿真与绘图代码',
      ),
    [dataset.questions],
  );
  const proofQuestions = useMemo(
    () => dataset.questions.filter((q) => q.type === '推导证明题'),
    [dataset.questions],
  );

  // React to deep jumps from ProofMapView / Topbar quick search / SRS pill
  useEffect(() => {
    if (jumpTab) {
      setBankTab(jumpTab);
      setTypeFilter('ALL');
      setSectionFilter('ALL');
      setCurIndex(0);
      setLastSubmission(null);
      setBrowseReturnActive(false);
      onClearJump?.();
    }
  }, [jumpTab, onClearJump]);

  useEffect(() => {
    if (!jumpQuestionId) return;
    const q = qById.get(jumpQuestionId);
    if (!q) return;
    const p = paperById.get(q.paperId);
    setBankTab('paper');
    setSelectedPaperId(q.paperId);
    setTypeFilter('ALL');
    setSectionFilter('ALL');
    setBrowseReturnActive(false);
    setLastSubmission(null);
    if (p) {
      const idx = p.questionIds.indexOf(q.id);
      setCurIndex(idx >= 0 ? idx : 0);
    } else {
      setCurIndex(0);
    }
    onClearJump?.();
    window.setTimeout(() => {
      quizAreaRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  }, [jumpQuestionId, qById, paperById, onClearJump]);

  const activePaper = useMemo(
    () => paperById.get(selectedPaperId) ?? dataset.papers[0],
    [paperById, selectedPaperId, dataset.papers],
  );

  const paperNavInfo = useMemo(() => {
    const idx = dataset.papers.findIndex((p) => p.id === selectedPaperId);
    const prevPaper = idx > 0 ? dataset.papers[idx - 1] : null;
    const nextPaper = idx >= 0 && idx < dataset.papers.length - 1 ? dataset.papers[idx + 1] : null;
    return { prevPaper, nextPaper };
  }, [dataset.papers, selectedPaperId]);

  const visibleGridPapers = useMemo(() => {
    if (paperTrackFilter === 'ALL') return dataset.papers;
    return dataset.papers.filter((p) => p.track === paperTrackFilter);
  }, [dataset.papers, paperTrackFilter]);

  const isReviewRedoTab = bankTab === 'wrong' || bankTab === 'srs';

  // Raw base deck before type/section filter
  const baseDeckQuestions = useMemo((): StudyQuestion[] => {
    if (bankTab === 'paper') {
      if (!activePaper) return [];
      return activePaper.questionIds
        .map((id) => qById.get(id))
        .filter((x): x is StudyQuestion => Boolean(x));
    }
    if (bankTab === 'primary') return primaryQuestions;
    if (bankTab === 'figures') return figureQuestions;
    if (bankTab === 'code') return codeQuestions;
    if (bankTab === 'proofs') return proofQuestions;
    if (bankTab === 'custom') {
      return customSessionIds
        .map((id) => qById.get(id))
        .filter((x): x is StudyQuestion => Boolean(x));
    }
    if (bankTab === 'wrong') {
      const liveIds = new Set(wrongQuestions.map((q) => q.id));
      const merged = [...wrongQuestions];
      for (const id of retainedReviewIds) {
        if (!liveIds.has(id)) {
          const q = qById.get(id);
          if (q) merged.push(q);
        }
      }
      return merged;
    }
    if (bankTab === 'srs') {
      const liveIds = new Set(srsDueQuestions.map((q) => q.id));
      const merged = [...srsDueQuestions];
      for (const id of retainedReviewIds) {
        if (!liveIds.has(id)) {
          const q = qById.get(id);
          if (q) merged.push(q);
        }
      }
      return merged;
    }
    if (bankTab === 'bookmark') return bookmarkedQuestions;
    return [];
  }, [
    bankTab,
    activePaper,
    qById,
    primaryQuestions,
    figureQuestions,
    codeQuestions,
    proofQuestions,
    customSessionIds,
    wrongQuestions,
    srsDueQuestions,
    retainedReviewIds,
    bookmarkedQuestions,
  ]);

  const typeFilterCounts = useMemo(() => {
    const res: Record<TypeFilter, number> = {
      ALL: 0,
      单选题: 0,
      多选题: 0,
      代码填空题: 0,
      推导证明题: 0,
      综合解答题: 0,
    };
    for (const q of baseDeckQuestions) {
      if (sectionFilter !== 'ALL' && q.sectionTag !== sectionFilter) continue;
      res.ALL += 1;
      res[q.type] += 1;
    }
    return res;
  }, [baseDeckQuestions, sectionFilter]);

  const sectionFilterCounts = useMemo(() => {
    const res: Record<SectionFilter, number> = {
      ALL: 0,
      引言与动机: 0,
      系统建模与假设: 0,
      核心方法与算法: 0,
      定理与严格证明: 0,
      仿真与对比实验: 0,
      图表曲线精解: 0,
      仿真与绘图代码: 0,
      结论局限与延伸: 0,
    };
    for (const q of baseDeckQuestions) {
      if (typeFilter !== 'ALL' && q.type !== typeFilter) continue;
      res.ALL += 1;
      res[q.sectionTag] += 1;
    }
    return res;
  }, [baseDeckQuestions, typeFilter]);

  const activeQuestions = useMemo(() => {
    return baseDeckQuestions.filter((q) => {
      if (typeFilter !== 'ALL' && q.type !== typeFilter) return false;
      if (sectionFilter !== 'ALL' && q.sectionTag !== sectionFilter) return false;
      return true;
    });
  }, [baseDeckQuestions, typeFilter, sectionFilter]);

  const activeDeckInfo = useMemo(() => {
    if (bankTab === 'paper' && activePaper) {
      return {
        deckId: activePaper.id,
        code: activePaper.code,
        title: `${activePaper.code} ${activePaper.titleZh}`,
      };
    }
    if (bankTab === 'primary' && primaryPaper) {
      return {
        deckId: 9001,
        code: 'P00',
        title: `新版主论文 ${primaryPaper.titleZh}`,
      };
    }
    if (bankTab === 'figures') {
      return { deckId: 9006, code: 'FIG', title: '新版论文全图表精解 (Fig. 1–Fig. 5)' };
    }
    if (bankTab === 'code') {
      return { deckId: 9007, code: 'CODE', title: 'MATLAB 仿真与 R 绘图代码填空与选择' };
    }
    if (bankTab === 'proofs') {
      return { deckId: 9002, code: 'PRF', title: '全库定理与推导证明专练' };
    }
    if (bankTab === 'custom') {
      return { deckId: customSessionId, code: 'MIX', title: customSessionTitle };
    }
    if (bankTab === 'srs') {
      return { deckId: 9003, code: 'SRS', title: 'SRS 间隔复习队列' };
    }
    if (bankTab === 'wrong') {
      return { deckId: 9004, code: 'ERR', title: '错题本专项重刷' };
    }
    return { deckId: 9005, code: 'FAV', title: '收藏夹精选' };
  }, [bankTab, activePaper, primaryPaper, customSessionId, customSessionTitle]);

  const currentRound = practice.paperRounds[activeDeckInfo.deckId] ?? 1;

  const safeIndex = Math.min(Math.max(0, curIndex), Math.max(0, activeQuestions.length - 1));
  const currentQ = activeQuestions[safeIndex] ?? null;
  const isFreshRedoSlot = Boolean(currentQ && isReviewRedoTab && !tabRedoAnswered[currentQ.id]);

  // Reset redo state when switching away from wrong/srs
  useEffect(() => {
    if (!isReviewRedoTab) {
      setRetainedReviewIds([]);
      setTabRedoAnswered({});
    }
  }, [isReviewRedoTab]);

  // Keep resume state synced in paper mode
  useEffect(() => {
    if (bankTab !== 'paper' || !activePaper || activeQuestions.length === 0) return;
    const prev = practice.resumeState;
    if (prev && prev.paperId === activePaper.id && prev.questionIdx === safeIndex) return;
    const timer = window.setTimeout(() => {
      onChangePractice((st) => ({
        ...st,
        resumeState: {
          paperId: activePaper.id,
          paperCode: activePaper.code,
          paperTitle: activePaper.titleZh,
          questionIdx: safeIndex,
          updatedAt: Date.now(),
        },
      }));
    }, 350);
    return () => window.clearTimeout(timer);
  }, [bankTab, activePaper, safeIndex, activeQuestions.length, practice.resumeState, onChangePractice]);

  // Reset attempt history collapse on question change
  useEffect(() => {
    setHistoryExpandedId(null);
  }, [currentQ?.id]);

  // Exam countdown timer loop
  useEffect(() => {
    if (!timerRunning || quizRuleMode !== 'exam') return;
    const id = window.setInterval(() => {
      setTimerRemainingSec((prev) => {
        if (prev <= 1) {
          setTimerRunning(false);
          autoSubmitRef.current();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [timerRunning, quizRuleMode]);

  // Shuffled options for current question
  const currentShuffled = useMemo(() => {
    if (!currentQ || currentQ.options.length === 0) return null;
    const retryNonce = (retryNonceMap[currentQ.id] ?? 0) + (isReviewRedoTab ? reviewRedoRoundNonce + 1 : 0);
    return buildShuffledOptions(
      currentQ.options,
      (o) => o.key,
      (o) => o.text,
      currentQ.id,
      currentRound,
      retryNonce,
      sessionSalt,
      shuffleEnabled,
    );
  }, [currentQ, retryNonceMap, isReviewRedoTab, reviewRedoRoundNonce, currentRound, sessionSalt, shuffleEnabled]);

  // Global & deck dashboard statistics
  const dashboardStats = useMemo(() => {
    const totalAttemptedUnique = dataset.questions.filter((q) => isQuestionDone(q, practice)).length;
    const gradableCount = dataset.questions.filter((q) => isObjectiveGradable(q)).length;
    const subs = practice.paperSubmissions;
    const totalRounds = subs.length;
    const latestAcc = subs.length > 0 ? subs[0].accuracyPct : null;
    const avgAcc =
      subs.length > 0
        ? Math.round(subs.reduce((acc, s) => acc + s.accuracyPct, 0) / subs.length)
        : null;
    const bestAcc = subs.length > 0 ? Math.max(...subs.map((s) => s.accuracyPct)) : null;

    let deckObjTotal = 0;
    let deckObjCorrect = 0;
    let deckObjWrong = 0;
    let deckObjPending = 0;
    let deckSubjTotal = 0;
    let deckSubjMastered = 0;
    let deckSubjFuzzy = 0;
    let deckSubjMissed = 0;
    let deckSubjUnrated = 0;

    for (const q of activeQuestions) {
      const freshRedo = isReviewRedoTab && !tabRedoAnswered[q.id];
      if (isObjectiveGradable(q)) {
        deckObjTotal += 1;
        if (freshRedo) continue;
        const g = getGradeResult(q, practice);
        if (g === 'correct') deckObjCorrect += 1;
        else if (g === 'wrong') deckObjWrong += 1;
        else if (
          (practice.selectedOptions[q.id] ?? []).length > 0 ||
          (isCodeBlankQuestion(q) &&
            Object.values(practice.blankAnswers[q.id] ?? {}).some((v) => v.trim().length > 0))
        ) {
          deckObjPending += 1;
        }
      } else {
        deckSubjTotal += 1;
        if (freshRedo) continue;
        const r = practice.selfRatings[q.id];
        if (r === 'mastered') deckSubjMastered += 1;
        else if (r === 'fuzzy') deckSubjFuzzy += 1;
        else if (r === 'missed') deckSubjMissed += 1;
        else if (
          practice.doneKeys[q.id] ||
          practice.submittedKeys[q.id] ||
          (practice.selfDrafts[q.id] && practice.selfDrafts[q.id].trim().length > 0)
        ) {
          deckSubjUnrated += 1;
        }
      }
    }

    const deckObjDone = deckObjCorrect + deckObjWrong;
    const deckSubjDone = deckSubjMastered + deckSubjFuzzy + deckSubjMissed + deckSubjUnrated;
    const deckTotalDone = deckObjDone + deckSubjDone;
    const deckGradedCorrect = deckObjCorrect + deckSubjMastered;
    const deckGradedWrong = deckObjWrong + deckSubjMissed;
    const deckGradedFuzzy = deckSubjFuzzy;
    const deckGradedDenom = deckGradedCorrect + deckGradedWrong + deckGradedFuzzy;
    const deckLiveAccPct =
      deckGradedDenom > 0
        ? Math.round(((deckGradedCorrect + deckGradedFuzzy * 0.5) / deckGradedDenom) * 100)
        : null;

    return {
      totalAttemptedUnique,
      gradableCount,
      totalRounds,
      latestAcc,
      avgAcc,
      bestAcc,
      deckObjTotal,
      deckObjDone,
      deckObjCorrect,
      deckObjWrong,
      deckObjPending,
      deckSubjTotal,
      deckSubjDone,
      deckSubjMastered,
      deckSubjFuzzy,
      deckSubjMissed,
      deckSubjUnrated,
      deckTotalDone,
      deckGradedCorrect,
      deckGradedWrong,
      deckGradedFuzzy,
      deckLiveAccPct,
    };
  }, [dataset.questions, practice, activeQuestions, isReviewRedoTab, tabRedoAnswered]);

  // Weak-spot analysis by question type and by 6 sections
  const weakSpotStats = useMemo(() => {
    const buildRows = (groups: Array<{ key: string; label: string; qs: StudyQuestion[] }>, sortByWeak: boolean) => {
      const rows = groups.map(({ key, label, qs }) => {
        let attempted = 0;
        let correct = 0;
        const wrongIds: string[] = [];
        for (const q of qs) {
          if (isObjectiveGradable(q)) {
            const g = getGradeResult(q, practice);
            if (g !== 'ungraded') {
              attempted += 1;
              if (g === 'correct') correct += 1;
              else wrongIds.push(q.id);
            }
          } else {
            const r = practice.selfRatings[q.id];
            if (r) {
              attempted += 1;
              if (r === 'mastered') correct += 1;
              else if (r === 'missed') wrongIds.push(q.id);
            }
          }
        }
        const accPct = attempted > 0 ? Math.round((correct / attempted) * 100) : 101;
        return {
          key,
          label,
          total: qs.length,
          attempted,
          correct,
          accPct: attempted > 0 ? accPct : 0,
          sortScore: accPct,
          wrongIds,
          questionIds: qs.map((q) => q.id),
        };
      });
      if (sortByWeak) {
        rows.sort((a, b) => a.sortScore - b.sortScore);
      }
      return rows;
    };

    const byType = buildRows(
      ALL_TYPES.map((t) => ({
        key: t,
        label: t,
        qs: dataset.questions.filter((q) => q.type === t),
      })),
      false,
    );

    const bySection = buildRows(
      ALL_SECTIONS.map((s) => ({
        key: s,
        label: s,
        qs: dataset.questions.filter((q) => q.sectionTag === s),
      })),
      true,
    );

    return { byType, bySection };
  }, [dataset.questions, practice]);

  const deckWrongQuestions = useMemo(
    () =>
      activeQuestions.filter((q) => {
        if (isObjectiveGradable(q)) return getGradeResult(q, practice) === 'wrong';
        return practice.selfRatings[q.id] === 'missed';
      }),
    [activeQuestions, practice],
  );

  // Handlers
  const handleToggleShuffle = (next: boolean) => {
    setShuffleEnabled(next);
    try {
      window.localStorage.setItem(SHUFFLE_STORAGE_KEY, next ? '1' : '0');
    } catch {
      // ignore
    }
    showToast(next ? '已开启选项自动乱序，每轮重新排布 A/B/C/D' : '已关闭乱序，恢复原题选项顺序');
  };

  const handleTogglePinEvidence = (next: boolean) => {
    setAlwaysShowEvidence(next);
    try {
      window.localStorage.setItem(EVIDENCE_PIN_STORAGE_KEY, next ? '1' : '0');
    } catch {
      // ignore
    }
    showToast(next ? '已开启每题下方常驻显示原文高亮截图' : '已切换为查看答案后显示原文高亮截图');
  };

  const handleOpenAnchor = useCallback(
    (anchor: ProvenanceAnchor, initialMode: 'clip' | 'full') => {
      onOpenDrawer({
        docId: anchor.docId,
        page: anchor.page,
        x0: anchor.x0,
        y0: anchor.y0,
        x1: anchor.x1,
        y1: anchor.y1,
        highlights: anchor.highlights,
        initialMode,
        role: anchor.role,
        section: anchor.section,
        whyRelevant: anchor.whyRelevant,
        quote: anchor.quote,
        highlightPhrase: anchor.highlightPhrase,
      });
    },
    [onOpenDrawer],
  );

  const handlePickOption = useCallback(
    (originalKey: string) => {
      if (!currentQ) return;
      const isMulti = currentQ.answerKeys.length > 1;
      const isSubmitted = !isFreshRedoSlot && Boolean(practice.submittedKeys[currentQ.id]);
      if (isSubmitted) return;

      const instantGrade = quizRuleMode === 'instant' || isReviewRedoTab;
      if (isReviewRedoTab) {
        setRetainedReviewIds((prev) => (prev.includes(currentQ.id) ? prev : [...prev, currentQ.id]));
      }

      onChangePractice((prev) => {
        const prevSel = isFreshRedoSlot ? [] : prev.selectedOptions[currentQ.id] ?? [];
        const nextSel = isMulti
          ? prevSel.includes(originalKey)
            ? prevSel.filter((k) => k !== originalKey)
            : [...prevSel, originalKey].sort()
          : [originalKey];

        if (!isMulti && instantGrade) {
          const ok = isExactMatch(nextSel, currentQ.answerKeys);
          const srs = computeNextSrsDue(ok ? 'correct' : 'wrong', prev.srsStreak[currentQ.id] ?? 0);
          const hist = prev.attemptHistory[currentQ.id] ?? [];
          return {
            ...prev,
            doneKeys: { ...prev.doneKeys, [currentQ.id]: true },
            selectedOptions: { ...prev.selectedOptions, [currentQ.id]: nextSel },
            submittedKeys: { ...prev.submittedKeys, [currentQ.id]: true },
            srsNextDue: { ...prev.srsNextDue, [currentQ.id]: srs.nextDue },
            srsStreak: { ...prev.srsStreak, [currentQ.id]: srs.nextStreak },
            attemptHistory: {
              ...prev.attemptHistory,
              [currentQ.id]: [
                { ts: Date.now(), mode: quizRuleMode, round: currentRound, selected: nextSel, isCorrect: ok },
                ...hist,
              ].slice(0, 12),
            },
          };
        }

        return {
          ...prev,
          selectedOptions: { ...prev.selectedOptions, [currentQ.id]: nextSel },
        };
      });

      if (!isMulti && instantGrade && isReviewRedoTab) {
        setTabRedoAnswered((prev) => ({ ...prev, [currentQ.id]: true }));
      }
    },
    [currentQ, isFreshRedoSlot, practice.submittedKeys, quizRuleMode, isReviewRedoTab, onChangePractice, currentRound],
  );

  const handleSubmitMulti = useCallback(() => {
    if (!currentQ) return;
    const sel = isFreshRedoSlot ? [] : practice.selectedOptions[currentQ.id] ?? [];
    if (sel.length === 0) return;

    if (isReviewRedoTab) {
      setRetainedReviewIds((prev) => (prev.includes(currentQ.id) ? prev : [...prev, currentQ.id]));
      setTabRedoAnswered((prev) => ({ ...prev, [currentQ.id]: true }));
    }

    onChangePractice((prev) => {
      const picked = prev.selectedOptions[currentQ.id] ?? [];
      if (picked.length === 0) return prev;
      const ok = isExactMatch(picked, currentQ.answerKeys);
      const srs = computeNextSrsDue(ok ? 'correct' : 'wrong', prev.srsStreak[currentQ.id] ?? 0);
      const hist = prev.attemptHistory[currentQ.id] ?? [];
      return {
        ...prev,
        doneKeys: { ...prev.doneKeys, [currentQ.id]: true },
        submittedKeys: { ...prev.submittedKeys, [currentQ.id]: true },
        srsNextDue: { ...prev.srsNextDue, [currentQ.id]: srs.nextDue },
        srsStreak: { ...prev.srsStreak, [currentQ.id]: srs.nextStreak },
        attemptHistory: {
          ...prev.attemptHistory,
          [currentQ.id]: [
            { ts: Date.now(), mode: quizRuleMode, round: currentRound, selected: picked, isCorrect: ok },
            ...hist,
          ].slice(0, 12),
        },
      };
    });
  }, [currentQ, isFreshRedoSlot, practice.selectedOptions, isReviewRedoTab, onChangePractice, quizRuleMode, currentRound]);

  const handleRateSubjective = useCallback(
    (rating: SelfRating) => {
      if (!currentQ) return;
      if (isReviewRedoTab) {
        setRetainedReviewIds((prev) => (prev.includes(currentQ.id) ? prev : [...prev, currentQ.id]));
        setTabRedoAnswered((prev) => ({ ...prev, [currentQ.id]: true }));
      }
      onChangePractice((prev) => {
        const outcome = rating === 'mastered' ? 'correct' : rating === 'fuzzy' ? 'fuzzy' : 'wrong';
        const srs = computeNextSrsDue(outcome, prev.srsStreak[currentQ.id] ?? 0);
        const hist = prev.attemptHistory[currentQ.id] ?? [];
        return {
          ...prev,
          doneKeys: { ...prev.doneKeys, [currentQ.id]: true },
          submittedKeys: { ...prev.submittedKeys, [currentQ.id]: true },
          selfRatings: { ...prev.selfRatings, [currentQ.id]: rating },
          srsNextDue: { ...prev.srsNextDue, [currentQ.id]: srs.nextDue },
          srsStreak: { ...prev.srsStreak, [currentQ.id]: srs.nextStreak },
          attemptHistory: {
            ...prev.attemptHistory,
            [currentQ.id]: [
              { ts: Date.now(), mode: quizRuleMode, round: currentRound, selfRating: rating },
              ...hist,
            ].slice(0, 12),
          },
        };
      });
      setShowAnswerMap((m) => ({ ...m, [currentQ.id]: true }));
    },
    [currentQ, isReviewRedoTab, onChangePractice, quizRuleMode, currentRound],
  );

  const handleMarkSubjectiveDone = useCallback(
    (qid: string) => {
      onChangePractice((prev) => ({
        ...prev,
        doneKeys: { ...prev.doneKeys, [qid]: true },
      }));
    },
    [onChangePractice],
  );

  const handleChangeBlank = useCallback(
    (blankId: string, value: string) => {
      if (!currentQ || !currentQ.codeBlank) return;
      const isSubmitted = !isFreshRedoSlot && Boolean(practice.submittedKeys[currentQ.id]);
      if (isSubmitted) return;
      onChangePractice((prev) => ({
        ...prev,
        blankAnswers: {
          ...prev.blankAnswers,
          [currentQ.id]: {
            ...(isFreshRedoSlot ? {} : prev.blankAnswers[currentQ.id] ?? {}),
            [blankId]: value,
          },
        },
      }));
    },
    [currentQ, isFreshRedoSlot, practice.submittedKeys, onChangePractice],
  );

  const handleSubmitBlanks = useCallback(() => {
    if (!currentQ || !currentQ.codeBlank) return;
    if (isReviewRedoTab) {
      setRetainedReviewIds((prev) => (prev.includes(currentQ.id) ? prev : [...prev, currentQ.id]));
      setTabRedoAnswered((prev) => ({ ...prev, [currentQ.id]: true }));
    }
    const exercise = currentQ.codeBlank;
    onChangePractice((prev) => {
      const inputs = prev.blankAnswers[currentQ.id] ?? {};
      const res = gradeCodeBlankExercise(exercise, inputs);
      const srs = computeNextSrsDue(res.allCorrect ? 'correct' : 'wrong', prev.srsStreak[currentQ.id] ?? 0);
      const hist = prev.attemptHistory[currentQ.id] ?? [];
      return {
        ...prev,
        doneKeys: { ...prev.doneKeys, [currentQ.id]: true },
        submittedKeys: { ...prev.submittedKeys, [currentQ.id]: true },
        srsNextDue: { ...prev.srsNextDue, [currentQ.id]: srs.nextDue },
        srsStreak: { ...prev.srsStreak, [currentQ.id]: srs.nextStreak },
        attemptHistory: {
          ...prev.attemptHistory,
          [currentQ.id]: [
            {
              ts: Date.now(),
              mode: quizRuleMode,
              round: currentRound,
              blankScore: { correct: res.correct, total: res.total },
              isCorrect: res.allCorrect,
            },
            ...hist,
          ].slice(0, 12),
        },
      };
    });
  }, [currentQ, isReviewRedoTab, onChangePractice, quizRuleMode, currentRound]);

  const handleResetCurrentQuestion = useCallback(() => {
    if (!currentQ) return;
    onChangePractice((prev) => {
      const nextSelected = { ...prev.selectedOptions };
      const nextBlanks = { ...prev.blankAnswers };
      const nextSubmitted = { ...prev.submittedKeys };
      const nextRatings = { ...prev.selfRatings };
      const nextDone = { ...prev.doneKeys };
      delete nextSelected[currentQ.id];
      delete nextBlanks[currentQ.id];
      delete nextSubmitted[currentQ.id];
      delete nextRatings[currentQ.id];
      delete nextDone[currentQ.id];
      return {
        ...prev,
        selectedOptions: nextSelected,
        blankAnswers: nextBlanks,
        submittedKeys: nextSubmitted,
        selfRatings: nextRatings,
        doneKeys: nextDone,
      };
    });
    setShowAnswerMap((m) => ({ ...m, [currentQ.id]: false }));
    setRetryNonceMap((m) => ({ ...m, [currentQ.id]: (m[currentQ.id] ?? 0) + 1 }));
    if (isReviewRedoTab) {
      setTabRedoAnswered((prev) => {
        const next = { ...prev };
        delete next[currentQ.id];
        return next;
      });
    }
    showToast('已重置该题作答状态');
  }, [currentQ, onChangePractice, isReviewRedoTab, showToast]);

  const handleCaptureQuestionShot = useCallback(
    async (
      q: StudyQuestion,
      displayedOptions: DisplayedOptionItem[],
      selectedOriginalKeys: string[],
      selfDraft: string,
      selfRating?: SelfRating,
      blankInputs?: Record<string, string>,
    ) => {
      if (capturingShotId) return;
      setCapturingShotId(q.id);
      try {
        const figureDataUrl = q.figureMedia ? grabRenderedFigureDataUrl(q.id) : null;
        const res = await captureAndCopyQuestionScreenshot({
          question: q,
          displayedOptions,
          selectedOriginalKeys,
          blankInputs,
          figureDataUrl,
          selfDraft,
          selfRating,
        });
        setCopiedShotId(q.id);
        window.setTimeout(() => setCopiedShotId((cur) => (cur === q.id ? null : cur)), 2000);
        if (res.mode === 'clipboard') {
          showToast('已复制题目与我的作答截图到剪贴板，不含答案解析，可直接粘贴');
        } else {
          showToast('当前环境限制写入剪贴板，已自动保存 PNG 图片文件');
        }
      } catch (err) {
        showToast(err instanceof Error ? `截图失败：${err.message}` : '截图生成失败，请重试');
      } finally {
        setCapturingShotId(null);
      }
    },
    [capturingShotId, showToast],
  );

  const handleStartNewRound = useCallback(
    (deckId: number, qids: string[]) => {
      onChangePractice((prev) => {
        const nextSelected = { ...prev.selectedOptions };
        const nextBlanks = { ...prev.blankAnswers };
        const nextSubmitted = { ...prev.submittedKeys };
        const nextRatings = { ...prev.selfRatings };
        const nextDone = { ...prev.doneKeys };
        for (const id of qids) {
          delete nextSelected[id];
          delete nextBlanks[id];
          delete nextSubmitted[id];
          delete nextRatings[id];
          delete nextDone[id];
        }
        const nextRound = (prev.paperRounds[deckId] ?? 1) + 1;
        return {
          ...prev,
          selectedOptions: nextSelected,
          blankAnswers: nextBlanks,
          submittedKeys: nextSubmitted,
          selfRatings: nextRatings,
          doneKeys: nextDone,
          paperRounds: { ...prev.paperRounds, [deckId]: nextRound },
        };
      });
      setLastSubmission(null);
      setShowAnswerMap({});
      setCurIndex(0);
      roundStartTsRef.current = Date.now();
      showToast(`已开启第 ${(practice.paperRounds[deckId] ?? 1) + 1} 轮重刷，所有选项已重新乱序`);
    },
    [onChangePractice, practice.paperRounds, showToast],
  );

  const handleSubmitRoundNow = useCallback(() => {
    if (activeQuestions.length === 0) return;
    let objCorrect = 0;
    let objTotal = 0;
    let openMastered = 0;
    let openRated = 0;
    const wrongIds: string[] = [];

    onChangePractice((prev) => {
      const nextSubmitted = { ...prev.submittedKeys };
      const nextDone = { ...prev.doneKeys };
      const nextSrsDue = { ...prev.srsNextDue };
      const nextSrsStreak = { ...prev.srsStreak };
      const nextHist = { ...prev.attemptHistory };

      for (const q of activeQuestions) {
        if (isCodeBlankQuestion(q) && q.codeBlank) {
          objTotal += 1;
          const inputs = prev.blankAnswers[q.id] ?? {};
          const res = gradeCodeBlankExercise(q.codeBlank, inputs);
          if (res.filled > 0) {
            nextSubmitted[q.id] = true;
            nextDone[q.id] = true;
          }
          if (res.allCorrect) {
            objCorrect += 1;
          } else {
            wrongIds.push(q.id);
          }
          if (res.filled > 0 && !prev.submittedKeys[q.id]) {
            const srs = computeNextSrsDue(res.allCorrect ? 'correct' : 'wrong', prev.srsStreak[q.id] ?? 0);
            nextSrsDue[q.id] = srs.nextDue;
            nextSrsStreak[q.id] = srs.nextStreak;
            nextHist[q.id] = [
              {
                ts: Date.now(),
                mode: quizRuleMode,
                round: currentRound,
                blankScore: { correct: res.correct, total: res.total },
                isCorrect: res.allCorrect,
              },
              ...(prev.attemptHistory[q.id] ?? []),
            ].slice(0, 12);
          }
        } else if (q.options.length > 0) {
          objTotal += 1;
          const sel = prev.selectedOptions[q.id] ?? [];
          const ok = isExactMatch(sel, q.answerKeys);
          if (sel.length > 0) {
            nextSubmitted[q.id] = true;
            nextDone[q.id] = true;
          }
          if (ok) {
            objCorrect += 1;
          } else {
            wrongIds.push(q.id);
          }
          if (sel.length > 0 && !prev.submittedKeys[q.id]) {
            const srs = computeNextSrsDue(ok ? 'correct' : 'wrong', prev.srsStreak[q.id] ?? 0);
            nextSrsDue[q.id] = srs.nextDue;
            nextSrsStreak[q.id] = srs.nextStreak;
            nextHist[q.id] = [
              { ts: Date.now(), mode: quizRuleMode, round: currentRound, selected: sel, isCorrect: ok },
              ...(prev.attemptHistory[q.id] ?? []),
            ].slice(0, 12);
          }
        } else {
          const r = prev.selfRatings[q.id];
          if (r) {
            openRated += 1;
            if (r === 'mastered') openMastered += 1;
            else if (r === 'missed') wrongIds.push(q.id);
          }
        }
      }

      const denom = objTotal + openRated;
      const accuracyPct = denom > 0 ? Math.round(((objCorrect + openMastered) / denom) * 100) : 0;
      const sub: PaperSubmission = {
        id: `sub-${Date.now()}`,
        paperId: activeDeckInfo.deckId,
        paperCode: activeDeckInfo.code,
        paperTitle: activeDeckInfo.title,
        round: currentRound,
        ts: Date.now(),
        totalQuestions: activeQuestions.length,
        objectiveCorrect: objCorrect,
        objectiveTotal: objTotal,
        openMastered,
        openRated,
        accuracyPct,
        wrongQuestionIds: wrongIds,
      };
      setLastSubmission(sub);
      const elapsed = Math.max(1, Math.round((Date.now() - roundStartTsRef.current) / 1000));
      setLastSubmissionElapsedSec(elapsed);
      return {
        ...prev,
        submittedKeys: nextSubmitted,
        doneKeys: nextDone,
        srsNextDue: nextSrsDue,
        srsStreak: nextSrsStreak,
        attemptHistory: nextHist,
        paperSubmissions: [sub, ...prev.paperSubmissions].slice(0, 60),
      };
    });

    setShowAnswerMap((prev) => {
      const next = { ...prev };
      for (const q of activeQuestions) next[q.id] = true;
      return next;
    });
    setTimerRunning(false);
    setShowDashboard(true);
    showToast('已结算成绩并写入历次正确率曲线');
  }, [activeQuestions, onChangePractice, quizRuleMode, currentRound, activeDeckInfo, showToast]);

  autoSubmitRef.current = handleSubmitRoundNow;

  const handleDrillWrongIds = useCallback(
    (ids: string[], title: string) => {
      const valid = ids.filter((id) => qById.has(id));
      if (valid.length === 0) return;
      const nextSid = customSessionId + 1;
      setCustomSessionId(nextSid);
      setCustomSessionIds(valid);
      setCustomSessionTitle(title);
      setTypeFilter('ALL');
      setSectionFilter('ALL');
      setBrowseReturnActive(false);
      setBankTab('custom');
      setCurIndex(0);
      setLastSubmission(null);
      setShowAnswerMap({});
      onChangePractice((prev) => {
        const nextSelected = { ...prev.selectedOptions };
        const nextBlanks = { ...prev.blankAnswers };
        const nextSubmitted = { ...prev.submittedKeys };
        const nextRatings = { ...prev.selfRatings };
        for (const id of valid) {
          delete nextSelected[id];
          delete nextBlanks[id];
          delete nextSubmitted[id];
          delete nextRatings[id];
        }
        return {
          ...prev,
          selectedOptions: nextSelected,
          blankAnswers: nextBlanks,
          submittedKeys: nextSubmitted,
          selfRatings: nextRatings,
        };
      });
      roundStartTsRef.current = Date.now();
      showToast(`已生成专项队列：${title}`);
      window.setTimeout(() => {
        quizAreaRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);
    },
    [qById, customSessionId, onChangePractice, showToast],
  );

  const handleDrillCategory = useCallback(
    (label: string, wrongIds: string[], allIds: string[]) => {
      const pool = wrongIds.length > 0 ? wrongIds : shuffleArray(allIds).slice(0, 20);
      const title =
        wrongIds.length > 0 ? `${label} 错题专练 ${wrongIds.length} 题` : `${label} 随机专练 ${pool.length} 题`;
      handleDrillWrongIds(pool, title);
    },
    [handleDrillWrongIds],
  );

  const handleGenerateCustomQuiz = useCallback(() => {
    const trackPaperIds = new Set(
      dataset.papers.filter((p) => customTracks.includes(p.track)).map((p) => p.id),
    );
    let pool = dataset.questions.filter(
      (q) =>
        trackPaperIds.has(q.paperId) &&
        customSections.includes(q.sectionTag) &&
        (!customOnlyMcq || isObjectiveGradable(q)),
    );
    if (pool.length === 0) {
      showToast('当前筛选条件下没有匹配题目，请放宽专题或维度选择');
      return;
    }
    if (customShuffle) pool = shuffleArray(pool);
    const picked = customCount > 0 ? pool.slice(0, customCount) : pool;
    const nextSid = customSessionId + 1;
    setCustomSessionId(nextSid);
    setCustomSessionIds(picked.map((q) => q.id));
    setCustomSessionTitle(`自由组卷冲刺 #${nextSid - 1000}`);
    setTypeFilter('ALL');
    setSectionFilter('ALL');
    setBrowseReturnActive(false);
    setCurIndex(0);
    setLastSubmission(null);
    setShowAnswerMap({});
    roundStartTsRef.current = Date.now();
    showToast(`已抽取 ${picked.length} 道题目进入自由组卷`);
  }, [
    dataset.papers,
    dataset.questions,
    customTracks,
    customSections,
    customOnlyMcq,
    customShuffle,
    customCount,
    customSessionId,
    showToast,
  ]);

  const handleCopyTutorPrompt = useCallback(async () => {
    if (!currentQ) return;
    const optLines =
      currentShuffled?.entries.map((e) => `${e.displayKey}. ${e.item.text}`).join('\n') ?? '';
    const provLines = currentQ.provenance
      .map((p, idx) => `${idx + 1}. [${p.docTitle}, ${p.section}, p.${p.page}] "${p.quote}"`)
      .join('\n');
    const prompt = [
      `请针对以下卫星编队容错控制论文题目做深入分步讲解，并逐项核对公式与论文原文依据：`,
      ``,
      `【题号与分类】${currentQ.id} | ${currentQ.type} | ${currentQ.sectionTag} | ${currentQ.proofNode}`,
      `【题目标题】${currentQ.title}`,
      `【题干】`,
      currentQ.stemMarkdown,
      optLines ? `\n【选项】\n${optLines}` : '',
      `\n【论文原文逐字出处】\n${provLines}`,
    ]
      .filter(Boolean)
      .join('\n');
    await copyToClipboard(prompt);
    showToast('已复制结构化精讲提问词，可直接粘贴提问');
  }, [currentQ, currentShuffled, showToast]);

  const handleExportWrongBook = () => {
    if (wrongQuestions.length === 0) {
      showToast('错题本为空，暂无可导出题目');
      return;
    }
    const lines = [
      `# 卫星编队容错控制全文献错题本`,
      ``,
      `导出时间：${new Date().toLocaleString()}`,
      `错题总数：${wrongQuestions.length} 题`,
      ``,
      ...wrongQuestions.flatMap((q, i) => [
        `## ${i + 1}. [${q.id}] ${q.title}`,
        `- 题型：${q.type} | 维度：${q.sectionTag} | 节点：${q.proofNode}`,
        ``,
        q.stemMarkdown,
        ``,
        ...(q.options.length > 0 ? q.options.map((o) => `- ${o.key}. ${o.text}`) : []),
        ``,
        `**参考答案与解析**：`,
        q.answerMarkdown,
        ``,
        `**原文出处**：`,
        ...q.provenance.map((p) => `> [${p.docTitle}, p.${p.page}] "${p.quote}"`),
        ``,
        `---`,
        ``,
      ]),
    ];
    downloadTextFile(`sat-study-wrong-book-${new Date().toISOString().slice(0, 10)}.md`, lines.join('\n'), 'text/markdown;charset=utf-8');
    showToast(`已导出 ${wrongQuestions.length} 道错题到 Markdown 文件`);
  };

  const handleExportBackup = () => {
    const payload = JSON.stringify(
      { version: 2, exportedAt: new Date().toISOString(), practice },
      null,
      2,
    );
    downloadTextFile(`sat-study-progress-${new Date().toISOString().slice(0, 10)}.json`, payload, 'application/json;charset=utf-8');
    showToast('已导出本地刷题进度备份 JSON');
  };

  const handleImportFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || '{}'));
        const nextState = parsed.practice ?? parsed;
        if (!nextState || typeof nextState !== 'object' || !nextState.doneKeys) {
          showToast('备份文件格式不匹配，未导入');
          return;
        }
        onChangePractice((prev) => ({ ...prev, ...nextState }));
        showToast('已成功导入本地刷题进度备份');
      } catch {
        showToast('JSON 解析失败，请检查文件是否完整');
      }
    };
    reader.readAsText(file);
  };

  // Keyboard shortcuts: Left/Right to switch question, A-D / 1-4 to pick MCQ option
  useEffect(() => {
    if (bankTab === 'browse' || activeQuestions.length === 0) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (document.querySelector('.modal-scrim, .drawer-scrim, .sheet-backdrop')) return;

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setCurIndex((i) => Math.max(0, i - 1));
        return;
      }
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        setCurIndex((i) => Math.min(activeQuestions.length - 1, i + 1));
        return;
      }
      if (!currentQ || !currentShuffled || currentQ.options.length === 0) return;
      const upper = e.key.toUpperCase();
      let displayKey: string | null = null;
      if (['A', 'B', 'C', 'D', 'E', 'F'].includes(upper)) {
        displayKey = upper;
      } else if (['1', '2', '3', '4', '5', '6'].includes(e.key)) {
        const idx = Number(e.key) - 1;
        displayKey = currentShuffled.entries[idx]?.displayKey ?? null;
      }
      if (displayKey) {
        const origKey = currentShuffled.displayToOrig[displayKey];
        if (origKey) {
          e.preventDefault();
          handlePickOption(origKey);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [bankTab, activeQuestions.length, currentQ, currentShuffled, handlePickOption]);

  // Browse search list
  const browseFilterCounts = useMemo(() => {
    let wrong = 0;
    let bookmarked = 0;
    let undone = 0;
    for (const q of dataset.questions) {
      if (isCurrentlyWrong(q, practice)) wrong += 1;
      if (practice.bookmarkedKeys[q.id]) bookmarked += 1;
      if (!isQuestionDone(q, practice)) undone += 1;
    }
    return { wrong, bookmarked, undone };
  }, [dataset.questions, practice]);

  const browseList = useMemo(() => {
    const kw = browseQuery.trim().toLowerCase();
    const trackPaperIds =
      browseTrack === 'ALL'
        ? null
        : new Set(dataset.papers.filter((p) => p.track === browseTrack).map((p) => p.id));

    return dataset.questions.filter((q) => {
      if (trackPaperIds && !trackPaperIds.has(q.paperId)) return false;
      if (browseSection !== 'ALL' && q.sectionTag !== browseSection) return false;
      if (browseType !== 'ALL' && q.type !== browseType) return false;
      if (browseOnlyWrong && !isCurrentlyWrong(q, practice)) return false;
      if (browseOnlyBookmarked && !practice.bookmarkedKeys[q.id]) return false;
      if (browseOnlyUndone && isQuestionDone(q, practice)) return false;
      if (!kw) return true;
      return (
        q.id.toLowerCase().includes(kw) ||
        q.paperCode.toLowerCase().includes(kw) ||
        q.title.toLowerCase().includes(kw) ||
        q.stemMarkdown.toLowerCase().includes(kw) ||
        q.answerMarkdown.toLowerCase().includes(kw) ||
        q.proofNode.toLowerCase().includes(kw) ||
        q.provenance.some((p) => p.quote.toLowerCase().includes(kw) || p.docTitle.toLowerCase().includes(kw))
      );
    });
  }, [
    dataset.papers,
    dataset.questions,
    browseTrack,
    browseSection,
    browseType,
    browseOnlyWrong,
    browseOnlyBookmarked,
    browseOnlyUndone,
    browseQuery,
    practice,
  ]);

  const browsePageItems = useMemo(() => {
    const start = (browsePage - 1) * 15;
    return browseList.slice(start, start + 15);
  }, [browseList, browsePage]);

  // Render Answer Sheet (shared by sticky desktop rail & mobile slide-up sheet)
  const renderAnswerSheet = (onSelectCell?: () => void) => {
    const totalPct =
      activeQuestions.length > 0
        ? Math.round((dashboardStats.deckTotalDone / activeQuestions.length) * 100)
        : 0;

    return (
      <div className="sheet-card">
        <div className="sheet-card__head">
          <div>
            <strong>答题卡</strong>
            <span className="sheet-card__sub num">
              {activeQuestions.length} 题 | 第 {currentRound} 轮
            </span>
          </div>
          {activeQuestions.length > 0 && (
            <span className="badge badge--accent num">
              已做 {dashboardStats.deckTotalDone}/{activeQuestions.length}
            </span>
          )}
        </div>

        {activeQuestions.length > 0 && (
          <div className="sheet-live-acc num" aria-label="实时正确率">
            <span className="sheet-live-acc__ok">对 {dashboardStats.deckGradedCorrect} 题</span>
            <span className="sheet-live-acc__sep">|</span>
            <span className="sheet-live-acc__err">错 {dashboardStats.deckGradedWrong} 题</span>
            {dashboardStats.deckGradedFuzzy > 0 && (
              <>
                <span className="sheet-live-acc__sep">|</span>
                <span className="sheet-live-acc__fuzzy">模糊 {dashboardStats.deckGradedFuzzy}</span>
              </>
            )}
            <strong
              className={
                dashboardStats.deckLiveAccPct === null
                  ? 'sheet-live-acc__pct'
                  : dashboardStats.deckLiveAccPct >= 80
                    ? 'sheet-live-acc__pct sheet-live-acc__pct--good'
                    : dashboardStats.deckLiveAccPct >= 60
                      ? 'sheet-live-acc__pct sheet-live-acc__pct--mid'
                      : 'sheet-live-acc__pct sheet-live-acc__pct--bad'
              }
            >
              实时 {dashboardStats.deckLiveAccPct !== null ? `${dashboardStats.deckLiveAccPct}%` : '—'}
            </strong>
          </div>
        )}

        {activeQuestions.length > 0 && (
          <div className="sheet-progress">
            <div className="mini-progress mini-progress--md">
              <span className="mini-progress__fill" style={{ width: `${totalPct}%` }} />
            </div>
            <div className="sheet-progress__meta num">
              {dashboardStats.deckObjTotal > 0 && (
                <span>
                  选择 {dashboardStats.deckObjDone + dashboardStats.deckObjPending}/{dashboardStats.deckObjTotal}
                  {dashboardStats.deckObjDone > 0 || dashboardStats.deckObjPending > 0
                    ? ` | 对 ${dashboardStats.deckObjCorrect} 错 ${dashboardStats.deckObjWrong}${dashboardStats.deckObjPending > 0 ? ` 待交 ${dashboardStats.deckObjPending}` : ''}`
                    : ''}
                </span>
              )}
              {dashboardStats.deckSubjTotal > 0 && (
                <span>
                  解答 {dashboardStats.deckSubjDone}/{dashboardStats.deckSubjTotal}
                  {dashboardStats.deckSubjDone > 0
                    ? ` | 掌握 ${dashboardStats.deckSubjMastered} 模糊 ${dashboardStats.deckSubjFuzzy} 不会 ${dashboardStats.deckSubjMissed}${dashboardStats.deckSubjUnrated > 0 ? ` 待评 ${dashboardStats.deckSubjUnrated}` : ''}`
                    : ''}
                </span>
              )}
            </div>
          </div>
        )}

        <div className="sheet-grid" role="list" aria-label="题号方格答题卡">
          {activeQuestions.map((q, idx) => {
            const isCurrent = idx === safeIndex;
            const freshRedo = isReviewRedoTab && !tabRedoAnswered[q.id];
            const isObj = isObjectiveGradable(q);
            const grade = freshRedo ? 'ungraded' : getGradeResult(q, practice);
            const rating = freshRedo ? undefined : practice.selfRatings[q.id];
            const hasPicked =
              !freshRedo &&
              isObj &&
              ((practice.selectedOptions[q.id]?.length ?? 0) > 0 ||
                (isCodeBlankQuestion(q) &&
                  Object.values(practice.blankAnswers[q.id] ?? {}).some((v) => v.trim().length > 0)));
            const hasSubjDraft =
              !freshRedo &&
              !isObj &&
              !rating &&
              Boolean(
                practice.doneKeys[q.id] ||
                  practice.submittedKeys[q.id] ||
                  (practice.selfDrafts[q.id] && practice.selfDrafts[q.id].trim().length > 0),
              );

            const isOk = grade === 'correct' || rating === 'mastered';
            const isWrong = grade === 'wrong' || rating === 'missed';
            const isFuzzy = rating === 'fuzzy';
            const isPending = !isOk && !isWrong && hasPicked;
            const isBookmarked = Boolean(practice.bookmarkedKeys[q.id]);

            let cls = 'sheet-cell num';
            if (isCurrent) cls += ' sheet-cell--active';
            if (isOk) cls += ' sheet-cell--ok';
            else if (isWrong) cls += ' sheet-cell--wrong';
            else if (isFuzzy) cls += ' sheet-cell--fuzzy';
            else if (hasSubjDraft) cls += ' sheet-cell--done';
            else if (isPending) cls += ' sheet-cell--picked';

            return (
              <button
                key={q.id}
                type="button"
                role="listitem"
                className={cls}
                aria-current={isCurrent ? 'step' : undefined}
                title={`第 ${idx + 1} 题 ${q.id} ${q.type} ${q.sectionTag}`}
                onClick={() => {
                  setCurIndex(idx);
                  onSelectCell?.();
                }}
              >
                <span className="sheet-cell__num">{idx + 1}</span>
                {isOk && <Check size={10} className="sheet-cell__mark" aria-hidden="true" />}
                {isWrong && <X size={10} className="sheet-cell__mark" aria-hidden="true" />}
                {isFuzzy && (
                  <span className="sheet-cell__glyph" aria-hidden="true">
                    ~
                  </span>
                )}
                {hasSubjDraft && (
                  <span className="sheet-cell__glyph sheet-cell__glyph--done" aria-hidden="true">
                    ✎
                  </span>
                )}
                {isPending && <span className="sheet-cell__dot" aria-hidden="true" />}
                {isBookmarked && <span className="sheet-cell__bm" aria-hidden="true" />}
              </button>
            );
          })}
        </div>

        <div className="sheet-legend" aria-label="答题卡状态图例">
          <span className="sheet-legend__item">
            <span className="sheet-legend__dot sheet-legend__dot--ok">✓</span>正确/掌握
          </span>
          <span className="sheet-legend__item">
            <span className="sheet-legend__dot sheet-legend__dot--wrong">✕</span>错误/不会
          </span>
          <span className="sheet-legend__item">
            <span className="sheet-legend__dot sheet-legend__dot--fuzzy">~</span>模糊
          </span>
          <span className="sheet-legend__item">
            <span className="sheet-legend__dot sheet-legend__dot--done">✎</span>已作答
          </span>
          <span className="sheet-legend__item">
            <span className="sheet-legend__dot sheet-legend__dot--picked">•</span>待交
          </span>
          <span className="sheet-legend__item">
            <span className="sheet-legend__dot sheet-legend__dot--cur" />当前
          </span>
        </div>

        <div className="sheet-actions">
          <button
            type="button"
            className="btn btn--primary btn--full"
            onClick={() => {
              handleSubmitRoundNow();
              onSelectCell?.();
            }}
          >
            <Send size={15} aria-hidden="true" />
            <span>{quizRuleMode === 'exam' ? '整卷交卷并计分' : '结算并记入历次正确率'}</span>
          </button>

          {!isReviewRedoTab && deckWrongQuestions.length > 0 && (
            <button
              type="button"
              className="btn btn--accent-outline btn--full"
              onClick={() => {
                handleDrillWrongIds(
                  deckWrongQuestions.map((q) => q.id),
                  `错题重做 ${activeDeckInfo.code} ${deckWrongQuestions.length} 题`,
                );
                onSelectCell?.();
              }}
            >
              <RotateCcw size={14} aria-hidden="true" />
              <span>重做错题 {deckWrongQuestions.length} 题</span>
            </button>
          )}

          <button
            type="button"
            className="btn btn--secondary btn--full"
            onClick={() => {
              const nextUndone = activeQuestions.findIndex(
                (q, idx) => idx > safeIndex && !isQuestionDone(q, practice),
              );
              const firstUndone =
                nextUndone >= 0
                  ? nextUndone
                  : activeQuestions.findIndex((q) => !isQuestionDone(q, practice));
              if (firstUndone >= 0) {
                setCurIndex(firstUndone);
                onSelectCell?.();
              } else {
                showToast('当前队列全部题目已完成');
              }
            }}
          >
            <ArrowRight size={14} aria-hidden="true" />
            <span>跳到下一未做</span>
          </button>

          {isReviewRedoTab ? (
            <button
              type="button"
              className="btn btn--secondary btn--full"
              onClick={() => {
                setTabRedoAnswered({});
                setRetainedReviewIds([]);
                setShowAnswerMap({});
                setReviewRedoRoundNonce((n) => n + 1);
                setCurIndex(0);
                onSelectCell?.();
                showToast('已重置当前重做队列并重新乱序全部选项');
              }}
            >
              <RotateCcw size={14} aria-hidden="true" />
              <span>重新乱序再刷一轮</span>
            </button>
          ) : (
            <button
              type="button"
              className="btn btn--secondary btn--full"
              onClick={() => {
                handleStartNewRound(
                  activeDeckInfo.deckId,
                  activeQuestions.map((q) => q.id),
                );
                onSelectCell?.();
              }}
            >
              <Play size={14} aria-hidden="true" />
              <span>开第 {currentRound + 1} 轮重刷</span>
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="mock-page">
      <ToastNotice message={toastMsg} />

      <input
        ref={fileInputRef}
        type="file"
        accept="application/json"
        className="visually-hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleImportFile(f);
          e.target.value = '';
        }}
      />

      {/* 5-Card Architectural KPI Strip (exact ds-exam-studio design) */}
      <section className="optics-kpi-grid" aria-label="刷题进度统计">
        <div className="optics-kpi-card">
          <span className="optics-kpi-card__label">题库总规模</span>
          <strong className="optics-kpi-card__val mono">{dataset.summary.totalQuestions}</strong>
          <span className="optics-kpi-card__sub">
            {dataset.summary.totalPapers} 篇论文 | 自动判分 {dashboardStats.gradableCount} 题
          </span>
        </div>
        <div className="optics-kpi-card">
          <span className="optics-kpi-card__label">已练习进度</span>
          <strong className="optics-kpi-card__val mono">
            {dashboardStats.totalAttemptedUnique} / {dataset.summary.totalQuestions}
          </strong>
          <span className="optics-kpi-card__sub">
            完成率{' '}
            {Math.round(
              (dashboardStats.totalAttemptedUnique / Math.max(1, dataset.summary.totalQuestions)) * 100,
            )}
            % | 已交 {dashboardStats.totalRounds} 轮
          </span>
        </div>
        <div className="optics-kpi-card">
          <span className="optics-kpi-card__label">最近与最高正确率</span>
          <strong className="optics-kpi-card__val mono">
            {dashboardStats.latestAcc !== null ? `${dashboardStats.latestAcc}%` : '—'}
          </strong>
          <span className="optics-kpi-card__sub">
            {dashboardStats.avgAcc !== null
              ? `均 ${dashboardStats.avgAcc}% | 最高 ${dashboardStats.bestAcc}%`
              : '完成首轮交卷后记录走势'}
          </span>
        </div>
        <div className="optics-kpi-card">
          <span className="optics-kpi-card__label">错题与待复习</span>
          <strong className="optics-kpi-card__val mono">{wrongQuestions.length}</strong>
          <span className="optics-kpi-card__sub">
            SRS 到期 {srsDueQuestions.length} 题 | 收藏 {bookmarkedQuestions.length} 题
          </span>
        </div>
        <div className="optics-kpi-card">
          <span className="optics-kpi-card__label">原文高亮实证</span>
          <strong className="optics-kpi-card__val mono">{dataset.summary.totalProvenanceLinks}</strong>
          <span className="optics-kpi-card__sub">
            {dataset.summary.totalPages} 页原件 | 每题附高亮截图
          </span>
        </div>
      </section>

      {/* Expandable Accuracy Trend & Weak-Spot Dashboard */}
      {showDashboard && (
        <section className="dashboard-panel" aria-label="刷题统计与正确率走势">
          <div className="dashboard-panel__chart">
            <AccuracyTrendChart
              submissions={practice.paperSubmissions}
              onStartFirstRound={() => {
                setBankTab('paper');
                quizAreaRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }}
            />

            <div className="weak-analysis-grid" aria-label="题型与六大维度弱项分析">
              <div className="weak-panel">
                <div className="weak-panel__head">
                  <strong>按题型正确率分析</strong>
                  <span className="weak-panel__hint">点击一键专练薄弱题型</span>
                </div>
                <div className="weak-panel__list">
                  {weakSpotStats.byType.map((row) => (
                    <div key={row.key} className="weak-row">
                      <div className="weak-row__main">
                        <span className="weak-row__label">{row.label}</span>
                        <span className="weak-row__meta num">
                          {row.attempted > 0
                            ? `对 ${row.correct}/${row.attempted} | ${row.accPct}% | 共 ${row.total} 题`
                            : `未作答 | 共 ${row.total} 题`}
                        </span>
                      </div>
                      <button
                        type="button"
                        className="btn btn--secondary btn--xs"
                        onClick={() => handleDrillCategory(row.label, row.wrongIds, row.questionIds)}
                      >
                        专练这一类
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <div className="weak-panel">
                <div className="weak-panel__head">
                  <strong>按六大论文板块正确率分析</strong>
                  <span className="weak-panel__hint">按正确率从低到高排序</span>
                </div>
                <div className="weak-panel__list">
                  {weakSpotStats.bySection.map((row) => (
                    <div key={row.key} className="weak-row">
                      <div className="weak-row__main">
                        <span className="weak-row__label">{row.label}</span>
                        <span className="weak-row__meta num">
                          {row.attempted > 0
                            ? `对 ${row.correct}/${row.attempted} | ${row.accPct}% | 共 ${row.total} 题`
                            : `未作答 | 共 ${row.total} 题`}
                        </span>
                      </div>
                      <button
                        type="button"
                        className="btn btn--secondary btn--xs"
                        onClick={() => handleDrillCategory(row.label, row.wrongIds, row.questionIds)}
                      >
                        专练这一类
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {practice.paperSubmissions.length > 0 && (
              <div className="table-scroll" style={{ marginTop: 'var(--space-4)' }}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>时间</th>
                      <th>论文 / 自由组卷</th>
                      <th>轮次</th>
                      <th>答对 / 总题</th>
                      <th>正确率</th>
                      <th>错题</th>
                      <th>操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {practice.paperSubmissions.slice(0, 12).map((sub) => {
                      const pctCls =
                        sub.accuracyPct >= 85
                          ? 'badge badge--success'
                          : sub.accuracyPct >= 60
                            ? 'badge badge--accent'
                            : 'badge badge--error';
                      const isExpanded = expandedSubId === sub.id;
                      return (
                        <tr key={sub.id}>
                          <td className="num">{formatTime(sub.ts)}</td>
                          <td>
                            <strong>
                              {sub.paperCode} {sub.paperTitle}
                            </strong>
                          </td>
                          <td className="num">第 {sub.round ?? 1} 轮</td>
                          <td className="num">
                            {sub.objectiveCorrect} / {sub.objectiveTotal}
                            {sub.openRated > 0 ? ` | 解答 ${sub.openMastered}/${sub.openRated}` : ''}
                          </td>
                          <td>
                            <span className={`${pctCls} num`}>{sub.accuracyPct}%</span>
                          </td>
                          <td className="num">{sub.wrongQuestionIds.length} 题</td>
                          <td>
                            <div className="btn-group">
                              {sub.wrongQuestionIds.length > 0 && (
                                <button
                                  type="button"
                                  className="btn btn--secondary btn--xs"
                                  onClick={() =>
                                    handleDrillWrongIds(
                                      sub.wrongQuestionIds,
                                      `重刷错题 ${sub.paperCode} 第${sub.round ?? 1}轮`,
                                    )
                                  }
                                >
                                  重刷 {sub.wrongQuestionIds.length} 错题
                                </button>
                              )}
                              {sub.wrongQuestionIds.length > 0 && (
                                <button
                                  type="button"
                                  className="btn btn--ghost btn--xs"
                                  onClick={() => setExpandedSubId(isExpanded ? null : sub.id)}
                                >
                                  {isExpanded ? '收起' : '预览'}
                                </button>
                              )}
                            </div>
                            {isExpanded && (
                              <div className="sub-wrong-preview">
                                {sub.wrongQuestionIds.slice(0, 8).map((wid) => {
                                  const wq = qById.get(wid);
                                  if (!wq) return null;
                                  return (
                                    <div key={wid} className="sub-wrong-item">
                                      <span>
                                        [{wq.id}] {wq.title}
                                      </span>
                                      <span className="badge badge--success">
                                        标答 {wq.answerKeys.length > 0 ? wq.answerKeys.join('') : '见解析'}
                                      </span>
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>
      )}

      {/* Unified Framed Sub-Tab & Controls Panel */}
      <section className="optics-bank-toolbar" ref={quizAreaRef} aria-label="刷题模式与操作栏">
        <div className="optics-subtab-bar" role="tablist" aria-label="刷题入口模式">
          {(
            [
              ['paper', '按论文与模块', dataset.papers.length],
              ['primary', '★ 新版主论文', primaryQuestions.length],
              ['figures', '图表精解', figureQuestions.length],
              ['code', '代码填空与仿真', codeQuestions.length],
              ['proofs', '定理证明专练', proofQuestions.length],
              ['custom', '自由组卷', null],
              ['srs', 'SRS 复习', srsDueQuestions.length],
              ['wrong', '错题本', wrongQuestions.length],
              ['bookmark', '收藏夹', bookmarkedQuestions.length],
              ['browse', '全库检索', dataset.summary.totalQuestions],
            ] as Array<[BankTab, string, number | null]>
          ).map(([id, label, count]) => (
            <button
              key={id}
              type="button"
              role="tab"
              className={bankTab === id ? 'optics-subtab optics-subtab--active' : 'optics-subtab'}
              aria-selected={bankTab === id}
              onClick={() => {
                setBankTab(id);
                setBrowseReturnActive(false);
                if (id !== 'browse') {
                  setTypeFilter('ALL');
                  setSectionFilter('ALL');
                  setCurIndex(0);
                  setLastSubmission(null);
                  roundStartTsRef.current = Date.now();
                }
              }}
            >
              <span>{label}</span>
              {count !== null && <span className="optics-pill-num mono">{count}</span>}
            </button>
          ))}
        </div>

        <div className="optics-toolbar-right">
          {bankTab !== 'browse' && (
            <div className="segmented" role="group" aria-label="判分方式">
              <button
                type="button"
                className="segmented__btn"
                aria-pressed={quizRuleMode === 'instant'}
                onClick={() => setQuizRuleMode('instant')}
              >
                即时判分
              </button>
              <button
                type="button"
                className="segmented__btn"
                aria-pressed={quizRuleMode === 'exam'}
                onClick={() => setQuizRuleMode('exam')}
              >
                整卷模考
              </button>
            </div>
          )}

          <button
            type="button"
            className={showDashboard ? 'btn btn--primary btn--sm' : 'btn btn--secondary btn--sm'}
            onClick={() => setShowDashboard((v) => !v)}
          >
            <TrendingUp size={14} aria-hidden="true" />
            <span>{showDashboard ? '收起走势' : `走势 ${dashboardStats.totalRounds}`}</span>
          </button>

          {practice.resumeState &&
            (practice.resumeState.paperId !== selectedPaperId || bankTab !== 'paper') && (
              <button
                type="button"
                className="btn btn--secondary btn--sm"
                onClick={() => {
                  const r = practice.resumeState!;
                  setBankTab('paper');
                  setSelectedPaperId(r.paperId);
                  setTypeFilter('ALL');
                  setSectionFilter('ALL');
                  setCurIndex(r.questionIdx);
                }}
              >
                继续 {practice.resumeState.paperCode}
              </button>
            )}

          <button
            type="button"
            className="btn btn--secondary btn--sm"
            onClick={handleExportWrongBook}
            title="导出错题本 Markdown"
          >
            <FileDown size={14} aria-hidden="true" />
            <span>错题导出</span>
          </button>
          <button
            type="button"
            className="btn btn--secondary btn--sm"
            onClick={handleExportBackup}
            title="导出本地进度备份 JSON"
          >
            <Download size={14} aria-hidden="true" />
            <span>导出进度</span>
          </button>
          <button
            type="button"
            className="btn btn--secondary btn--sm"
            onClick={() => fileInputRef.current?.click()}
            title="导入本地进度备份 JSON"
          >
            <Upload size={14} aria-hidden="true" />
            <span>导入进度</span>
          </button>
          <UsageTipPopover summary="支持即时判分与整卷模考双模式，键盘 A-D 或 1-4 可快速作答选择题，左右方向键切题。每道题下方均附论文原页高亮截图与英文逐字引文，点击可放大切片或进入整页精读。" />
        </div>
      </section>

      {/* Mode A: Architectural Paper Selector Grid + Combobox + Quick Prev/Next & Source PDF */}
      {bankTab === 'paper' && activePaper && (
        <section className="optics-paper-panel" aria-label="论文题库选择与进度面板">
          <div className="optics-paper-bar">
            <div className="paper-picker-nav">
              <button
                type="button"
                className="btn btn--secondary btn--sm paper-picker-nav__step"
                disabled={!paperNavInfo.prevPaper}
                title={paperNavInfo.prevPaper ? `切到上一篇：${paperNavInfo.prevPaper.code}` : '已是第一篇'}
                onClick={() => {
                  if (!paperNavInfo.prevPaper) return;
                  setSelectedPaperId(paperNavInfo.prevPaper.id);
                  setCurIndex(0);
                  setLastSubmission(null);
                  roundStartTsRef.current = Date.now();
                }}
              >
                <ArrowLeft size={14} aria-hidden="true" />
                <span>上一篇</span>
              </button>
              <div className="paper-picker-bar__combo">
                <PaperCombobox
                  papers={dataset.papers}
                  selectedPaperId={selectedPaperId}
                  paperRounds={practice.paperRounds}
                  paperDoneCounts={paperDoneCounts}
                  onSelectPaper={(id) => {
                    setSelectedPaperId(id);
                    setCurIndex(0);
                    setLastSubmission(null);
                    roundStartTsRef.current = Date.now();
                  }}
                />
              </div>
              <button
                type="button"
                className="btn btn--secondary btn--sm paper-picker-nav__step"
                disabled={!paperNavInfo.nextPaper}
                title={paperNavInfo.nextPaper ? `切到下一篇：${paperNavInfo.nextPaper.code}` : '已是最后一篇'}
                onClick={() => {
                  if (!paperNavInfo.nextPaper) return;
                  setSelectedPaperId(paperNavInfo.nextPaper.id);
                  setCurIndex(0);
                  setLastSubmission(null);
                  roundStartTsRef.current = Date.now();
                }}
              >
                <span>下一篇</span>
                <ArrowRight size={14} aria-hidden="true" />
              </button>
            </div>

            <div className="btn-group">
              <button
                type="button"
                className="btn btn--secondary btn--sm"
                onClick={() =>
                  onOpenDrawer({
                    docId: activePaper.docId,
                    page: 1,
                    initialMode: 'full',
                    role: activePaper.id === 0 ? '初稿主论文' : '核心参考文献',
                  })
                }
                title={`站内翻阅：${activePaper.titleEn}`}
              >
                <FileText size={14} aria-hidden="true" />
                <span>查看原论文 PDF</span>
              </button>
              <button
                type="button"
                className={dossierExpanded ? 'btn btn--primary btn--sm' : 'btn btn--secondary btn--sm'}
                onClick={() => setDossierExpanded((v) => !v)}
              >
                <BookOpen size={14} aria-hidden="true" />
                <span>{dossierExpanded ? '收起论文导读' : '论文导读与大纲'}</span>
              </button>
              <button
                type="button"
                className={paperGridOpen ? 'btn btn--primary btn--sm' : 'btn btn--secondary btn--sm'}
                onClick={() => setPaperGridOpen((v) => !v)}
              >
                <Grid2x2 size={14} aria-hidden="true" />
                <span>{paperGridOpen ? '收起论文网格' : `展开 ${dataset.papers.length} 篇网格`}</span>
              </button>
            </div>
          </div>

          {dossierExpanded && (
            <div className="paper-dossier-strip">
              <div className="paper-dossier-strip__head">
                <div className="badge-row">
                  <span className="badge badge--ink mono">{activePaper.code}</span>
                  <span className="badge badge--accent">{activePaper.track}</span>
                  <span className="badge num">
                    {activePaper.venue} {activePaper.year}
                  </span>
                  <span className="badge num">
                    {activePaper.pages} 页 | {activePaper.sizeMb} MB
                  </span>
                </div>
                <strong className="paper-dossier-strip__title">{activePaper.titleZh}</strong>
                <p className="paper-dossier-strip__en">{activePaper.titleEn}</p>
                <p className="paper-dossier-strip__authors">{activePaper.authors}</p>
              </div>
              {activePaper.coreTakeaway && (
                <div className="paper-dossier-strip__takeaway">
                  <RichMathMarkdown content={activePaper.coreTakeaway} inline />
                </div>
              )}
              {activePaper.proofOutline.length > 0 && (
                <div className="outline-strip__pills">
                  {activePaper.proofOutline.map((node, idx) => (
                    <button
                      key={`${activePaper.code}-out-${idx}`}
                      type="button"
                      className="outline-pill"
                      onClick={() =>
                        onOpenDrawer({
                          docId: activePaper.docId,
                          page: node.page,
                          initialMode: 'full',
                          role: activePaper.id === 0 ? '初稿主论文' : '核心参考文献',
                          whyRelevant: node.summary,
                        })
                      }
                    >
                      <span>{node.label}</span>
                      <span className="outline-pill__pg mono">p.{node.page}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {paperGridOpen && (
            <>
              <ScrollStrip role="group" ariaLabel="按研究专题筛选论文卡片">
                <button
                  type="button"
                  className={paperTrackFilter === 'ALL' ? 'chip chip--active chip--sm' : 'chip chip--sm'}
                  aria-pressed={paperTrackFilter === 'ALL'}
                  onClick={() => setPaperTrackFilter('ALL')}
                >
                  <span>全部专题</span>
                  <span className="chip__count num">{dataset.papers.length}</span>
                </button>
                {dataset.summary.tracks.map((tr) => (
                  <button
                    key={tr.name}
                    type="button"
                    className={paperTrackFilter === tr.name ? 'chip chip--active chip--sm' : 'chip chip--sm'}
                    aria-pressed={paperTrackFilter === tr.name}
                    onClick={() => setPaperTrackFilter(tr.name)}
                  >
                    <span>{tr.name}</span>
                    <span className="chip__count num">{tr.count}</span>
                  </button>
                ))}
              </ScrollStrip>

              <div className="optics-paper-grid" role="list" aria-label="全部论文题库卡片列表">
                {visibleGridPapers.map((paper) => {
                  const done = paperDoneCounts[paper.id] ?? 0;
                  const pct = Math.round((done / Math.max(1, paper.questionCount)) * 100);
                  const active = paper.id === selectedPaperId;
                  const round = practice.paperRounds[paper.id] ?? 1;
                  return (
                    <button
                      key={paper.id}
                      type="button"
                      role="listitem"
                      className={
                        active ? 'optics-paper-card optics-paper-card--active' : 'optics-paper-card'
                      }
                      onClick={() => {
                        setSelectedPaperId(paper.id);
                        setCurIndex(0);
                        setLastSubmission(null);
                        roundStartTsRef.current = Date.now();
                      }}
                    >
                      <div className="optics-paper-card__top">
                        <span className="optics-paper-card__code mono">{paper.code}</span>
                        <span className="optics-paper-card__tag mono">
                          第 {round} 轮 |{' '}
                          {[
                            paper.mcqCount > 0 ? `${paper.mcqCount}选` : '',
                            (paper.blankCount ?? 0) > 0 ? `${paper.blankCount}填` : '',
                            paper.openCount > 0 ? `${paper.openCount}答` : '',
                          ]
                            .filter(Boolean)
                            .join(' ')}
                        </span>
                      </div>
                      <strong className="optics-paper-card__title">{paper.titleZh}</strong>
                      <div className="optics-paper-card__foot mono">
                        <span>
                          {done}/{paper.questionCount} 题 | {paper.venue} {paper.year}
                        </span>
                        <span>{pct}%</span>
                      </div>
                      <div className="optics-paper-card__bar">
                        <div className="optics-paper-card__fill" style={{ width: `${pct}%` }} />
                      </div>
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </section>
      )}

      {/* Mode B: Custom Sprint Quiz Generator */}
      {bankTab === 'custom' && (
        <section className="surface-card custom-gen-card" aria-label="自由组卷设置">
          <div className="exam100-panel__head">
            <div>
              <h3 className="exam100-panel__title">
                <Sparkles size={15} aria-hidden="true" />
                <span>自定义研究专题、论文板块与题量冲刺卷</span>
              </h3>
              <p className="exam100-panel__sub">
                自由勾选全部专题与板块维度，一键抽取含选择题与代码填空题在内的可自动判分冲刺套卷。
              </p>
            </div>
            <button type="button" className="btn btn--primary btn--sm" onClick={handleGenerateCustomQuiz}>
              <Shuffle size={14} aria-hidden="true" />
              <span>生成新一轮冲刺卷</span>
            </button>
          </div>

          <ScrollStrip role="group" ariaLabel="选择抽题研究专题">
            <button
              type="button"
              className={customTracks.length === allTrackNames.length ? 'chip chip--active' : 'chip'}
              aria-pressed={customTracks.length === allTrackNames.length}
              onClick={() => setCustomTracks([...allTrackNames])}
            >
              全选 {allTrackNames.length} 专题
            </button>
            {dataset.summary.tracks.map((tr) => {
              const on = customTracks.includes(tr.name);
              return (
                <button
                  key={tr.name}
                  type="button"
                  className={on ? 'chip chip--active' : 'chip'}
                  aria-pressed={on}
                  onClick={() =>
                    setCustomTracks((prev) =>
                      on ? (prev.length > 1 ? prev.filter((x) => x !== tr.name) : prev) : [...prev, tr.name],
                    )
                  }
                >
                  <span>{tr.name}</span>
                  <span className="chip__count num">{tr.count}篇</span>
                </button>
              );
            })}
          </ScrollStrip>

          <ScrollStrip role="group" ariaLabel="选择抽题论文板块">
            <button
              type="button"
              className={customSections.length === ALL_SECTIONS.length ? 'chip chip--active chip--sm' : 'chip chip--sm'}
              aria-pressed={customSections.length === ALL_SECTIONS.length}
              onClick={() => setCustomSections([...ALL_SECTIONS])}
            >
              全选 {ALL_SECTIONS.length} 维度
            </button>
            {ALL_SECTIONS.map((sec) => {
              const on = customSections.includes(sec);
              return (
                <button
                  key={sec}
                  type="button"
                  className={on ? 'chip chip--active chip--sm' : 'chip chip--sm'}
                  aria-pressed={on}
                  onClick={() =>
                    setCustomSections((prev) =>
                      on ? (prev.length > 1 ? prev.filter((x) => x !== sec) : prev) : [...prev, sec],
                    )
                  }
                >
                  {sec}
                </button>
              );
            })}
          </ScrollStrip>

          <div className="custom-quiz-controls">
              <ToggleSwitch
                checked={customOnlyMcq}
                onChange={setCustomOnlyMcq}
                label="仅抽选择与代码填空 自动判分"
              />
            <ToggleSwitch checked={customShuffle} onChange={setCustomShuffle} label="随机打乱题序" />
            <div className="btn-group">
              <span className="section-hint">题量：</span>
              {[10, 20, 30, 50, 0].map((cnt) => (
                <button
                  key={cnt}
                  type="button"
                  className={customCount === cnt ? 'chip chip--active chip--sm' : 'chip chip--sm'}
                  onClick={() => setCustomCount(cnt)}
                >
                  {cnt === 0 ? '全部' : `${cnt} 题`}
                </button>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Permanent Type & Section Filter Bar + Option Shuffle & Evidence Pin Switches */}
      {bankTab !== 'browse' && (
        <div className="type-filter-bar type-filter-bar--stacked" aria-label="题型、维度筛选与答题开关">
          <div className="type-filter-bar__rows">
            <ScrollStrip role="group" ariaLabel="按题型筛选当前队列" className="type-filter-bar__strip">
              {(
                [
                  ['ALL', '全部题型'],
                  ['单选题', '单选题'],
                  ['多选题', '多选题'],
                  ['代码填空题', '代码填空题'],
                  ['推导证明题', '推导证明题'],
                  ['综合解答题', '综合解答题'],
                ] as Array<[TypeFilter, string]>
              )
                .filter(([key]) => key === 'ALL' || typeFilterCounts[key] > 0 || typeFilter === key)
                .map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    className={typeFilter === key ? 'chip chip--active chip--sm' : 'chip chip--sm'}
                    aria-pressed={typeFilter === key}
                    onClick={() => {
                      setTypeFilter(key);
                      setCurIndex(0);
                    }}
                  >
                    <span>{label}</span>
                    <span className="chip__count num">{typeFilterCounts[key]}</span>
                  </button>
                ))}
            </ScrollStrip>

            <ScrollStrip role="group" ariaLabel="按六大维度筛选当前队列" className="type-filter-bar__strip">
              <button
                type="button"
                className={sectionFilter === 'ALL' ? 'chip chip--active chip--sm' : 'chip chip--sm'}
                aria-pressed={sectionFilter === 'ALL'}
                onClick={() => {
                  setSectionFilter('ALL');
                  setCurIndex(0);
                }}
              >
                <span>全部维度</span>
                <span className="chip__count num">{sectionFilterCounts.ALL}</span>
              </button>
              {ALL_SECTIONS.filter((sec) => sectionFilterCounts[sec] > 0 || sectionFilter === sec).map(
                (sec) => (
                  <button
                    key={sec}
                    type="button"
                    className={sectionFilter === sec ? 'chip chip--active chip--sm' : 'chip chip--sm'}
                    aria-pressed={sectionFilter === sec}
                    onClick={() => {
                      setSectionFilter(sec);
                      setCurIndex(0);
                    }}
                  >
                    <span>{sec}</span>
                    <span className="chip__count num">{sectionFilterCounts[sec]}</span>
                  </button>
                ),
              )}
            </ScrollStrip>
          </div>

          <div className="type-filter-bar__right type-filter-bar__switches">
            <ToggleSwitch
              id="sat-option-shuffle-switch"
              checked={shuffleEnabled}
              onChange={handleToggleShuffle}
              label="选项自动乱序"
            />
            <ToggleSwitch
              id="sat-evidence-pin-switch"
              checked={alwaysShowEvidence}
              onChange={handleTogglePinEvidence}
              label="原文截图常驻"
            />
          </div>
        </div>
      )}

      {/* Exam Mode Countdown Timer Bar */}
      {bankTab !== 'browse' && quizRuleMode === 'exam' && (
        <div className="exam-timer-bar" role="region" aria-label="整卷模考计时器">
          <div className="exam-timer-bar__left">
            <Timer size={16} aria-hidden="true" />
            <strong>整卷模考倒计时</strong>
            <span
              className={
                timerRemainingSec <= 300
                  ? 'exam-timer-readout exam-timer-readout--warn num'
                  : 'exam-timer-readout num'
              }
            >
              {formatCountdown(timerRemainingSec)}
            </span>
          </div>
          <div className="btn-group">
            <select
              className="select-input"
              aria-label="选择模考时长"
              value={timerDurationMin}
              disabled={timerRunning}
              onChange={(e) => {
                const mins = Number(e.target.value);
                setTimerDurationMin(mins);
                setTimerRemainingSec(mins * 60);
              }}
            >
              {[30, 60, 90, 120].map((m) => (
                <option key={m} value={m}>
                  {m} 分钟
                </option>
              ))}
            </select>
            <button
              type="button"
              className={timerRunning ? 'btn btn--secondary btn--sm' : 'btn btn--primary btn--sm'}
              onClick={() => setTimerRunning((r) => !r)}
            >
              {timerRunning ? <Pause size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
              <span>{timerRunning ? '暂停' : '开始计时'}</span>
            </button>
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              onClick={() => {
                setTimerRunning(false);
                setTimerRemainingSec(timerDurationMin * 60);
              }}
            >
              <RotateCcw size={13} aria-hidden="true" />
              <span>重置</span>
            </button>
          </div>
        </div>
      )}

      {/* Submission Result Banner */}
      {lastSubmission && bankTab !== 'browse' && (
        <section className="role-card role-card--answer submission-banner" aria-label="本轮交卷成绩单">
          <div className="submission-banner__top">
            <div className="submission-banner__title">
              <Award size={18} aria-hidden="true" />
              <strong>
                {lastSubmission.paperCode} {lastSubmission.paperTitle} | 第 {lastSubmission.round ?? 1} 轮成绩单
              </strong>
            </div>
            <div className="badge-row">
              <span
                className={
                  lastSubmission.accuracyPct >= 85
                    ? 'badge badge--success num'
                    : lastSubmission.accuracyPct >= 60
                      ? 'badge badge--accent num'
                      : 'badge badge--error num'
                }
              >
                正确率 {lastSubmission.accuracyPct}% | 客观 {lastSubmission.objectiveCorrect}/
                {lastSubmission.objectiveTotal}
                {lastSubmission.openRated > 0
                  ? ` | 解答掌握 ${lastSubmission.openMastered}/${lastSubmission.openRated}`
                  : ''}
              </span>
              {lastSubmissionElapsedSec !== null && (
                <span className="badge num">
                  <Clock size={12} aria-hidden="true" />
                  用时 {formatCountdown(lastSubmissionElapsedSec)}
                </span>
              )}
            </div>
          </div>
          <div className="btn-group">
            <button
              type="button"
              className="btn btn--primary btn--sm"
              onClick={() =>
                handleStartNewRound(
                  activeDeckInfo.deckId,
                  activeQuestions.map((q) => q.id),
                )
              }
            >
              <Play size={14} aria-hidden="true" />
              <span>开第 {currentRound + 1} 轮再刷一遍</span>
            </button>
            {lastSubmission.wrongQuestionIds.length > 0 && (
              <button
                type="button"
                className="btn btn--secondary btn--sm"
                onClick={() =>
                  handleDrillWrongIds(
                    lastSubmission.wrongQuestionIds,
                    `消灭错题 ${lastSubmission.wrongQuestionIds.length} 题`,
                  )
                }
              >
                重刷 {lastSubmission.wrongQuestionIds.length} 道错题
              </button>
            )}
          </div>
        </section>
      )}

      {/* Wrong-Book / SRS Unlocked Redo Control Bar */}
      {isReviewRedoTab && activeQuestions.length > 0 && (
        <div className="reinforce-banner wrong-redo-banner" role="region" aria-label="错题重做控制栏">
          <div className="reinforce-banner__main">
            <RotateCcw size={16} aria-hidden="true" />
            <span>
              <strong>错题重做模式已解锁：</strong>
              所有选项已自动解锁并重新乱序，直接点击即可作答。已重做{' '}
              <strong className="num">
                {Object.keys(tabRedoAnswered).length}/{activeQuestions.length}
              </strong>{' '}
              题，答对后离开当前页面自动移出待复习队列。
            </span>
          </div>
          <button
            type="button"
            className="btn btn--primary btn--xs"
            onClick={() => {
              setTabRedoAnswered({});
              setRetainedReviewIds([]);
              setShowAnswerMap({});
              setReviewRedoRoundNonce((n) => n + 1);
              setCurIndex(0);
              showToast('已重置重做队列并重新乱序选项');
            }}
          >
            重新乱序再刷一轮
          </button>
        </div>
      )}

      {/* Interactive Single-Question Workbench + Sticky Right Answer Sheet Rail */}
      {bankTab !== 'browse' && (
        <>
          {activeQuestions.length === 0 ? (
            <EmptyState
              icon={bankTab === 'wrong' ? <CheckCircle2 size={24} /> : <Layers size={24} />}
              title={
                typeFilter !== 'ALL' || sectionFilter !== 'ALL'
                  ? '当前筛选条件下暂无题目'
                  : bankTab === 'custom'
                    ? '还未生成自由组卷冲刺卷'
                    : bankTab === 'srs'
                      ? '今日待复习 SRS 题目已全部清空'
                      : bankTab === 'wrong'
                        ? '错题本目前为空'
                        : bankTab === 'bookmark'
                          ? '收藏夹暂无题目'
                          : '暂无可展示题目'
              }
              description={
                typeFilter !== 'ALL' || sectionFilter !== 'ALL'
                  ? '切回全部题型与全部维度即可查看完整题目队列。'
                  : bankTab === 'custom'
                    ? '勾选专题、板块与题量后，点击右上角按钮一键抽取冲刺卷。'
                    : bankTab === 'srs'
                      ? srsScheduledCount > 0
                        ? `当前有 ${srsScheduledCount} 道题目已按间隔曲线排期，到期后自动提示。`
                        : '作答错题或自评为模糊的题目会自动进入间隔复习队列。'
                      : '切回按论文刷题即可开始逐题研读与自测。'
              }
              action={
                typeFilter !== 'ALL' || sectionFilter !== 'ALL' ? (
                  <button
                    type="button"
                    className="btn btn--primary btn--sm"
                    onClick={() => {
                      setTypeFilter('ALL');
                      setSectionFilter('ALL');
                      setCurIndex(0);
                    }}
                  >
                    恢复全部题型与维度
                  </button>
                ) : bankTab === 'custom' ? (
                  <button
                    type="button"
                    className="btn btn--primary btn--sm"
                    onClick={handleGenerateCustomQuiz}
                  >
                    <Shuffle size={14} aria-hidden="true" />
                    <span>快速生成 20 题全库随机冲刺卷</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn btn--secondary btn--sm"
                    onClick={() => {
                      setBankTab('paper');
                      setTypeFilter('ALL');
                      setSectionFilter('ALL');
                    }}
                  >
                    返回按论文刷题
                  </button>
                )
              }
            />
          ) : (
            <div className="quiz-layout">
              {currentQ && (
                <section className="quiz-main" aria-label="当前刷题作答区">
                  {/* Question Meta Header */}
                  <header className="quiz-card-head">
                    <div className="badge-row">
                      {browseReturnActive && bankTab === 'custom' && (
                        <button
                          type="button"
                          className="btn btn--secondary btn--xs"
                          onClick={() => {
                            setBrowseReturnActive(false);
                            setBankTab('browse');
                          }}
                        >
                          <ArrowLeft size={13} aria-hidden="true" />
                          <span>返回全库检索</span>
                        </button>
                      )}
                      <span className="badge badge--ink mono">{currentQ.id}</span>
                      <span className="badge badge--accent">{currentQ.paperCode}</span>
                      <span className="badge num">第 {currentRound} 轮</span>
                      <span className="badge">{currentQ.type}</span>
                      {currentQ.answerKeys.length > 1 && <span className="badge badge--warning">多选</span>}
                      <span className="badge badge--textbook">{currentQ.sectionTag}</span>
                      <span
                        className={
                          currentQ.difficulty === '困难'
                            ? 'badge badge--error'
                            : currentQ.difficulty === '进阶'
                              ? 'badge badge--warning'
                              : 'badge'
                        }
                      >
                        {currentQ.difficulty}
                      </span>
                      {currentQ.proofNode && <span className="badge">{currentQ.proofNode}</span>}
                      {formatSrsStatus(practice.srsNextDue[currentQ.id], nowTs) && (
                        <span className="badge badge--warning num">
                          <Clock size={11} aria-hidden="true" />
                          {formatSrsStatus(practice.srsNextDue[currentQ.id], nowTs)}
                        </span>
                      )}
                    </div>

                    <div className="btn-group">
                      <button
                        type="button"
                        className={
                          copiedShotId === currentQ.id
                            ? 'btn btn--success btn--xs'
                            : 'btn btn--secondary btn--xs'
                        }
                        disabled={Boolean(capturingShotId)}
                        title="把当前题目、选项与我的作答生成图片并写入剪贴板，不含答案解析，可直接粘贴"
                        onClick={() => {
                          const displayedOpts: DisplayedOptionItem[] = currentShuffled
                            ? currentShuffled.entries.map((e) => ({
                                displayKey: e.displayKey,
                                originalKey: e.originalKey,
                                text: e.item.text,
                              }))
                            : buildDisplayedOptionsFallback(currentQ.options);
                          const pickedOrigKeys =
                            isFreshRedoSlot && Boolean(practice.submittedKeys[currentQ.id])
                              ? []
                              : practice.selectedOptions[currentQ.id] ?? [];
                          const draft = practice.selfDrafts[currentQ.id] ?? '';
                          const rating = isFreshRedoSlot ? undefined : practice.selfRatings[currentQ.id];
                          const blanks =
                            isFreshRedoSlot && Boolean(practice.submittedKeys[currentQ.id])
                              ? {}
                              : practice.blankAnswers[currentQ.id] ?? {};
                          void handleCaptureQuestionShot(
                            currentQ,
                            displayedOpts,
                            pickedOrigKeys,
                            draft,
                            rating,
                            blanks,
                          );
                        }}
                      >
                        {capturingShotId === currentQ.id ? (
                          <Loader2 size={13} className="spin" aria-hidden="true" />
                        ) : copiedShotId === currentQ.id ? (
                          <Check size={13} aria-hidden="true" />
                        ) : (
                          <Camera size={13} aria-hidden="true" />
                        )}
                        <span>
                          {capturingShotId === currentQ.id
                            ? '正在截图…'
                            : copiedShotId === currentQ.id
                              ? '已复制图片'
                              : '截图复制'}
                        </span>
                      </button>
                      <button
                        type="button"
                        className={
                          practice.bookmarkedKeys[currentQ.id]
                            ? 'icon-btn icon-btn--active'
                            : 'icon-btn'
                        }
                        aria-pressed={Boolean(practice.bookmarkedKeys[currentQ.id])}
                        aria-label={practice.bookmarkedKeys[currentQ.id] ? '取消收藏该题' : '收藏该题'}
                        title={practice.bookmarkedKeys[currentQ.id] ? '已收藏，点击取消' : '收藏该题'}
                        onClick={() =>
                          onChangePractice((prev) => ({
                            ...prev,
                            bookmarkedKeys: {
                              ...prev.bookmarkedKeys,
                              [currentQ.id]: !prev.bookmarkedKeys[currentQ.id],
                            },
                          }))
                        }
                      >
                        <Star
                          size={17}
                          fill={practice.bookmarkedKeys[currentQ.id] ? 'currentColor' : 'none'}
                          aria-hidden="true"
                        />
                      </button>
                      <button
                        type="button"
                        className="icon-btn"
                        aria-label="重做该题并重新乱序选项"
                        title="重做该题并重新乱序选项"
                        onClick={handleResetCurrentQuestion}
                      >
                        <RotateCcw size={16} aria-hidden="true" />
                      </button>
                    </div>
                  </header>

                  {/* Original Question Card */}
                  <div className="role-card role-card--question">
                    <div className="role-card__meta">
                      <div className="badge-row">
                        <span className="badge badge--ink num">
                          原题 | 第 {safeIndex + 1} / {activeQuestions.length} 题
                        </span>
                        {currentShuffled && (
                          <span className="badge">
                            <Shuffle size={12} aria-hidden="true" />
                            {currentShuffled.isShuffled ? '选项已自动乱序' : '原题选项顺序'}
                          </span>
                        )}
                      </div>
                      <span className="kbd-tip">快捷键：A-D 或 1-4 作答 | 左右方向键切题</span>
                    </div>
                    <h3 className="quiz-stem-title">
                      <RichMathMarkdown content={currentQ.title} inline />
                    </h3>
                    <RichMathMarkdown content={currentQ.stemMarkdown} />
                    {currentQ.figureMedia && (
                      <QuestionFigureCard
                        questionId={currentQ.id}
                        figure={currentQ.figureMedia}
                        onOpenZoom={(docId, page, caption) =>
                          onOpenDrawer({
                            docId,
                            page,
                            initialMode: 'full',
                            role: '初稿主论文',
                            whyRelevant: caption,
                          })
                        }
                      />
                    )}
                  </div>

                  {/* Selectable Option Cards */}
                  {currentQ.options.length > 0 && currentShuffled && (() => {
                    const isMulti = currentQ.answerKeys.length > 1;
                    const sel =
                      isFreshRedoSlot && Boolean(practice.submittedKeys[currentQ.id])
                        ? []
                        : practice.selectedOptions[currentQ.id] ?? [];
                    const submitted = isFreshRedoSlot ? false : Boolean(practice.submittedKeys[currentQ.id]);
                    const gradeNow = isFreshRedoSlot ? 'ungraded' : getGradeResult(currentQ, practice);
                    const showGraded = submitted || Boolean(showAnswerMap[currentQ.id]);
                    const selDisplayLabels = sel
                      .map((k) => currentShuffled.origToDisplay[k] ?? k)
                      .sort();
                    const answerDisplayLabels = currentQ.answerKeys
                      .map((k) => currentShuffled.origToDisplay[k] ?? k)
                      .sort();

                    return (
                      <div className="option-list" role="group" aria-label="题目选项">
                        {currentShuffled.entries.map(({ item: opt, originalKey, displayKey }) => {
                          const picked = sel.includes(originalKey);
                          const isKey = currentQ.answerKeys.includes(originalKey);
                          let cls = 'option-card';
                          if (submitted) cls += ' option-card--locked';
                          if (showGraded && isKey) cls += ' option-card--correct';
                          else if (showGraded && picked && !isKey) cls += ' option-card--wrong';
                          else if (picked) cls += ' option-card--selected';

                          return (
                            <button
                              key={`${originalKey}-${displayKey}`}
                              type="button"
                              className={cls}
                              disabled={submitted}
                              aria-pressed={picked}
                              onClick={() => handlePickOption(originalKey)}
                            >
                              <span className="option-card__bubble">{displayKey}</span>
                              <span className="option-card__text">
                                <RichMathMarkdown content={opt.text} inline />
                              </span>
                              {showGraded && isKey && (
                                <span className="option-card__status option-card__status--ok">
                                  <CheckCircle2 size={18} aria-hidden="true" />
                                  <span className="visually-hidden">正确答案</span>
                                </span>
                              )}
                              {showGraded && picked && !isKey && (
                                <span className="option-card__status option-card__status--err">
                                  <XCircle size={18} aria-hidden="true" />
                                  <span className="visually-hidden">错误选项</span>
                                </span>
                              )}
                            </button>
                          );
                        })}

                        {submitted && (
                          <div className="option-lock-bar" role="status">
                            <span
                              className={
                                gradeNow === 'correct'
                                  ? 'badge badge--success'
                                  : gradeNow === 'wrong'
                                    ? 'badge badge--error'
                                    : 'badge'
                              }
                            >
                              {gradeNow === 'correct'
                                ? isReviewRedoTab
                                  ? `错题重做答对，已选 ${selDisplayLabels.join('')}`
                                  : `已判对并锁定，所选为 ${selDisplayLabels.join('')}`
                                : gradeNow === 'wrong'
                                  ? `已判错并锁定，所选 ${selDisplayLabels.join('')}，正确答案为 ${answerDisplayLabels.join('')}，已加入错题本`
                                  : '已提交并锁定'}
                            </span>
                            <button
                              type="button"
                              className="btn btn--ghost btn--xs"
                              onClick={handleResetCurrentQuestion}
                            >
                              <RotateCcw size={13} aria-hidden="true" />
                              <span>重做该题并重新乱序</span>
                            </button>
                          </div>
                        )}

                        {isMulti && !submitted && (quizRuleMode === 'instant' || isReviewRedoTab) && (
                          <button
                            type="button"
                            className="btn btn--primary btn--sm"
                            style={{ alignSelf: 'flex-start' }}
                            disabled={sel.length === 0}
                            onClick={handleSubmitMulti}
                          >
                            提交多选答案 | 已选：{selDisplayLabels.join('') || '无'}
                          </button>
                        )}
                      </div>
                    );
                  })()}

                  {/* Interactive Code Fill-in-the-Blank Card */}
                  {isCodeBlankQuestion(currentQ) && currentQ.codeBlank && (
                    <CodeBlankCard
                      questionId={currentQ.id}
                      exercise={currentQ.codeBlank}
                      inputs={
                        isFreshRedoSlot && Boolean(practice.submittedKeys[currentQ.id])
                          ? {}
                          : practice.blankAnswers[currentQ.id] ?? {}
                      }
                      submitted={isFreshRedoSlot ? false : Boolean(practice.submittedKeys[currentQ.id])}
                      showAnswers={Boolean(showAnswerMap[currentQ.id])}
                      isReviewRedo={isReviewRedoTab}
                      onChangeBlank={handleChangeBlank}
                      onSubmitBlanks={handleSubmitBlanks}
                      onResetBlanks={handleResetCurrentQuestion}
                      onPeekAnswers={() =>
                        setShowAnswerMap((m) => ({ ...m, [currentQ.id]: !m[currentQ.id] }))
                      }
                      onOpenCodeFile={onOpenCodeFile}
                    />
                  )}

                  {/* Subjective / Derivation Proof Area */}
                  {!isObjectiveGradable(currentQ) && (() => {
                    const subjRating = isFreshRedoSlot ? undefined : practice.selfRatings[currentQ.id];
                    const subjDraft = practice.selfDrafts[currentQ.id] ?? '';
                    const subjShowAns = Boolean(showAnswerMap[currentQ.id]);
                    const subjDone =
                      !isFreshRedoSlot &&
                      (Boolean(subjRating) ||
                        Boolean(practice.doneKeys[currentQ.id]) ||
                        Boolean(practice.submittedKeys[currentQ.id]) ||
                        subjDraft.trim().length > 0 ||
                        subjShowAns);

                    return (
                      <div className="practice-draft-wrap">
                        <div className="practice-draft-head">
                          <span className="section-hint">
                            {isFreshRedoSlot
                              ? '错题重做草稿区：回忆推导步骤后点击下方自评掌握度'
                              : '推导与解答草稿区：输入内容即在右侧答题卡标注为「✎ 已作答」'}
                          </span>
                          {subjRating === 'mastered' ? (
                            <span className="badge badge--success">✓ 已掌握 | 答题卡已标绿</span>
                          ) : subjRating === 'fuzzy' ? (
                            <span className="badge badge--warning">~ 有点模糊 | 答题卡已标黄</span>
                          ) : subjRating === 'missed' ? (
                            <span className="badge badge--error">✕ 不会 | 已标红并加入错题本</span>
                          ) : subjDone ? (
                            <span className="badge badge--accent">✎ 已作答 | 可点击下方自评</span>
                          ) : null}
                        </div>
                        <textarea
                          className="textarea"
                          rows={4}
                          placeholder="写下你的证明思路、关键引理条件或公式推导步骤，随后点击「查看标准答案与解析」自评掌握度…"
                          value={subjDraft}
                          onChange={(e) => {
                            const val = e.target.value;
                            onChangePractice((prev) => ({
                              ...prev,
                              selfDrafts: { ...prev.selfDrafts, [currentQ.id]: val },
                              doneKeys: val.trim() ? { ...prev.doneKeys, [currentQ.id]: true } : prev.doneKeys,
                            }));
                          }}
                        />
                        <div className="practice-draft-actions">
                          <button
                            type="button"
                            className="btn btn--primary btn--sm"
                            onClick={() => {
                              const willOpen = !subjShowAns;
                              setShowAnswerMap((m) => ({ ...m, [currentQ.id]: willOpen }));
                              if (willOpen) handleMarkSubjectiveDone(currentQ.id);
                            }}
                          >
                            <Eye size={14} aria-hidden="true" />
                            <span>{subjShowAns ? '隐藏标准答案与解析' : '查看标准答案与解析'}</span>
                          </button>
                          <div className="btn-group">
                            {(['mastered', 'fuzzy', 'missed'] as SelfRating[]).map((r) => (
                              <button
                                key={r}
                                type="button"
                                className={subjRating === r ? 'chip chip--active chip--sm' : 'chip chip--sm'}
                                onClick={() => handleRateSubjective(r)}
                              >
                                {RATING_LABELS[r]}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>
                    );
                  })()}

                  {/* Peek Answer Ghost Button for MCQ */}
                  {currentQ.options.length > 0 &&
                    !(!isFreshRedoSlot && practice.submittedKeys[currentQ.id]) &&
                    !showAnswerMap[currentQ.id] && (
                      <div>
                        <button
                          type="button"
                          className="btn btn--ghost btn--sm"
                          onClick={() => setShowAnswerMap((m) => ({ ...m, [currentQ.id]: true }))}
                        >
                          <Eye size={14} aria-hidden="true" />
                          <span>提前查看解析</span>
                        </button>
                      </div>
                    )}

                  {/* Revealed Answer & Explanation */}
                  {(Boolean(showAnswerMap[currentQ.id]) ||
                    (!isFreshRedoSlot &&
                      isObjectiveGradable(currentQ) &&
                      Boolean(practice.submittedKeys[currentQ.id]))) && (() => {
                    const displayedAnswerMarkdown = currentShuffled?.isShuffled
                      ? remapShuffledAnswerMarkdown(currentQ.answerMarkdown, currentShuffled.origToDisplay)
                      : currentQ.answerMarkdown;
                    const noteOpen = Boolean(showNoteMap[currentQ.id]);
                    const selfNote = practice.selfNotes[currentQ.id] ?? '';
                    return (
                      <div className="revealed-answer-bundle">
                        <div className="role-card role-card--guide">
                          <div className="role-card__meta">
                            <span className="badge badge--success">标准答案与辅导解析</span>
                            <div className="btn-group">
                              {currentShuffled?.isShuffled && currentQ.answerKeys.length > 0 && (
                                <span className="badge badge--success num">
                                  对应正确选项：
                                  {currentQ.answerKeys
                                    .map((k) => currentShuffled.origToDisplay[k] ?? k)
                                    .sort()
                                    .join('')}{' '}
                                  | 原题 {currentQ.answerKeys.join('')}
                                </span>
                              )}
                              <button
                                type="button"
                                className="btn btn--ghost btn--xs"
                                onClick={() =>
                                  setShowNoteMap((m) => ({ ...m, [currentQ.id]: !m[currentQ.id] }))
                                }
                              >
                                {noteOpen ? '收起研读笔记' : selfNote.trim() ? '查看研读笔记' : '添加研读笔记'}
                              </button>
                            </div>
                          </div>
                          <RichMathMarkdown content={displayedAnswerMarkdown} />
                          {noteOpen && (
                            <textarea
                              className="textarea"
                              rows={2}
                              placeholder="记录该题的证明漏洞、与初稿的联系或待补充推导…"
                              value={selfNote}
                              onChange={(e) => {
                                const val = e.target.value;
                                onChangePractice((prev) => ({
                                  ...prev,
                                  selfNotes: { ...prev.selfNotes, [currentQ.id]: val },
                                }));
                              }}
                            />
                          )}
                        </div>
                      </div>
                    );
                  })()}

                  {/* Inline Highlighted Original PDF Screenshot & Code Provenance Archival Card */}
                  {(currentQ.provenance.length > 0 || Boolean(currentQ.codeProvenance)) &&
                    (alwaysShowEvidence ||
                      Boolean(showAnswerMap[currentQ.id]) ||
                      (!isFreshRedoSlot &&
                        isObjectiveGradable(currentQ) &&
                        Boolean(practice.submittedKeys[currentQ.id]))) && (
                      <QuestionEvidenceBlock
                        questionId={currentQ.id}
                        provenance={currentQ.provenance}
                        codeProvenance={currentQ.codeProvenance}
                        onOpenProvenance={handleOpenAnchor}
                        onOpenCodeFile={onOpenCodeFile}
                        onCopyTutorPrompt={() => void handleCopyTutorPrompt()}
                        onNextQuestion={
                          safeIndex < activeQuestions.length - 1
                            ? () => setCurIndex((i) => Math.min(activeQuestions.length - 1, i + 1))
                            : undefined
                        }
                      />
                    )}

                  {(currentQ.provenance.length > 0 || Boolean(currentQ.codeProvenance)) &&
                    !alwaysShowEvidence &&
                    !showAnswerMap[currentQ.id] &&
                    !(!isFreshRedoSlot &&
                      isObjectiveGradable(currentQ) &&
                      Boolean(practice.submittedKeys[currentQ.id])) && (
                      <div className="evidence-collapsed">
                        <span>
                          原文高亮截图已折叠，包含 {currentQ.provenance.length} 处原页高亮定位，交卷或开启「原文截图常驻」即可显示。
                        </span>
                        <button
                          type="button"
                          className="btn btn--secondary btn--xs"
                          onClick={() => handleTogglePinEvidence(true)}
                        >
                          立即显示原文高亮截图
                        </button>
                      </div>
                    )}

                  {/* Per-Question Attempt History (Default Collapsed Anti-Spoiler) */}
                  {(practice.attemptHistory[currentQ.id]?.length ?? 0) > 0 && (() => {
                    const hist = practice.attemptHistory[currentQ.id];
                    const isOpen = historyExpandedId === currentQ.id;
                    return (
                      <div className="history-box">
                        <button
                          type="button"
                          className="history-spoiler-btn"
                          aria-expanded={isOpen}
                          onClick={() => setHistoryExpandedId(isOpen ? null : currentQ.id)}
                        >
                          <span className="history-spoiler-btn__left num">
                            <History size={13} aria-hidden="true" />
                            <span>
                              历史作答 {hist.length} 次 | {isOpen ? '点击收起' : '默认折叠防剧透'}
                            </span>
                          </span>
                          {isOpen ? (
                            <ChevronUp size={14} aria-hidden="true" />
                          ) : (
                            <ChevronDown size={14} aria-hidden="true" />
                          )}
                        </button>
                        {isOpen && (
                          <ul className="attempt-list">
                            {hist.slice(0, 6).map((h, i) => (
                              <li key={i} className="attempt-list__row">
                                <span className="attempt-list__time num">{formatTime(h.ts)}</span>
                                <span className="badge badge--xs num">第 {h.round ?? 1} 轮</span>
                                {h.selected && (
                                  <span
                                    className={
                                      h.isCorrect
                                        ? 'badge badge--xs badge--success'
                                        : 'badge badge--xs badge--error'
                                    }
                                  >
                                    {currentShuffled?.isShuffled ? '原题选' : '选'} {h.selected.join('')} |{' '}
                                    {h.isCorrect ? '✓' : '✕'}
                                  </span>
                                )}
                                {h.blankScore && (
                                  <span
                                    className={
                                      h.isCorrect
                                        ? 'badge badge--xs badge--success'
                                        : 'badge badge--xs badge--error'
                                    }
                                  >
                                    填空 {h.blankScore.correct}/{h.blankScore.total} | {h.isCorrect ? '✓' : '✕'}
                                  </span>
                                )}
                                {h.selfRating && (
                                  <span className="badge badge--xs">{RATING_LABELS[h.selfRating]}</span>
                                )}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    );
                  })()}

                  {/* Desktop Prev / Next Footer */}
                  <footer className="quiz-nav-footer">
                    <button
                      type="button"
                      className="btn btn--secondary"
                      disabled={safeIndex <= 0}
                      onClick={() => setCurIndex((i) => Math.max(0, i - 1))}
                    >
                      <ArrowLeft size={15} aria-hidden="true" />
                      <span>上一题</span>
                    </button>
                    <span className="pager-count num">
                      {safeIndex + 1} / {activeQuestions.length}
                    </span>
                    <button
                      type="button"
                      className="btn btn--primary"
                      disabled={safeIndex >= activeQuestions.length - 1}
                      onClick={() => setCurIndex((i) => Math.min(activeQuestions.length - 1, i + 1))}
                    >
                      <span>下一题</span>
                      <ArrowRight size={15} aria-hidden="true" />
                    </button>
                  </footer>
                </section>
              )}

              {/* Desktop Sticky Right Rail: 答题卡 */}
              <aside className="quiz-rail desktop-only-rail" aria-label="题号答题卡">
                {renderAnswerSheet()}
              </aside>

              {/* Mobile Sticky Bottom Bar + Slide-Up Answer Sheet */}
              <div className="mobile-quiz-bar">
                <button
                  type="button"
                  className="btn btn--secondary btn--sm"
                  disabled={safeIndex <= 0}
                  onClick={() => setCurIndex((i) => Math.max(0, i - 1))}
                >
                  <ArrowLeft size={15} aria-hidden="true" />
                  <span>上一题</span>
                </button>
                <button
                  type="button"
                  className="btn btn--ghost btn--sm"
                  onClick={() => setMobileSheetOpen(true)}
                >
                  <Grid2x2 size={15} aria-hidden="true" />
                  <span className="num">
                    {safeIndex + 1} / {activeQuestions.length} | 答题卡
                  </span>
                </button>
                <button
                  type="button"
                  className="btn btn--primary btn--sm"
                  disabled={safeIndex >= activeQuestions.length - 1}
                  onClick={() => setCurIndex((i) => Math.min(activeQuestions.length - 1, i + 1))}
                >
                  <span>下一题</span>
                  <ArrowRight size={15} aria-hidden="true" />
                </button>
              </div>

              <MobileSheet
                open={mobileSheetOpen}
                title={`答题卡 ${activeQuestions.length} 题`}
                variant="sheet"
                onClose={() => setMobileSheetOpen(false)}
              >
                {renderAnswerSheet(() => setMobileSheetOpen(false))}
              </MobileSheet>
            </div>
          )}
        </>
      )}

      {/* Mode E: Full Bank Search & Browse */}
      {bankTab === 'browse' && (
        <div className="browse-section">
          <div className="toolbar-row">
            <ScrollStrip role="group" ariaLabel="按专题筛选全库题目" className="toolbar-row__strip">
              <button
                type="button"
                className={browseTrack === 'ALL' ? 'chip chip--active' : 'chip'}
                aria-pressed={browseTrack === 'ALL'}
                onClick={() => {
                  setBrowseTrack('ALL');
                  setBrowsePage(1);
                }}
              >
                全部专题
              </button>
              {dataset.summary.tracks.map((tr) => (
                <button
                  key={tr.name}
                  type="button"
                  className={browseTrack === tr.name ? 'chip chip--active' : 'chip'}
                  aria-pressed={browseTrack === tr.name}
                  onClick={() => {
                    setBrowseTrack(tr.name);
                    setBrowsePage(1);
                  }}
                >
                  {tr.name}
                </button>
              ))}
            </ScrollStrip>

            <div className="toolbar-row__right">
              <select
                className="select-input"
                aria-label="按维度筛选"
                value={browseSection}
                onChange={(e) => {
                  setBrowseSection(e.target.value as SectionFilter);
                  setBrowsePage(1);
                }}
              >
                <option value="ALL">全部维度</option>
                {ALL_SECTIONS.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>

              <select
                className="select-input"
                aria-label="按题型筛选"
                value={browseType}
                onChange={(e) => {
                  setBrowseType(e.target.value as TypeFilter);
                  setBrowsePage(1);
                }}
              >
                <option value="ALL">全部题型</option>
                {ALL_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>

              <div className="search-field" style={{ width: '240px' }}>
                <Search size={14} className="search-field__icon" aria-hidden="true" />
                <input
                  type="search"
                  className="search-field__input"
                  placeholder="搜题干、证明、公式或英文原文…"
                  value={browseQuery}
                  onChange={(e) => {
                    setBrowseQuery(e.target.value);
                    setBrowsePage(1);
                  }}
                />
                {browseQuery && (
                  <button
                    type="button"
                    className="icon-btn icon-btn--xs"
                    aria-label="清空搜索"
                    onClick={() => {
                      setBrowseQuery('');
                      setBrowsePage(1);
                    }}
                  >
                    <X size={13} aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="browse-toggle-bar" role="group" aria-label="全库检索状态过滤">
            <button
              type="button"
              className={browseOnlyWrong ? 'chip chip--active chip--sm' : 'chip chip--sm'}
              aria-pressed={browseOnlyWrong}
              onClick={() => {
                setBrowseOnlyWrong((v) => !v);
                setBrowsePage(1);
              }}
            >
              <span>仅错题</span>
              <span className="chip__count num">{browseFilterCounts.wrong}</span>
            </button>
            <button
              type="button"
              className={browseOnlyBookmarked ? 'chip chip--active chip--sm' : 'chip chip--sm'}
              aria-pressed={browseOnlyBookmarked}
              onClick={() => {
                setBrowseOnlyBookmarked((v) => !v);
                setBrowsePage(1);
              }}
            >
              <span>仅收藏</span>
              <span className="chip__count num">{browseFilterCounts.bookmarked}</span>
            </button>
            <button
              type="button"
              className={browseOnlyUndone ? 'chip chip--active chip--sm' : 'chip chip--sm'}
              aria-pressed={browseOnlyUndone}
              onClick={() => {
                setBrowseOnlyUndone((v) => !v);
                setBrowsePage(1);
              }}
            >
              <span>仅未做</span>
              <span className="chip__count num">{browseFilterCounts.undone}</span>
            </button>
            {(browseOnlyWrong || browseOnlyBookmarked || browseOnlyUndone) && (
              <button
                type="button"
                className="btn btn--ghost btn--xs"
                onClick={() => {
                  setBrowseOnlyWrong(false);
                  setBrowseOnlyBookmarked(false);
                  setBrowseOnlyUndone(false);
                  setBrowsePage(1);
                }}
              >
                清空状态筛选
              </button>
            )}
          </div>

          <div className="results-summary-bar">
            <span className="badge num">
              <List size={13} aria-hidden="true" />
              匹配 {browseList.length} 题 | 第 {browsePage} / {Math.max(1, Math.ceil(browseList.length / 15))} 页
            </span>
            <div className="btn-group">
              <button
                type="button"
                className="btn btn--secondary btn--sm"
                disabled={browsePage <= 1}
                onClick={() => setBrowsePage((p) => p - 1)}
              >
                上一页
              </button>
              <button
                type="button"
                className="btn btn--secondary btn--sm"
                disabled={browsePage >= Math.ceil(browseList.length / 15)}
                onClick={() => setBrowsePage((p) => p + 1)}
              >
                下一页
              </button>
            </div>
          </div>

          {browseList.length === 0 ? (
            <EmptyState
              icon={<Bookmark size={22} />}
              title="没有找到匹配的题目"
              description="尝试清空搜索关键词或放宽专题、维度与题型条件。"
              action={
                <button
                  type="button"
                  className="btn btn--secondary btn--sm"
                  onClick={() => {
                    setBrowseTrack('ALL');
                    setBrowseSection('ALL');
                    setBrowseType('ALL');
                    setBrowseQuery('');
                    setBrowseOnlyWrong(false);
                    setBrowseOnlyBookmarked(false);
                    setBrowseOnlyUndone(false);
                    setBrowsePage(1);
                  }}
                >
                  清空全部筛选
                </button>
              }
            />
          ) : (
            <div className="result-stack">
              {browsePageItems.map((q) => {
                const evOpen = Boolean(browseEvidenceOpen[q.id]);
                return (
                  <article key={q.id} className="result-card">
                    <div className="browse-card-head">
                      <div className="badge-row">
                        <span className="badge badge--ink mono">{q.id}</span>
                        <span className="badge badge--accent">{q.paperCode}</span>
                        <span className="badge">{q.type}</span>
                        <span className="badge badge--textbook">{q.sectionTag}</span>
                        <span className="badge">{q.proofNode}</span>
                      </div>
                      <div className="btn-group">
                        <button
                          type="button"
                          className={
                            copiedShotId === q.id
                              ? 'btn btn--success btn--xs'
                              : 'btn btn--secondary btn--xs'
                          }
                          disabled={Boolean(capturingShotId)}
                          title="把该题题干、选项与我的作答截图复制到剪贴板，不含解析"
                          onClick={() =>
                            void handleCaptureQuestionShot(
                              q,
                              buildDisplayedOptionsFallback(q.options),
                              practice.selectedOptions[q.id] ?? [],
                              practice.selfDrafts[q.id] ?? '',
                              practice.selfRatings[q.id],
                              practice.blankAnswers[q.id] ?? {},
                            )
                          }
                        >
                          {capturingShotId === q.id ? (
                            <Loader2 size={12} className="spin" aria-hidden="true" />
                          ) : copiedShotId === q.id ? (
                            <Check size={12} aria-hidden="true" />
                          ) : (
                            <Camera size={12} aria-hidden="true" />
                          )}
                          <span>
                            {capturingShotId === q.id
                              ? '截图中…'
                              : copiedShotId === q.id
                                ? '已复制图片'
                                : '截图复制'}
                          </span>
                        </button>
                        <button
                          type="button"
                          className="btn btn--secondary btn--xs"
                          onClick={() =>
                            setBrowseEvidenceOpen((prev) => ({ ...prev, [q.id]: !prev[q.id] }))
                          }
                        >
                          <Eye size={12} aria-hidden="true" />
                          <span>{evOpen ? '收起原文截图' : `原文高亮截图 ${q.provenance.length}`}</span>
                        </button>
                        <button
                          type="button"
                          className="btn btn--primary btn--xs"
                          onClick={() => {
                            const nextSid = customSessionId + 1;
                            setCustomSessionId(nextSid);
                            setCustomSessionIds([q.id]);
                            setCustomSessionTitle(`单题精练 ${q.id}`);
                            setTypeFilter('ALL');
                            setSectionFilter('ALL');
                            setBrowseReturnActive(true);
                            setBankTab('custom');
                            setCurIndex(0);
                            setLastSubmission(null);
                          }}
                        >
                          <Play size={12} aria-hidden="true" />
                          <span>单题精练</span>
                        </button>
                      </div>
                    </div>

                    <h4 className="result-card__title">
                      <RichMathMarkdown content={q.title} inline />
                    </h4>
                    <RichMathMarkdown content={q.stemMarkdown} />

                    {q.options.length > 0 && (
                      <div className="browse-opts">
                        {q.options.map((o) => (
                          <span key={o.key} className="browse-opt-pill">
                            <strong className="mono">{o.key}. </strong>
                            <RichMathMarkdown content={o.text} inline />
                          </span>
                        ))}
                      </div>
                    )}

                    {evOpen && (q.provenance.length > 0 || Boolean(q.codeProvenance)) && (
                      <QuestionEvidenceBlock
                        questionId={q.id}
                        provenance={q.provenance}
                        codeProvenance={q.codeProvenance}
                        onOpenProvenance={handleOpenAnchor}
                        onOpenCodeFile={onOpenCodeFile}
                      />
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
