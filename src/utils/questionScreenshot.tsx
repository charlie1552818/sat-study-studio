import { createRoot } from 'react-dom/client';
import { domToBlob } from 'modern-screenshot';
import type { QuestionOption, SelfRating, StudyQuestion } from '../types/study';
import { getExerciseBlanks } from './codeBlankGrader';
import { RichMathMarkdown } from '../components/RichMathMarkdown';

export interface DisplayedOptionItem {
  displayKey: string;
  originalKey: string;
  text: string;
}

export interface QuestionShotPayload {
  question: StudyQuestion;
  displayedOptions: DisplayedOptionItem[];
  selectedOriginalKeys: string[];
  blankInputs?: Record<string, string>;
  figureDataUrl?: string | null;
  selfDraft: string;
  selfRating?: SelfRating;
}

export interface CaptureCopyResult {
  mode: 'clipboard' | 'download';
  sizeBytes: number;
}

const RATING_TEXT: Record<SelfRating, string> = {
  mastered: '自评：已掌握',
  fuzzy: '自评：有点模糊',
  missed: '自评：不会',
};

function QuestionScreenshotSheet({ payload }: { payload: QuestionShotPayload }) {
  const {
    question,
    displayedOptions,
    selectedOriginalKeys,
    blankInputs,
    figureDataUrl,
    selfDraft,
    selfRating,
  } = payload;
  const isMcq = displayedOptions.length > 0;
  const isCodeBlank = question.type === '代码填空题' && Boolean(question.codeBlank);
  const pickedDisplayKeys = displayedOptions
    .filter((o) => selectedOriginalKeys.includes(o.originalKey))
    .map((o) => o.displayKey);

  const blankSlots = question.codeBlank ? getExerciseBlanks(question.codeBlank) : [];
  const filledBlanksCount = blankSlots.filter(
    (s) => (blankInputs?.[s.id] ?? '').trim().length > 0,
  ).length;

  let blankSeq = 0;

  return (
    <div className="q-shot-frame">
      <div className="q-shot-sheet">
        <header className="q-shot-sheet__head">
          <div className="badge-row">
            <span className="badge badge--ink mono">{question.id}</span>
            <span className="badge badge--accent">{question.paperCode}</span>
            <span className="badge">{question.type}</span>
            <span className="badge badge--textbook">{question.sectionTag}</span>
            {question.proofNode && <span className="badge">{question.proofNode}</span>}
            <span className="badge">{question.difficulty}</span>
          </div>
        </header>

        <div className="role-card role-card--question q-shot-sheet__stem">
          <h3 className="quiz-stem-title">
            <RichMathMarkdown content={question.title} inline />
          </h3>
          <RichMathMarkdown content={question.stemMarkdown} />
          {figureDataUrl && question.figureMedia && (
            <div className="q-shot-figure-box">
              <div className="q-shot-figure-box__label">{question.figureMedia.figureLabel}</div>
              <img
                src={figureDataUrl}
                alt={question.figureMedia.figureLabel}
                className="q-shot-figure-box__img"
              />
            </div>
          )}
        </div>

        {isMcq ? (
          <div className="option-list q-shot-sheet__opts">
            {displayedOptions.map((opt) => {
              const picked = selectedOriginalKeys.includes(opt.originalKey);
              return (
                <div
                  key={`${opt.originalKey}-${opt.displayKey}`}
                  className={picked ? 'option-card option-card--selected' : 'option-card'}
                >
                  <span className="option-card__bubble">{opt.displayKey}</span>
                  <span className="option-card__text">
                    <RichMathMarkdown content={opt.text} inline />
                  </span>
                </div>
              );
            })}
          </div>
        ) : isCodeBlank && question.codeBlank ? (
          <div className="ft-blank-card q-shot-blank-card">
            <div className="ft-blank-card__head">
              <div className="ft-blank-card__title-wrap">
                <span className="ft-blank-card__lang">
                  {question.codeBlank.language === 'r' ? 'R 代码填空' : 'MATLAB 代码填空'}
                </span>
                <span className="badge badge--ink mono">{question.codeBlank.filePath}</span>
                <span className="badge mono">{question.codeBlank.lineRange}</span>
              </div>
              <span className="badge num">
                我的作答：已填 {filledBlanksCount}/{blankSlots.length} 空
              </span>
            </div>
            <pre className="ft-blank-code">
              <code>
                {question.codeBlank.segments.map((seg, idx) => {
                  if (!seg.blank) {
                    return <span key={`shot-seg-${idx}`}>{seg.code}</span>;
                  }
                  blankSeq += 1;
                  const seq = blankSeq;
                  const userVal = (blankInputs?.[seg.blank.id] ?? '').trim();
                  return (
                    <span
                      key={`shot-b-${seg.blank.id}`}
                      className={userVal ? 'ft-blank-slot ft-blank-slot--filled' : 'ft-blank-slot'}
                    >
                      <span className="ft-blank-slot__idx">空{seq}</span>
                      <span className={userVal ? 'ft-blank-slot__ans' : 'ft-blank-slot__hint'}>
                        {userVal || seg.blank.label}
                      </span>
                    </span>
                  );
                })}
              </code>
            </pre>
          </div>
        ) : (
          <div className="q-shot-answer-box">
            <div className="q-shot-answer-box__head">
              <span className="q-shot-answer-box__title">我的作答</span>
              {selfRating && <span className="badge badge--accent">{RATING_TEXT[selfRating]}</span>}
            </div>
            <div className={selfDraft.trim() ? 'q-shot-draft-body' : 'q-shot-draft-empty'}>
              {selfDraft.trim() ? selfDraft : '暂未填写作答内容'}
            </div>
          </div>
        )}

        <footer className="q-shot-sheet__foot">
          <span className="q-shot-sheet__foot-brand">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <rect x="2.2" y="4.5" width="4.4" height="4.4" stroke="currentColor" strokeWidth="1.9" />
              <rect x="9.1" y="3.5" width="5.8" height="6.4" fill="currentColor" />
              <rect x="17.4" y="4.5" width="4.4" height="4.4" stroke="currentColor" strokeWidth="1.9" />
              <path d="M6.6 6.7h2.5M14.9 6.7h2.5M12 9.9v2.4" stroke="currentColor" strokeWidth="1.9" />
              <rect x="10.8" y="12.1" width="2.4" height="2.4" fill="currentColor" />
              <path d="M8.5 16.4a4.6 4.6 0 0 0 7 0" stroke="currentColor" strokeWidth="1.9" strokeLinecap="square" />
              <path d="M5.6 19.2a8.4 8.4 0 0 0 12.8 0" stroke="currentColor" strokeWidth="1.9" strokeLinecap="square" />
            </svg>
            <span>
              卫星通信 | <span className="mono">{question.id}</span>
            </span>
          </span>
          <span className="q-shot-sheet__foot-ans">
            {isMcq
              ? pickedDisplayKeys.length > 0
                ? `我的作答：已选 ${pickedDisplayKeys.join('、')}`
                : '我的作答：未作答'
              : isCodeBlank
                ? filledBlanksCount > 0
                  ? `我的作答：已填 ${filledBlanksCount}/${blankSlots.length} 空`
                  : '我的作答：未填写填空'
                : selfDraft.trim()
                  ? selfRating
                    ? `我的作答：已作答 | ${RATING_TEXT[selfRating]}`
                    : '我的作答：已作答'
                  : '我的作答：未作答'}
          </span>
        </footer>
      </div>
    </div>
  );
}

function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    window.requestAnimationFrame(() => resolve());
  });
}

export function buildDisplayedOptionsFallback(options: QuestionOption[]): DisplayedOptionItem[] {
  return options.map((o) => ({
    displayKey: o.key,
    originalKey: o.key,
    text: o.text,
  }));
}

/** Grabs an already-rendered figure canvas from the live DOM if visible on screen. */
export function grabRenderedFigureDataUrl(questionId: string): string | null {
  try {
    const host = document.querySelector(`[data-figure-question-id="${questionId}"]`);
    const canvas = host?.querySelector('canvas') as HTMLCanvasElement | null;
    if (!canvas || canvas.width < 10 || canvas.height < 10) return null;
    return canvas.toDataURL('image/png');
  } catch {
    return null;
  }
}

async function renderPayloadToPngBlob(payload: QuestionShotPayload): Promise<Blob> {
  const mount = document.createElement('div');
  mount.className = 'q-shot-mount';
  mount.setAttribute('aria-hidden', 'true');
  document.body.appendChild(mount);

  const root = createRoot(mount);
  try {
    root.render(<QuestionScreenshotSheet payload={payload} />);
    await nextFrame();
    await nextFrame();
    if (document.fonts && document.fonts.ready) {
      await document.fonts.ready;
    }
    await nextFrame();

    const frameEl = mount.firstElementChild as HTMLElement | null;
    if (!frameEl) {
      throw new Error('截图容器渲染失败');
    }

    const rootStyles = window.getComputedStyle(document.documentElement);
    const canvasBg = rootStyles.getPropertyValue('--color-canvas').trim() || '#ECE4D2';

    const blob = await domToBlob(frameEl, {
      scale: 2,
      type: 'image/png',
      backgroundColor: canvasBg,
      filter: (node) => {
        if (node instanceof HTMLElement && node.classList.contains('katex-mathml')) {
          return false;
        }
        return true;
      },
    });

    if (!blob || blob.size === 0) {
      throw new Error('生成的 PNG 图片为空');
    }
    return blob;
  } finally {
    root.unmount();
    mount.remove();
  }
}

function triggerPngDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/**
 * Renders the question stem, embedded figure (if present), options or user's filled code blanks
 * (strictly excluding official answers, explanations, and provenance) to a 2x Retina PNG
 * and writes it directly to the system clipboard.
 */
export async function captureAndCopyQuestionScreenshot(
  payload: QuestionShotPayload,
): Promise<CaptureCopyResult> {
  const filename = `${payload.question.id}-question.png`;
  const blobPromise = renderPayloadToPngBlob(payload);

  const clipboard = navigator.clipboard;
  const hasClipboardWrite =
    typeof clipboard !== 'undefined' &&
    typeof clipboard.write === 'function' &&
    typeof ClipboardItem !== 'undefined';

  if (hasClipboardWrite) {
    try {
      const item = new ClipboardItem({ 'image/png': blobPromise });
      await clipboard.write([item]);
      const resolved = await blobPromise;
      return { mode: 'clipboard', sizeBytes: resolved.size };
    } catch {
      try {
        const resolved = await blobPromise;
        const item = new ClipboardItem({ 'image/png': resolved });
        await clipboard.write([item]);
        return { mode: 'clipboard', sizeBytes: resolved.size };
      } catch {
        // Fall through to download fallback
      }
    }
  }

  const resolved = await blobPromise;
  triggerPngDownload(resolved, filename);
  return { mode: 'download', sizeBytes: resolved.size };
}
