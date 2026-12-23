import { Image as ImageIcon, Maximize2 } from 'lucide-react';
import { PDF_CATALOG_BY_ID } from '../data/pdfCatalog.generated';
import type { FigureMedia } from '../types/study';
import { EncryptedPdfRegionClip } from './EncryptedPdfRegionClip';

interface QuestionFigureCardProps {
  questionId: string;
  figure: FigureMedia;
  onOpenZoom: (docId: string, page: number, caption: string) => void;
}

export function QuestionFigureCard({
  questionId,
  figure,
  onOpenZoom,
}: QuestionFigureCardProps) {
  const doc = PDF_CATALOG_BY_ID[figure.docId];

  return (
    <figure
      className="q-figure-card"
      data-figure-question-id={questionId}
      aria-label={figure.figureLabel}
    >
      <div className="q-figure-card__head">
        <span className="q-figure-card__title">
          <ImageIcon size={14} aria-hidden="true" />
          <strong>{figure.figureLabel}</strong>
        </span>
        {doc && (
          <button
            type="button"
            className="btn btn--secondary btn--xs"
            onClick={() => onOpenZoom(figure.docId, figure.page, figure.caption)}
          >
            <Maximize2 size={12} aria-hidden="true" />
            <span>放大矢量原图</span>
          </button>
        )}
      </div>

      <div className="q-figure-card__stage">
        {doc ? (
          <EncryptedPdfRegionClip
            pdfUrl={doc.pdfUrl}
            pageNum={figure.page}
            x0={figure.x0}
            y0={figure.y0}
            x1={figure.x1}
            y1={figure.y1}
            lazy={false}
            compact
            maxCssWidth={780}
            docTitle={figure.figureLabel}
            onClickCanvas={() => onOpenZoom(figure.docId, figure.page, figure.caption)}
          />
        ) : (
          <div className="clip-loading">
            <span className="clip-loading__label mono">未找到对应加密图册索引：{figure.docId}</span>
          </div>
        )}
      </div>

      {figure.caption && (
        <figcaption className="q-figure-card__caption">{figure.caption}</figcaption>
      )}
    </figure>
  );
}
