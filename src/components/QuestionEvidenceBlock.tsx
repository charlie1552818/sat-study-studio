import { Fragment, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Check,
  Copy,
  Highlighter,
  Maximize2,
  Scissors,
} from 'lucide-react';
import { PDF_CATALOG_BY_ID } from '../data/pdfCatalog.generated';
import type { ProvenanceAnchor } from '../types/study';
import { EncryptedPdfRegionClip } from './EncryptedPdfRegionClip';
import { RichMathMarkdown } from './RichMathMarkdown';

interface QuestionEvidenceBlockProps {
  questionId: string;
  provenance: ProvenanceAnchor[];
  onOpenProvenance: (anchor: ProvenanceAnchor, initialMode: 'clip' | 'full') => void;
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
  onOpenProvenance,
  onCopyTutorPrompt,
  onNextQuestion,
}: QuestionEvidenceBlockProps) {
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);

  const handleCopy = async (idx: number, anchor: ProvenanceAnchor) => {
    const payload = `[${anchor.docTitle}, ${anchor.section}, p.${anchor.page}] "${anchor.quote}"`;
    await copyText(payload);
    setCopiedIdx(idx);
    window.setTimeout(() => setCopiedIdx((cur) => (cur === idx ? null : cur)), 1600);
  };

  return (
    <section className="optics-prov-box evidence-folio-box" aria-label="原文高亮截图与逐字引文">
      <div className="optics-prov-box__head">
        <span className="optics-prov-box__title">
          <Highlighter size={14} aria-hidden="true" />
          <span>原文高亮截图与逐字引文佐证</span>
          <span className="badge badge--textbook num">{provenance.length} 处原页定位</span>
        </span>
        <div className="btn-group">
          {onCopyTutorPrompt && (
            <button
              type="button"
              className="btn btn--secondary btn--xs"
              onClick={onCopyTutorPrompt}
              title="复制题干、选项与英文原文引用的提问词"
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
        {provenance.map((anchor, idx) => {
          const doc = PDF_CATALOG_BY_ID[anchor.docId];
          const isCopied = copiedIdx === idx;
          return (
            <article key={`${questionId}-ev-${idx}`} className="role-card role-card--textbook evidence-folio-card">
              <div className="folio-quote-head">
                <div className="folio-quote-head__left">
                  <span className="folio-index-pill">
                    {anchor.role === '初稿主论文' ? '初稿主论文' : '核心参考文献'}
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
