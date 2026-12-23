export type QuestionType =
  | '单选题'
  | '多选题'
  | '代码填空题'
  | '推导证明题'
  | '综合解答题';

export type SectionTag =
  | '引言与动机'
  | '系统建模与假设'
  | '核心方法与算法'
  | '定理与严格证明'
  | '仿真与对比实验'
  | '图表曲线精解'
  | '仿真与绘图代码'
  | '结论局限与延伸';

export type ProvenanceRole = '初稿主论文' | '核心参考文献';

export type NormRect = [number, number, number, number];

export interface ProvenanceAnchor {
  docId: string;
  docTitle: string;
  docFullTitle: string;
  role: ProvenanceRole;
  page: number;
  totalPages: number;
  section: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  highlights: NormRect[];
  highlightPhrase: string;
  whyRelevant: string;
  quote: string;
  matchMethod?: string;
}

export interface FigureMedia {
  docId: string;
  page: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  figureLabel: string;
  caption: string;
}

export interface CodeBlankSlot {
  id: string;
  label: string;
  answer: string;
  acceptedAnswers?: string[];
  hint?: string;
  explain: string;
}

export interface CodeBlankSegment {
  code?: string;
  blank?: CodeBlankSlot;
}

export interface CodeBlankExercise {
  language: 'matlab' | 'r';
  filePath: string;
  lineRange: string;
  caption: string;
  segments: CodeBlankSegment[];
}

export interface CodeProvenance {
  filePath: string;
  language: 'matlab' | 'r';
  lineStart: number;
  lineEnd: number;
  snippet: string;
  whyRelevant: string;
}

export interface QuestionOption {
  key: string;
  text: string;
}

export interface StudyQuestion {
  id: string;
  paperId: number;
  paperCode: string;
  num: number;
  type: QuestionType;
  sectionTag: SectionTag;
  proofNode: string;
  difficulty: '基础' | '进阶' | '困难';
  title: string;
  stemMarkdown: string;
  options: QuestionOption[];
  answerKeys: string[];
  answerMarkdown: string;
  provenance: ProvenanceAnchor[];
  figureMedia?: FigureMedia;
  codeBlank?: CodeBlankExercise;
  codeProvenance?: CodeProvenance;
}

export interface PaperProofNode {
  label: string;
  page: number;
  summary: string;
}

export interface StudyPaper {
  id: number;
  code: string;
  docId: string;
  track: string;
  titleEn: string;
  titleZh: string;
  authors: string;
  venue: string;
  year: number;
  pages: number;
  sizeMb: number;
  subtitle: string;
  coreTakeaway: string;
  proofOutline: PaperProofNode[];
  questionCount: number;
  mcqCount: number;
  blankCount?: number;
  openCount: number;
  sectionCounts: Record<string, number>;
  questionIds: string[];
}

export interface ProofChainNode {
  paperCode: string;
  docId: string;
  label: string;
  page: number;
  summary: string;
  questionIds: string[];
}

export interface ProofChain {
  id: string;
  code: string;
  title: string;
  summary: string;
  nodes: ProofChainNode[];
}

export interface StudyDataset {
  summary: {
    sourceTitle: string;
    totalPapers: number;
    totalPages: number;
    totalQuestions: number;
    typeCounts: Record<string, number>;
    sectionCounts: Record<string, number>;
    totalProvenanceLinks: number;
    highlightedLinks: number;
    uniqueDocsCited: number;
    codeFilesCovered?: number;
    figuresCovered?: number;
    tracks: Array<{ name: string; count: number }>;
  };
  papers: StudyPaper[];
  proofChains: ProofChain[];
  questions: StudyQuestion[];
}

export interface CodeArchiveFile {
  path: string;
  language: 'matlab' | 'r' | 'markdown' | 'csv';
  group: string;
  lines: number;
  bytes: number;
  summary: string;
  content: string;
}

export interface CodeArchiveBundle {
  generatedAt: string;
  totalFiles: number;
  files: CodeArchiveFile[];
}

export type SelfRating = 'mastered' | 'fuzzy' | 'missed';

export interface AttemptRecord {
  ts: number;
  mode: 'instant' | 'exam';
  round?: number;
  selected?: string[];
  blankScore?: { correct: number; total: number };
  isCorrect?: boolean;
  selfRating?: SelfRating;
}

export interface PaperSubmission {
  id: string;
  paperId: number;
  paperCode: string;
  paperTitle: string;
  round?: number;
  ts: number;
  totalQuestions?: number;
  objectiveCorrect: number;
  objectiveTotal: number;
  openMastered: number;
  openRated: number;
  accuracyPct: number;
  wrongQuestionIds: string[];
}

export interface ResumeQuizState {
  paperId: number;
  paperCode: string;
  paperTitle: string;
  questionIdx: number;
  updatedAt: number;
}

export interface PracticeState {
  doneKeys: Record<string, boolean>;
  bookmarkedKeys: Record<string, boolean>;
  selectedOptions: Record<string, string[]>;
  blankAnswers: Record<string, Record<string, string>>;
  submittedKeys: Record<string, boolean>;
  selfNotes: Record<string, string>;
  selfDrafts: Record<string, string>;
  selfRatings: Record<string, SelfRating>;
  srsNextDue: Record<string, number>;
  srsStreak: Record<string, number>;
  paperRounds: Record<number, number>;
  resumeState: ResumeQuizState | null;
  attemptHistory: Record<string, AttemptRecord[]>;
  paperSubmissions: PaperSubmission[];
}

export interface DrawerTarget {
  docId: string;
  page: number;
  x0?: number;
  y0?: number;
  x1?: number;
  y1?: number;
  highlights?: NormRect[];
  initialMode: 'clip' | 'full';
  role?: ProvenanceRole;
  section?: string;
  whyRelevant?: string;
  quote?: string;
  highlightPhrase?: string;
}

export type AppView = 'mockbank' | 'proofmap' | 'library';
