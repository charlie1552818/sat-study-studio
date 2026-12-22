import { createRoot } from 'react-dom/client';
import { domToBlob } from 'modern-screenshot';
import type { QuestionOption, SelfRating, StudyQuestion } from '../types/study';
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
  const { question, displayedOptions, selectedOriginalKeys, selfDraft, selfRating } = payload;
  const isMcq = displayedOptions.length > 0;
  const pickedDisplayKeys = displayedOptions
    .filter((o) => selectedOriginalKeys.includes(o.originalKey))
    .map((o) => o.displayKey);

  return (
    <div className="q-shot-sheet">
      <header className="q-shot-sheet__head">
        <div className="q-shot-sheet__brand">
          <span className="brand__mark q-shot-sheet__mark" aria-hidden="true">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
              <rect x="2.2" y="4.5" width="4.4" height="4.4" stroke="currentColor" strokeWidth="1.9" />
              <rect x="9.1" y="3.5" width="5.8" height="6.4" fill="currentColor" />
              <rect x="17.4" y="4.5" width="4.4" height="4.4" stroke="currentColor" strokeWidth="1.9" />
              <path d="M6.6 6.7h2.5M14.9 6.7h2.5M12 9.9v2.4" stroke="currentColor" strokeWidth="1.9" />
              <rect x="10.8" y="12.1" width="2.4" height="2.4" fill="currentColor" />
              <path d="M8.5 16.4a4.6 4.6 0 0 0 7 0" stroke="currentColor" strokeWidth="1.9" strokeLinecap="square" />
              <path d="M5.6 19.2a8.4 8.4 0 0 0 12.8 0" stroke="currentColor" strokeWidth="1.9" strokeLinecap="square" />
            </svg>
          </span>
          <strong className="q-shot-sheet__app">卫星通信</strong>
          <span className="badge badge--ink mono">{question.id}</span>
          <span className="badge badge--accent">{question.paperCode}</span>
          <span className="badge">{question.type}</span>
          <span className="badge badge--textbook">{question.sectionTag}</span>
          {question.proofNode && <span className="badge">{question.proofNode}</span>}
        </div>
        <span className="q-shot-sheet__tag mono">题目与作答</span>
      </header>

      <div className="role-card role-card--question q-shot-sheet__stem">
        <h3 className="quiz-stem-title">
          <RichMathMarkdown content={question.title} inline />
        </h3>
        <RichMathMarkdown content={question.stemMarkdown} />
      </div>

      {isMcq && (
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
                {picked && <span className="badge badge--ink q-shot-picked-tag">已选</span>}
              </div>
            );
          })}
        </div>
      )}

      <div className="q-shot-answer-box">
        <div className="q-shot-answer-box__head">
          <span className="q-shot-answer-box__title">我的作答</span>
          {isMcq ? (
            <span className={pickedDisplayKeys.length > 0 ? 'badge badge--ink mono' : 'badge'}>
              {pickedDisplayKeys.length > 0
                ? `已选：${pickedDisplayKeys.join('、')}`
                : '尚未选择选项'}
            </span>
          ) : (
            selfRating && <span className="badge badge--accent">{RATING_TEXT[selfRating]}</span>
          )}
        </div>

        {!isMcq && (
          <div className={selfDraft.trim() ? 'q-shot-draft-body' : 'q-shot-draft-empty'}>
            {selfDraft.trim() ? selfDraft : '暂未填写作答内容'}
          </div>
        )}
      </div>

      <footer className="q-shot-sheet__foot mono">
        <span>卫星通信全文献题库</span>
        <span>仅截取题目、选项与个人作答，不含答案解析</span>
      </footer>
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

    const sheetEl = mount.firstElementChild as HTMLElement | null;
    if (!sheetEl) {
      throw new Error('截图容器渲染失败');
    }

    const rootStyles = window.getComputedStyle(document.documentElement);
    const bg = rootStyles.getPropertyValue('--color-surface').trim() || '#FAF6EC';

    const blob = await domToBlob(sheetEl, {
      scale: 2,
      type: 'image/png',
      backgroundColor: bg,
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
 * Renders the question stem, options, and user's answer (strictly excluding explanation
 * and provenance) to a 2x Retina PNG and writes it directly to the system clipboard.
 * Passes the Promise<Blob> synchronously inside the click gesture so Safari/Chrome keep
 * user activation alive; falls back cleanly to resolved-blob write or PNG download.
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
    // Path 1: Pass Promise<Blob> synchronously inside the user-activation tick
    try {
      const item = new ClipboardItem({ 'image/png': blobPromise });
      await clipboard.write([item]);
      const resolved = await blobPromise;
      return { mode: 'clipboard', sizeBytes: resolved.size };
    } catch {
      // Path 2: Retry with already-resolved Blob for browsers without Promise ClipboardItem support
      try {
        const resolved = await blobPromise;
        const item = new ClipboardItem({ 'image/png': resolved });
        await clipboard.write([item]);
        return { mode: 'clipboard', sizeBytes: resolved.size };
      } catch {
        // Fall through to PNG file download fallback
      }
    }
  }

  const resolved = await blobPromise;
  triggerPngDownload(resolved, filename);
  return { mode: 'download', sizeBytes: resolved.size };
}
