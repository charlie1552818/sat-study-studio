import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Code2,
  Copy,
  Download,
  FileCode2,
  Library,
  Search,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { PDF_CATALOG, type PdfCatalogDoc } from '../data/pdfCatalog.generated';
import type { CodeArchiveBundle, CodeArchiveFile } from '../types/study';
import { downloadDecryptedPdf, fetchAndDecryptJson } from '../utils/cryptoVault';
import { EncryptedPdfCanvas } from './EncryptedPdfCanvas';

interface LibraryViewProps {
  initialCodeFile?: string | null;
  onClearInitialCodeFile?: () => void;
}

const CODE_BUNDLE_URL = './docs-enc/code-bundle.json.enc?v=2';

function normCodePath(p: string): string {
  return p.replace(/\\/g, '/').replace(/^CODE\//i, '').trim();
}

function downloadPlainText(filename: string, content: string) {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function LibraryView({ initialCodeFile, onClearInitialCodeFile }: LibraryViewProps) {
  const [libMode, setLibMode] = useState<'pdf' | 'code'>(initialCodeFile ? 'code' : 'pdf');

  // PDF reader state
  const [activeTrack, setActiveTrack] = useState<string>('ALL');
  const [query, setQuery] = useState('');
  const [activeDoc, setActiveDoc] = useState<PdfCatalogDoc>(() => PDF_CATALOG[0]);
  const [pageNum, setPageNum] = useState(1);
  const [totalPages, setTotalPages] = useState(activeDoc ? activeDoc.pages : 1);
  const [pageInput, setPageInput] = useState('1');
  const [zoom, setZoom] = useState(1);
  const [nativeFallback, setNativeFallback] = useState(false);
  const [downloading, setDownloading] = useState(false);

  // Encrypted CODE bundle state
  const [codeBundle, setCodeBundle] = useState<CodeArchiveBundle | null>(null);
  const [codeLoading, setCodeLoading] = useState(false);
  const [codeError, setCodeError] = useState<string | null>(null);
  const [codeReloadTick, setCodeReloadTick] = useState(0);
  const [codeGroup, setCodeGroup] = useState<string>('ALL');
  const [codeQuery, setCodeQuery] = useState('');
  const [activeCodePath, setActiveCodePath] = useState<string>(() =>
    initialCodeFile ? normCodePath(initialCodeFile) : 'run_all.m',
  );
  const [copiedCode, setCopiedCode] = useState(false);
  const codeFetchingRef = useRef(false);

  useEffect(() => {
    if (initialCodeFile) {
      setLibMode('code');
      setActiveCodePath(normCodePath(initialCodeFile));
      onClearInitialCodeFile?.();
    }
  }, [initialCodeFile, onClearInitialCodeFile]);

  useEffect(() => {
    if (libMode !== 'code' || codeBundle || codeFetchingRef.current) return;
    let cancelled = false;
    codeFetchingRef.current = true;
    setCodeLoading(true);
    setCodeError(null);
    fetchAndDecryptJson<CodeArchiveBundle>(CODE_BUNDLE_URL)
      .then((b) => {
        codeFetchingRef.current = false;
        if (!cancelled) {
          setCodeBundle(b);
          setCodeLoading(false);
        }
      })
      .catch((err) => {
        codeFetchingRef.current = false;
        if (!cancelled) {
          setCodeError(err instanceof Error ? err.message : '加密代码包解密失败');
          setCodeLoading(false);
        }
      });
    return () => {
      cancelled = true;
      codeFetchingRef.current = false;
    };
  }, [libMode, codeBundle, codeReloadTick]);

  const tracks = useMemo(() => {
    const map = new Map<string, number>();
    for (const d of PDF_CATALOG) {
      map.set(d.subGroup, (map.get(d.subGroup) || 0) + 1);
    }
    return Array.from(map.entries());
  }, []);

  const groupedDocs = useMemo(() => {
    const kw = query.trim().toLowerCase();
    const list = PDF_CATALOG.filter((d) => {
      if (activeTrack !== 'ALL' && d.subGroup !== activeTrack) return false;
      if (!kw) return true;
      return (
        d.id.toLowerCase().includes(kw) ||
        d.code.toLowerCase().includes(kw) ||
        d.shortTitle.toLowerCase().includes(kw) ||
        d.title.toLowerCase().includes(kw) ||
        d.authorOrMeta.toLowerCase().includes(kw) ||
        d.subGroup.toLowerCase().includes(kw)
      );
    });
    const map = new Map<string, PdfCatalogDoc[]>();
    for (const d of list) {
      const arr = map.get(d.subGroup) || [];
      arr.push(d);
      map.set(d.subGroup, arr);
    }
    return Array.from(map.entries());
  }, [activeTrack, query]);

  const codeGroups = useMemo(() => {
    if (!codeBundle) return [];
    const map = new Map<string, number>();
    for (const f of codeBundle.files) {
      map.set(f.group, (map.get(f.group) || 0) + 1);
    }
    return Array.from(map.entries());
  }, [codeBundle]);

  const groupedCodeFiles = useMemo(() => {
    if (!codeBundle) return [];
    const kw = codeQuery.trim().toLowerCase();
    const list = codeBundle.files.filter((f) => {
      if (codeGroup !== 'ALL' && f.group !== codeGroup) return false;
      if (!kw) return true;
      return (
        f.path.toLowerCase().includes(kw) ||
        f.summary.toLowerCase().includes(kw) ||
        f.content.toLowerCase().includes(kw)
      );
    });
    const map = new Map<string, CodeArchiveFile[]>();
    for (const f of list) {
      const arr = map.get(f.group) || [];
      arr.push(f);
      map.set(f.group, arr);
    }
    return Array.from(map.entries());
  }, [codeBundle, codeGroup, codeQuery]);

  const activeCodeFile = useMemo(() => {
    if (!codeBundle || codeBundle.files.length === 0) return null;
    const target = normCodePath(activeCodePath);
    return (
      codeBundle.files.find((f) => normCodePath(f.path) === target) ??
      codeBundle.files[0]
    );
  }, [codeBundle, activeCodePath]);

  const selectDoc = (doc: PdfCatalogDoc) => {
    setActiveDoc(doc);
    setPageNum(1);
    setPageInput('1');
    setTotalPages(doc.pages);
    setZoom(1);
    setNativeFallback(false);
  };

  const goPage = (next: number) => {
    const clamped = Math.max(1, Math.min(totalPages, next));
    setPageNum(clamped);
    setPageInput(String(clamped));
  };

  const handleWheel: React.WheelEventHandler<HTMLDivElement> = (e) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    setZoom((z) => {
      const next = e.deltaY < 0 ? z + 0.15 : z - 0.15;
      return Math.round(Math.max(0.6, Math.min(2.6, next)) * 100) / 100;
    });
  };

  const handleDownload = async () => {
    if (!activeDoc) return;
    setDownloading(true);
    try {
      await downloadDecryptedPdf(activeDoc.pdfUrl, `${activeDoc.id}.pdf`);
    } finally {
      setDownloading(false);
    }
  };

  const handleCopyCodeFile = async () => {
    if (!activeCodeFile) return;
    try {
      await navigator.clipboard.writeText(activeCodeFile.content);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = activeCodeFile.content;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopiedCode(true);
    window.setTimeout(() => setCopiedCode(false), 1800);
  };

  return (
    <div className="library-page-wrap">
      <div className="library-mode-bar">
        <div className="segmented" role="tablist" aria-label="原件库切换">
          <button
            type="button"
            role="tab"
            aria-selected={libMode === 'pdf'}
            className="segmented__btn"
            aria-pressed={libMode === 'pdf'}
            onClick={() => setLibMode('pdf')}
          >
            <Library size={14} aria-hidden="true" />
            <span>加密论文与矢量图册 {PDF_CATALOG.length} 份 PDF</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={libMode === 'code'}
            className="segmented__btn"
            aria-pressed={libMode === 'code'}
            onClick={() => setLibMode('code')}
          >
            <Code2 size={14} aria-hidden="true" />
            <span>重写代码与仿真数据 41 份本地文件</span>
          </button>
        </div>
        <span className="section-hint">
          全部论文原件、中文译稿、矢量图与 MATLAB/R 源码均经 AES-256-GCM 加密后在浏览器内存即时解密。
        </span>
      </div>

      {libMode === 'pdf' ? (
        !activeDoc ? (
          <div className="panel empty-state">暂无可加载的加密文献索引。</div>
        ) : (
          <div className="library-layout">
            <aside className="panel library-sidebar">
              <div className="library-sidebar__head">
                <Library size={16} />
                <strong>全套 {PDF_CATALOG.length} 份加密原件与矢量图</strong>
              </div>

              <div className="lib-track-pills">
                <button
                  type="button"
                  className={activeTrack === 'ALL' ? 'filter-chip filter-chip--active' : 'filter-chip'}
                  onClick={() => setActiveTrack('ALL')}
                >
                  全部 {PDF_CATALOG.length}
                </button>
                {tracks.map(([name, cnt]) => (
                  <button
                    key={name}
                    type="button"
                    className={activeTrack === name ? 'filter-chip filter-chip--active' : 'filter-chip'}
                    onClick={() => setActiveTrack(name)}
                  >
                    {name} {cnt}
                  </button>
                ))}
              </div>

              <div className="lib-search-wrap">
                <Search size={14} />
                <input
                  type="search"
                  className="lib-search-input"
                  placeholder="筛选编号、论文标题、作者或期刊…"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </div>

              <div className="lib-list">
                {groupedDocs.map(([subGroup, items]) => (
                  <div key={subGroup} className="lib-group">
                    <div className="lib-group__title">
                      <span>{subGroup}</span>
                      <span className="mono">{items.length}</span>
                    </div>
                    {items.map((doc) => (
                      <button
                        key={doc.id}
                        type="button"
                        className={doc.id === activeDoc.id ? 'lib-item lib-item--active' : 'lib-item'}
                        onClick={() => selectDoc(doc)}
                      >
                        <span className="lib-item__title">
                          <span className="mono">{doc.code}</span> {doc.shortTitle}
                        </span>
                        <span className="lib-item__meta mono">
                          {doc.pages}p / {doc.sizeMb} MB
                        </span>
                      </button>
                    ))}
                  </div>
                ))}
              </div>
            </aside>

            <section className="panel library-reader">
              <header className="reader-head">
                <div className="reader-head__info">
                  <h2 className="reader-head__title">
                    <span className="mono">{activeDoc.code}</span> {activeDoc.title}
                  </h2>
                  <p className="reader-head__sub">{activeDoc.authorOrMeta}</p>
                </div>

                <div className="drawer-toolbar__group">
                  <button
                    type="button"
                    className="icon-btn icon-btn--sm"
                    disabled={pageNum <= 1}
                    onClick={() => goPage(pageNum - 1)}
                    title="上一页"
                  >
                    <ChevronLeft size={15} />
                  </button>
                  <form
                    className="page-jump-form"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const parsed = Number.parseInt(pageInput, 10);
                      if (Number.isFinite(parsed)) goPage(parsed);
                    }}
                  >
                    <input
                      className="page-jump-input mono"
                      value={pageInput}
                      onChange={(e) => setPageInput(e.target.value)}
                      aria-label="跳转页码"
                    />
                    <span className="mono page-jump-total">/ {totalPages}</span>
                  </form>
                  <button
                    type="button"
                    className="icon-btn icon-btn--sm"
                    disabled={pageNum >= totalPages}
                    onClick={() => goPage(pageNum + 1)}
                    title="下一页"
                  >
                    <ChevronRight size={15} />
                  </button>

                  <button
                    type="button"
                    className="icon-btn icon-btn--sm"
                    onClick={() => setZoom((z) => Math.max(0.6, Math.round((z - 0.15) * 100) / 100))}
                    title="缩小"
                  >
                    <ZoomOut size={15} />
                  </button>
                  <button type="button" className="btn btn--quiet btn--sm mono" onClick={() => setZoom(1)}>
                    {Math.round(zoom * 100)}%
                  </button>
                  <button
                    type="button"
                    className="icon-btn icon-btn--sm"
                    onClick={() => setZoom((z) => Math.min(2.6, Math.round((z + 0.15) * 100) / 100))}
                    title="放大"
                  >
                    <ZoomIn size={15} />
                  </button>

                  <button
                    type="button"
                    className="btn btn--secondary btn--sm"
                    disabled={downloading}
                    onClick={handleDownload}
                  >
                    <Download size={14} />
                    <span>{downloading ? '解密中…' : '下载 PDF'}</span>
                  </button>
                </div>
              </header>

              <div className="reader-body" onWheel={handleWheel}>
                <EncryptedPdfCanvas
                  pdfUrl={activeDoc.pdfUrl}
                  pageNum={pageNum}
                  zoom={zoom}
                  docTitle={activeDoc.shortTitle}
                  nativeFallback={nativeFallback}
                  onToggleNative={setNativeFallback}
                  onLoadedPageCount={(n) => setTotalPages(n)}
                />
              </div>
            </section>
          </div>
        )
      ) : (
        <div className="library-layout">
          <aside className="panel library-sidebar">
            <div className="library-sidebar__head">
              <FileCode2 size={16} />
              <strong>重写本地代码与数据全库</strong>
            </div>

            <div className="lib-track-pills">
              <button
                type="button"
                className={codeGroup === 'ALL' ? 'filter-chip filter-chip--active' : 'filter-chip'}
                onClick={() => setCodeGroup('ALL')}
              >
                全部 {codeBundle?.totalFiles ?? 41}
              </button>
              {codeGroups.map(([name, cnt]) => (
                <button
                  key={name}
                  type="button"
                  className={codeGroup === name ? 'filter-chip filter-chip--active' : 'filter-chip'}
                  onClick={() => setCodeGroup(name)}
                >
                  {name} {cnt}
                </button>
              ))}
            </div>

            <div className="lib-search-wrap">
              <Search size={14} />
              <input
                type="search"
                className="lib-search-input"
                placeholder="搜索文件名、函数名、变量或代码内容…"
                value={codeQuery}
                onChange={(e) => setCodeQuery(e.target.value)}
              />
            </div>

            <div className="lib-list">
              {codeLoading && <div className="clip-loading__label mono">正在本地解密代码归档包…</div>}
              {codeError && (
                <div className="pdf-error-box">
                  <div className="pdf-error-title">{codeError}</div>
                  <button
                    type="button"
                    className="btn btn--secondary btn--sm"
                    onClick={() => setCodeReloadTick((t) => t + 1)}
                  >
                    重试解密
                  </button>
                </div>
              )}
              {groupedCodeFiles.map(([grp, files]) => (
                <div key={grp} className="lib-group">
                  <div className="lib-group__title">
                    <span>{grp}</span>
                    <span className="mono">{files.length}</span>
                  </div>
                  {files.map((f) => (
                    <button
                      key={f.path}
                      type="button"
                      className={activeCodeFile?.path === f.path ? 'lib-item lib-item--active' : 'lib-item'}
                      onClick={() => setActiveCodePath(f.path)}
                    >
                      <span className="lib-item__title mono">{f.path}</span>
                      <span className="lib-item__meta mono">
                        {f.lines} 行 | {(f.bytes / 1024).toFixed(1)} KB
                      </span>
                    </button>
                  ))}
                </div>
              ))}
            </div>
          </aside>

          <section className="panel library-reader">
            {activeCodeFile ? (
              <>
                <header className="reader-head">
                  <div className="reader-head__info">
                    <h2 className="reader-head__title mono">CODE/{activeCodeFile.path}</h2>
                    <p className="reader-head__sub">
                      {activeCodeFile.group} | {activeCodeFile.lines} 行 |{' '}
                      {activeCodeFile.summary || '本地重写源码文件'}
                    </p>
                  </div>
                  <div className="drawer-toolbar__group">
                    <button
                      type="button"
                      className="btn btn--secondary btn--sm"
                      onClick={() => void handleCopyCodeFile()}
                    >
                      {copiedCode ? <Check size={14} /> : <Copy size={14} />}
                      <span>{copiedCode ? '已复制全文' : '复制代码'}</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn--secondary btn--sm"
                      onClick={() =>
                        downloadPlainText(
                          activeCodeFile.path.split('/').pop() || 'code.txt',
                          activeCodeFile.content,
                        )
                      }
                    >
                      <Download size={14} />
                      <span>下载源码</span>
                    </button>
                  </div>
                </header>
                <div className="code-viewer-body">
                  <pre className="code-viewer-pre">
                    <code>
                      {activeCodeFile.content.split('\n').map((line, i) => (
                        <div key={i} className="code-viewer-line">
                          <span className="code-viewer-ln num">{i + 1}</span>
                          <span className="code-viewer-tx">{line || ' '}</span>
                        </div>
                      ))}
                    </code>
                  </pre>
                </div>
              </>
            ) : (
              <div className="empty-state">
                {codeLoading ? '正在解密本地代码全库…' : '请从左侧选择一个 MATLAB 或 R 文件阅读。'}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
