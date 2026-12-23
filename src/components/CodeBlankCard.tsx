import { useState } from 'react';
import {
  CheckCircle2,
  Code2,
  ExternalLink,
  Eye,
  HelpCircle,
  RotateCcw,
  Send,
  XCircle,
} from 'lucide-react';
import type { CodeBlankExercise } from '../types/study';
import {
  getExerciseBlanks,
  gradeCodeBlankExercise,
} from '../utils/codeBlankGrader';
import { RichMathMarkdown } from './RichMathMarkdown';

interface CodeBlankCardProps {
  questionId: string;
  exercise: CodeBlankExercise;
  inputs: Record<string, string>;
  submitted: boolean;
  showAnswers: boolean;
  isReviewRedo?: boolean;
  onChangeBlank: (blankId: string, value: string) => void;
  onSubmitBlanks: () => void;
  onResetBlanks: () => void;
  onPeekAnswers: () => void;
  onOpenCodeFile?: (filePath: string) => void;
}

export function CodeBlankCard({
  questionId,
  exercise,
  inputs,
  submitted,
  showAnswers,
  isReviewRedo = false,
  onChangeBlank,
  onSubmitBlanks,
  onResetBlanks,
  onPeekAnswers,
  onOpenCodeFile,
}: CodeBlankCardProps) {
  const [hintsOpen, setHintsOpen] = useState(false);
  const blanks = getExerciseBlanks(exercise);
  const grade = gradeCodeBlankExercise(exercise, inputs);
  const showGraded = submitted || showAnswers;
  const langLabel = exercise.language === 'r' ? 'R 绘图/统计关键行填空' : 'MATLAB 仿真关键行填空';

  let blankSeq = 0;

  return (
    <section className="ft-blank-card" aria-label="代码关键行填空交互区">
      <div className="ft-blank-card__head">
        <div className="ft-blank-card__title-wrap">
          <span className="ft-blank-card__lang">{langLabel}</span>
          <span className="badge badge--ink mono">{exercise.filePath}</span>
          <span className="badge mono">{exercise.lineRange}</span>
        </div>
        <div className="ft-blank-card__controls">
          <span className="badge num">
            {showGraded
              ? `答对 ${grade.correct} / ${grade.total} 空`
              : `已填 ${grade.filled} / ${grade.total} 空`}
          </span>
          {!showGraded && (
            <button
              type="button"
              className={hintsOpen ? 'btn btn--primary btn--xs' : 'btn btn--secondary btn--xs'}
              onClick={() => setHintsOpen((v) => !v)}
            >
              <HelpCircle size={12} aria-hidden="true" />
              <span>{hintsOpen ? '隐藏思路提示' : '填空提示'}</span>
            </button>
          )}
          {onOpenCodeFile && (
            <button
              type="button"
              className="btn btn--ghost btn--xs"
              onClick={() => onOpenCodeFile(exercise.filePath)}
              title={`打开加密代码库查看完整源码：${exercise.filePath}`}
            >
              <ExternalLink size={12} aria-hidden="true" />
              <span>看完整源码</span>
            </button>
          )}
        </div>
      </div>

      <p className="ft-blank-card__caption">
        <RichMathMarkdown content={exercise.caption} inline />
      </p>

      <pre className="ft-blank-code">
        <code>
          {exercise.segments.map((seg, idx) => {
            if (!seg.blank) {
              return <span key={`${questionId}-seg-${idx}`}>{seg.code}</span>;
            }
            blankSeq += 1;
            const seq = blankSeq;
            const slot = seg.blank;
            const val = inputs[slot.id] ?? '';
            const isOk = Boolean(grade.perBlank[slot.id]);
            const widthCh = Math.max(
              14,
              Math.min(44, Math.max(val.length, slot.answer.length, slot.label.length + 2) + 3),
            );

            if (showGraded) {
              return (
                <span
                  key={`${questionId}-b-${slot.id}`}
                  className={
                    isOk
                      ? 'ft-blank-slot ft-blank-slot--correct'
                      : 'ft-blank-slot ft-blank-slot--wrong'
                  }
                >
                  <span className="ft-blank-slot__idx">空{seq}</span>
                  {isOk ? (
                    <>
                      <CheckCircle2 size={12} aria-hidden="true" />
                      <span className="ft-blank-slot__ans">{val.trim() || slot.answer}</span>
                    </>
                  ) : (
                    <>
                      <XCircle size={12} aria-hidden="true" />
                      {val.trim() && (
                        <span className="ft-blank-slot__user-wrong">{val.trim()}</span>
                      )}
                      <span className="ft-blank-slot__ans">{slot.answer}</span>
                    </>
                  )}
                </span>
              );
            }

            return (
              <span key={`${questionId}-b-${slot.id}`} className="ft-blank-input-wrap">
                <span className="ft-blank-slot__idx">空{seq}</span>
                <input
                  type="text"
                  className="ft-blank-input"
                  style={{ width: `${widthCh}ch` }}
                  value={val}
                  spellCheck={false}
                  autoComplete="off"
                  aria-label={`空 ${seq} ${slot.label}`}
                  placeholder={slot.label}
                  onChange={(e) => onChangeBlank(slot.id, e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                      e.preventDefault();
                      onSubmitBlanks();
                    }
                  }}
                />
              </span>
            );
          })}
        </code>
      </pre>

      {hintsOpen && !showGraded && (
        <div className="ft-blank-hints-box">
          <div className="ft-blank-hints-box__title">各空推导提示</div>
          <ul className="ft-blank-explain-list">
            {blanks.map((slot, i) => (
              <li key={slot.id} className="ft-blank-explain-item">
                <span className="ft-blank-explain-item__tag num">空 {i + 1}</span>
                <div className="ft-blank-explain-item__body">
                  <strong>{slot.label}：</strong>
                  <RichMathMarkdown content={slot.hint || '结合公式符号与上下文变量维度填写对应表达式。'} inline />
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="ft-blank-actions-bar">
        {!submitted ? (
          <>
            <button
              type="button"
              className="btn btn--primary btn--sm"
              onClick={onSubmitBlanks}
              disabled={grade.filled === 0}
            >
              <Send size={14} aria-hidden="true" />
              <span>提交批改填空 | 已填 {grade.filled}/{grade.total}</span>
            </button>
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              onClick={onPeekAnswers}
            >
              <Eye size={14} aria-hidden="true" />
              <span>{showAnswers ? '重新隐藏答案' : '直接核对答案与逐空解析'}</span>
            </button>
          </>
        ) : (
          <div className="option-lock-bar" role="status" style={{ width: '100%' }}>
            <span
              className={
                grade.allCorrect ? 'badge badge--success' : 'badge badge--error'
              }
            >
              {grade.allCorrect
                ? isReviewRedo
                  ? `错题重做全部填对，共 ${grade.total}/${grade.total} 空`
                  : `已判对并锁定，全部 ${grade.total}/${grade.total} 空正确`
                : `已判分并锁定，答对 ${grade.correct}/${grade.total} 空，错空已标红并加入错题本`}
            </span>
            <button
              type="button"
              className="btn btn--ghost btn--xs"
              onClick={onResetBlanks}
            >
              <RotateCcw size={13} aria-hidden="true" />
              <span>清空重填该题</span>
            </button>
          </div>
        )}
      </div>

      <div className="ft-blank-explain-box">
        {!showGraded ? (
          <div className="ft-blank-explain-empty">
            <Code2 size={14} aria-hidden="true" />
            <span>
              直接在上方金橙色输入框中填写对应 MATLAB 或 R 关键表达式，判分自动忽略多余空格与末尾分号；按 Ctrl+Enter 或点击提交即可逐空批改。
            </span>
          </div>
        ) : (
          <ul className="ft-blank-explain-list">
            {blanks.map((slot, i) => {
              const isOk = Boolean(grade.perBlank[slot.id]);
              return (
                <li key={slot.id} className="ft-blank-explain-item">
                  <span
                    className={
                      isOk
                        ? 'ft-blank-explain-item__tag num'
                        : 'ft-blank-explain-item__tag ft-blank-explain-item__tag--err num'
                    }
                  >
                    空 {i + 1}
                  </span>
                  <div className="ft-blank-explain-item__body">
                    <strong>{slot.label}：</strong>
                    <code className="inline-code">{slot.answer}</code>
                    <span className="ft-blank-explain-item__sep"> — </span>
                    <RichMathMarkdown content={slot.explain} inline />
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
