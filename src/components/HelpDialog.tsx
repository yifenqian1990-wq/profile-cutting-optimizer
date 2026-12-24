import React, { useEffect, useMemo, useRef, useState } from "react";
import { X, BookOpen } from "lucide-react";

// 使用帮助：全屏阅读层，左侧目录（窄屏隐藏），右侧正文。
// 帮助内容（含内嵌截图）懒加载，点开时才下载，不拖慢软件首屏。
export function HelpDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const bodyRef = useRef<HTMLDivElement>(null);
  const [html, setHtml] = useState<string>("");

  useEffect(() => {
    if (open && !html) {
      import("./helpContent").then((m) => setHtml(m.HELP_HTML));
    }
  }, [open, html]);

  const toc = useMemo(() => {
    const items: { id: string; text: string; level: number }[] = [];
    const re = /<h([23]) id="([^"]+)">([^<]+)<\/h[23]>/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(html)) !== null) {
      items.push({ level: Number(m[1]), id: m[2], text: m[3] });
    }
    return items;
  }, [html]);

  if (!open) return null;

  const jump = (id: string) => {
    const el = bodyRef.current?.querySelector(`#${CSS.escape(id)}`);
    el?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <div className="fixed inset-0 z-[100] bg-black/50 flex items-stretch justify-center p-0 sm:p-4" role="dialog" aria-label="使用帮助">
      <div className="bg-white w-full max-w-6xl flex flex-col sm:rounded-xl overflow-hidden shadow-2xl">
        <div className="flex items-center gap-2 px-5 py-3 border-b bg-orange-50">
          <BookOpen className="h-5 w-5 text-orange-600" />
          <span className="font-semibold text-base">型材优化销料管理系统 · 使用帮助</span>
          <button
            onClick={onClose}
            className="ml-auto p-1.5 rounded hover:bg-orange-100 text-black/60"
            aria-label="关闭帮助"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="flex flex-1 min-h-0">
          <nav className="hidden md:block w-60 shrink-0 overflow-y-auto border-r bg-stone-50 px-3 py-4">
            {toc.map((t) => (
              <button
                key={t.id}
                onClick={() => jump(t.id)}
                className={`block w-full text-left rounded px-2 py-1.5 text-sm hover:bg-orange-100 hover:text-orange-800 ${
                  t.level === 3 ? "pl-5 text-black/60 text-[13px]" : "font-medium text-black/80"
                }`}
              >
                {t.text}
              </button>
            ))}
          </nav>
          <div ref={bodyRef} className="flex-1 overflow-y-auto px-5 sm:px-8 py-5">
            <style>{`
              .help-body{font-size:15.5px;line-height:1.8;color:#1c1917;max-width:820px;margin:0 auto}
              .help-body h2{font-size:21px;color:#c2410c;margin:1.5em 0 .6em;border-bottom:1px solid #e7e5e4;padding-bottom:6px;scroll-margin-top:12px}
              .help-body h3{font-size:17px;margin:1.3em 0 .5em;scroll-margin-top:12px}
              .help-body p{margin:.6em 0}
              .help-body ul,.help-body ol{margin:.5em 0 .5em 1.4em}
              .help-body ul{list-style:disc}.help-body ol{list-style:decimal}
              .help-body li{margin:.3em 0}
              .help-body img{max-width:100%;border:1px solid #e7e5e4;border-radius:8px;margin:10px 0}
              .help-body table{border-collapse:collapse;width:100%;margin:12px 0;font-size:14px}
              .help-body th,.help-body td{border:1px solid #d6d3d1;padding:6px 10px;text-align:left}
              .help-body th{background:#fff7ed}
              .help-body code{background:#f5f5f4;padding:1px 6px;border-radius:4px;font-size:13.5px}
              .help-body blockquote{background:#fff7ed;border-left:4px solid #ea580c;margin:12px 0;padding:10px 16px}
              .help-body hr{border:none;border-top:1px solid #e7e5e4;margin:2em 0}
              .help-body a{color:#c2410c}
            `}</style>
            {html ? (
              <div className="help-body" dangerouslySetInnerHTML={{ __html: html }} />
            ) : (
              <p className="text-black/50 text-sm">帮助内容加载中…</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
