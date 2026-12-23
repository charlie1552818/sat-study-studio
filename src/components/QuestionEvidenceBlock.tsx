import { Fragment, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Check,
  Code2,
  Copy,
  ExternalLink,
  Highlighter,
  Maximize2,
  Scissors,
} from 'lucide-react';
import { PDF_CATALOG_BY_ID } from '../data/pdfCatalog.generated';
import type { CodeProvenance, ProvenanceAnchor } from '../types/study';
import { EncryptedPdfRegionClip } from './EncryptedPdfRegionClip';
import { RichMathMarkdown } from './RichMathMarkdown';

interface QuestionEvidenceBlockProps {
  questionId: string;
  provenance: ProvenanceAnchor[];
  codeProvenance?: CodeProvenance;
  onOpenProvenance: (anchor: ProvenanceAnchor, initialMode: 'clip' | 'full') => void;
  onOpenCodeFile?: (filePath: string) => void;
  onCopyTutorPrompt?: () => void;
  onNextQuestion?: () => void;
}

function renderHighlightedQuote(quote: string, phrase: string) {
  const cleanPhrase = phrase.trim();
  if (!cleanPhrase) return quote;
  const idx = quote.toLowerCase().indexOf(cleanPhrase.toLowerCase());
  if (idx < 0) return quote;
  const before = quote.slice(0, idx);
  const hit = quote.slice(idx, idx + cleanPhrase.length);
  const after = quote.slice(idx + cleanPhrase.length);
  return (
    <Fragment>
      {before}
      <mark className="verbatim-mark">{hit}</mark>
      {after}
    </Fragment>
  );
}

async function copyText(text: string): Promise<void> {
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

export function QuestionEvidenceBlock({
  questionId,
  provenance,
  codeProvenance,
  onOpenProvenance,
  onOpenCodeFile,
  onCopyTutorPrompt,
  onNextQuestion,
}: QuestionEvidenceBlockProps) {
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  const handleCopy = async (idx: number, anchor: ProvenanceAnchor) => {
    const payload = `[${anchor.docTitle}, ${anchor.section}, p.${anchor.page}] "${anchor.quote}"`;
    await copyText(payload);
    setCopiedIdx(idx);
    window.setTimeout(() => setCopiedIdx((cur) => (cur === idx ? null : cur)), 1600);
  };

  const handleCopyCode = async () => {
    if (!codeProvenance) return;
    await copyText(codeProvenance.snippet);
    setCopiedCode(true);
    window.setTimeout(() => setCopiedCode(false), 1600);
  };

  const totalCount = provenance.length + (codeProvenance ? 1 : 0);

  return (
    <section className="optics-prov-box evidence-folio-box" aria-label="原文高亮截图与源码出处佐证">
      <div className="optics-prov-box__head">
        <span className="optics-prov-box__title">
          <Highlighter size={14} aria-hidden="true" />
          <span>{codeProvenance ? '源码逐行出处与论文原页高亮佐证' : '原文高亮截图与逐字引文佐证'}</span>
          <span className="badge badge--textbook num">{totalCount} 处出处定位</span>
        </span>
        <div className="btn-group">
          {onCopyTutorPrompt && (
            <button
              type="button"
              className="btn btn--secondary btn--xs"
              onClick={onCopyTutorPrompt}
              title="复制题干、选项与原文引用的提问词"
            >
              <Copy size={12} aria-hidden="true" />
              <span>复制精讲提问词</span>
            </button>
          )}
          {onNextQuestion && (
            <button
              type="button"
              className="folio-next-btn"
              onClick={onNextQuestion}
              title="跳转到下一题"
            >
              <span>下一题</span>
              <ArrowRight size={13} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      <div className="evidence-list">
        {codeProvenance && (
          <article className="role-card role-card--textbook evidence-folio-card code-prov-card">
            <div className="folio-quote-head">
              <div className="folio-quote-head__left">
                <span className="folio-index-pill">
                  <Code2 size={11} aria-hidden="true" />{' '}
                  {codeProvenance.language === 'r' ? 'R 绘图与汇总源码' : 'MATLAB 仿真源码'}
                </span>
                <span className="folio-page-pill num">
                  L{codeProvenance.lineStart}–L{codeProvenance.lineEnd}
                </span>
                <span className="folio-priority-pill mono">{codeProvenance.filePath}</span>
              </div>

              <div className="btn-group">
                <button
                  type="button"
                  className="folio-copy-btn"
                  onClick={() => void handleCopyCode()}
                >
                  {copiedCode ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
                  <span>{copiedCode ? '已复制代码' : '复制片段'}</span>
                </button>
                {onOpenCodeFile && (
                  <button
                    type="button"
                    className="btn btn--primary btn--xs"
                    onClick={() => onOpenCodeFile(codeProvenance.filePath)}
                  >
                    <ExternalLink size={12} aria-hidden="true" />
                    <span>代码库读全文</span>
                  </button>
                )}
              </div>
            </div>

            <pre className="code-prov-pre">
              <code>{codeProvenance.snippet}</code>
            </pre>

            <div className="margin-note-general">
              <span className="margin-note-general__lbl">代码与公式对应关系：</span>
              <RichMathMarkdown content={codeProvenance.whyRelevant} inline />
            </div>
          </article>
        )}

        {provenance.map((anchor, idx) => {
          const doc = PDF_CATALOG_BY_ID[anchor.docId];
          const isCopied = copiedIdx === idx;
          return (
            <article key={`${questionId}-ev-${idx}`} className="role-card role-card--textbook evidence-folio-card">
              <div className="folio-quote-head">
                <div className="folio-quote-head__left">
                  <span className="folio-index-pill">
                    {anchor.role === '初稿主论文' ? '新版主论文' : '核心参考文献'}
                  </span>
                  <span className="folio-page-pill num">
                    p.{anchor.page} / {anchor.totalPages}
                  </span>
                  <span className="folio-priority-pill">{anchor.docTitle}</span>
                  {anchor.section && <span className="folio-topic-pill">{anchor.section}</span>}
                </div>

                <div className="btn-group">
                  <button
                    type="button"
                    className="folio-copy-btn"
                    onClick={() => void handleCopy(idx, anchor)}
                    title="复制带页码的英文原文引用"
                  >
                    {isCopied ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
                    <span>{isCopied ? '已复制引文' : '复制原文'}</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn--secondary btn--xs"
                    onClick={() => onOpenProvenance(anchor, 'clip')}
                  >
                    <Scissors size={12} aria-hidden="true" />
                    <span>放大截图</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn--primary btn--xs"
                    onClick={() => onOpenProvenance(anchor, 'full')}
                  >
                    <BookOpen size={12} aria-hidden="true" />
                    <span>整页精读</span>
                  </button>
                </div>
              </div>

              <div className="evidence-pair">
                <div className="evidence-shot-col">
                  <div className="evidence-shot-label">
                    <span className="mono">PDF 原页高亮实拍</span>
                    <button
                      type="button"
                      className="evidence-zoom-link"
                      onClick={() => onOpenProvenance(anchor, 'clip')}
                    >
                      <Maximize2 size={11} aria-hidden="true" />
                      <span>点击放大</span>
                    </button>
                  </div>
                  {doc ? (
                    <EncryptedPdfRegionClip
                      pdfUrl={doc.pdfUrl}
                      pageNum={anchor.page}
                      x0={anchor.x0}
                      y0={anchor.y0}
                      x1={anchor.x1}
                      y1={anchor.y1}
                      highlights={anchor.highlights}
                      lazy
                      compact
                      maxCssWidth={560}
                      docTitle={anchor.docTitle}
                      onClickCanvas={() => onOpenProvenance(anchor, 'clip')}
                    />
                  ) : (
                    <div className="clip-loading">
                      <span className="clip-loading__label mono">未找到对应 PDF 索引</span>
                    </div>
                  )}
                </div>

                <div className="evidence-quote-col">
                  <div className="folio-pair__note-head">
                    <span className="folio-pair__note-title">
                      <span className="margin-badge-char" aria-hidden="true">
                        引
                      </span>
                      <span>论文原文逐字摘录</span>
                    </span>
                    <span className="badge badge--xs num">锚点 #{idx + 1}</span>
                  </div>
                  <blockquote className="textbook-quote-body evidence-blockquote">
                    “{renderHighlightedQuote(anchor.quote, anchor.highlightPhrase)}”
                  </blockquote>
                  <div className="margin-note-general">
                    <span className="margin-note-general__lbl">对应解析依据：</span>
                    <RichMathMarkdown content={anchor.whyRelevant} inline />
                  </div>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
