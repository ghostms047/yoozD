import React, { useEffect, useRef, useState } from 'react';
import { useStore } from '../store';
import { ArrowLeft, ArrowRight, RotateCw, Plus, X, Search, Globe, ZoomIn, ZoomOut, Lock, Puzzle } from 'lucide-react';

const SEARCH_ENGINES: Record<string, string> = {
  google: 'https://www.google.com/search?q=',
  bing: 'https://www.bing.com/search?q=',
  duckduckgo: 'https://duckduckgo.com/?q=',
  brave: 'https://search.brave.com/search?q=',
  yahoo: 'https://search.yahoo.com/search?p=',
  ecosia: 'https://www.ecosia.org/search?q=',
  startpage: 'https://www.startpage.com/sp/search?query=',
};

function resolveInput(input: string, engine: string): string {
  const t = input.trim();
  if (!t) return 'about:blank';
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(t) || t.startsWith('localhost') || t.includes('://')) {
    if (!/^https?:\/\//.test(t) && !t.includes('://')) return 'https://' + t;
    return t;
  }
  const parts = t.split(/\s+/);
  const shortcuts: Record<string, string> = { g: 'google', ddg: 'duckduckgo', b: 'bing', brave: 'brave' };
  if (parts.length > 1 && shortcuts[parts[0].toLowerCase()]) {
    const eng = shortcuts[parts[0].toLowerCase()];
    return SEARCH_ENGINES[eng] + encodeURIComponent(parts.slice(1).join(' '));
  }
  if (/^[^\s]+\.[a-z]{2,}/i.test(t) && !t.includes(' ')) return 'https://' + t;
  return (SEARCH_ENGINES[engine] || SEARCH_ENGINES.google) + encodeURIComponent(t);
}

const SESSION_KEY = 'yoozD.browserSession';

export default function Browser() {
  const { tabs, activeTabId, addTab, removeTab, setActiveTab, updateTab, settings, extensions, pushToast } = useStore();
  const [input, setInput] = useState('');
  const [findOpen, setFindOpen] = useState(false);
  const [findText, setFindText] = useState('');
  const [zoom, setZoom] = useState(0);
  const engine = settings?.searchEngine || 'google';
  const webviewRef = useRef<any>(null);

  // session restore
  useEffect(() => {
    try {
      const raw = localStorage.getItem(SESSION_KEY);
      if (raw) {
        const saved = JSON.parse(raw);
        if (Array.isArray(saved) && saved.length > 0 && tabs.length === 0) {
          saved.forEach((t: any) => addTab({ id: crypto.randomUUID(), url: t.url, title: t.title || 'Restored', isLoading: false, isPrivate: !!t.isPrivate }));
          return;
        }
      }
    } catch {}
    if (tabs.length === 0) {
      addTab({ id: crypto.randomUUID(), url: 'https://www.google.com', title: 'New Tab', isLoading: false, isPrivate: false });
    }
  }, []);

  // persist session
  useEffect(() => {
    try {
      localStorage.setItem(SESSION_KEY, JSON.stringify(tabs.map(t => ({ url: t.url, title: t.title, isPrivate: t.isPrivate }))));
    } catch {}
  }, [tabs]);

  // keep the main-process tab registry in sync (used by extension APIs)
  useEffect(() => {
    window.yoozD.tabs.sync(tabs.map(t => ({ id: t.id, url: t.url, title: t.title }))).catch(() => {});
  }, [tabs]);

  const openExtPopup = async (id: string, el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    const res = await window.yoozD.extensions.openPopup({
      id,
      anchor: {
        x: Math.round(window.screenX + r.left),
        y: Math.round(window.screenY + r.top),
        width: Math.round(r.width),
        height: Math.round(r.height),
      },
    });
    if (!res.ok) pushToast({ title: 'Popup unavailable', body: res.error });
  };

  const activeTab = tabs.find(t => t.id === activeTabId);

  useEffect(() => {
    if (activeTab) setInput(activeTab.url === 'about:blank' ? '' : activeTab.url);
  }, [activeTabId]);

  useEffect(() => {
    const wv = webviewRef.current;
    if (!wv) return;
    const onNavigate = (e: any) => {
      if (activeTabId) updateTab(activeTabId, { url: e.url, isLoading: true });
      setInput(e.url);
    };
    const onDomReady = () => {
      if (activeTabId) updateTab(activeTabId, { isLoading: false });
      try { const title = wv.getTitle?.(); if (title && activeTabId) updateTab(activeTabId, { title }); } catch {}
    };
    const onStartLoading = () => { if (activeTabId) updateTab(activeTabId, { isLoading: true }); };
    const onStopLoading = () => { if (activeTabId) updateTab(activeTabId, { isLoading: false }); };
    wv.addEventListener('did-start-navigation', onNavigate);
    wv.addEventListener('dom-ready', onDomReady);
    wv.addEventListener('did-start-loading', onStartLoading);
    wv.addEventListener('did-stop-loading', onStopLoading);
    return () => {
      wv.removeEventListener('did-start-navigation', onNavigate);
      wv.removeEventListener('dom-ready', onDomReady);
      wv.removeEventListener('did-start-loading', onStartLoading);
      wv.removeEventListener('did-stop-loading', onStopLoading);
    };
  }, [activeTabId]);

  // keyboard shortcuts
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setFindOpen(true);
      }
      if (e.key === 'Escape' && findOpen) setFindOpen(false);
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [findOpen]);

  useEffect(() => {
    const wv = webviewRef.current;
    if (!wv) return;
    if (findText) wv.findInPage(findText);
    else wv.stopFindInPage('clearSelection');
  }, [findText]);

  const navigate = (url: string) => {
    const wv = webviewRef.current;
    if (wv) {
      const target = resolveInput(url, engine);
      wv.loadURL(target);
      if (activeTabId) updateTab(activeTabId, { url: target, isLoading: true });
    }
  };

  const newTab = (url = 'https://www.google.com', isPrivate = false) => {
    addTab({ id: crypto.randomUUID(), url, title: isPrivate ? 'Private Tab' : 'New Tab', isLoading: false, isPrivate });
  };

  const applyZoom = (delta: number) => {
    const wv = webviewRef.current;
    if (!wv) return;
    const next = zoom + delta;
    setZoom(next);
    try { wv.setZoomLevel(next); } catch {}
  };

  return (
    <div className="h-full flex flex-col">
      <div className="flex items-center gap-1 px-3 py-2 border-b border-[var(--border)] bg-[var(--bg-2)]">
        <button className="btn btn-ghost p-2" onClick={() => webviewRef.current?.goBack()}><ArrowLeft size={16} /></button>
        <button className="btn btn-ghost p-2" onClick={() => webviewRef.current?.goForward()}><ArrowRight size={16} /></button>
        <button className="btn btn-ghost p-2" onClick={() => webviewRef.current?.reload()}><RotateCw size={16} /></button>
        <div className="flex-1 flex items-center gap-2 bg-[var(--panel-2)] rounded-lg px-3 py-1.5 border border-[var(--border)]">
          <Globe size={14} className="text-[var(--muted)]" />
          <input
            className="flex-1 bg-transparent outline-none text-sm"
            value={input}
            onChange={e => setInput(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && navigate(input)}
            placeholder="Search or enter URL"
          />
          <button className="text-[var(--muted)] hover:text-[var(--text)]" onClick={() => navigate(input)}><Search size={14} /></button>
        </div>
        <button className="btn btn-ghost p-2" title="Zoom out" onClick={() => applyZoom(-0.5)}><ZoomOut size={16} /></button>
        <button className="btn btn-ghost p-2" title="Zoom in" onClick={() => applyZoom(0.5)}><ZoomIn size={16} /></button>
        {extensions.filter(e => e.enabled && e.manifest.ui?.popup).map(e => (
          <button
            key={e.id}
            className="btn btn-ghost p-2"
            title={`${e.manifest.name} — extension popup`}
            onClick={(ev) => openExtPopup(e.id, ev.currentTarget)}
          >
            <Puzzle size={16} />
          </button>
        ))}
        <button className="btn btn-ghost p-2" title="Private tab" onClick={() => newTab('https://www.google.com', true)}><Lock size={16} /></button>
        <button className="btn btn-primary px-3 py-1.5" onClick={() => newTab()}>New Tab</button>
      </div>

      {findOpen && (
        <div className="flex items-center gap-2 px-3 py-1.5 border-b border-[var(--border)] bg-[var(--bg-2)]">
          <input autoFocus className="input w-64" placeholder="Find in page" value={findText} onChange={e => setFindText(e.target.value)} />
          <button className="btn btn-ghost text-xs" onClick={() => webviewRef.current?.findInPage(findText, { findNext: true })}>Next</button>
          <button className="btn btn-ghost text-xs" onClick={() => webviewRef.current?.findInPage(findText, { findNext: false, forward: false })}>Prev</button>
          <button className="btn btn-ghost text-xs" onClick={() => { setFindOpen(false); setFindText(''); webviewRef.current?.stopFindInPage('clearSelection'); }}>Close</button>
        </div>
      )}

      <div className="flex items-center gap-1 px-2 py-1 border-b border-[var(--border)] bg-[var(--bg-2)] overflow-x-auto">
        {tabs.map(t => (
          <div
            key={t.id}
            onClick={() => setActiveTab(t.id)}
            className={`flex items-center gap-2 px-3 py-1.5 rounded-t-lg text-xs cursor-pointer max-w-[200px] ${activeTabId === t.id ? 'bg-[var(--panel)] text-[var(--text)]' : 'text-[var(--muted)] hover:bg-[var(--panel-2)]'}`}
          >
            {t.isPrivate && <Lock size={10} />}
            {t.isLoading && <span className="w-2 h-2 rounded-full bg-[var(--accent)] animate-pulse" />}
            <span className="truncate">{t.title || 'New Tab'}</span>
            <button onClick={(e) => { e.stopPropagation(); removeTab(t.id); }} className="hover:text-[var(--danger)]"><X size={12} /></button>
          </div>
        ))}
        <button onClick={() => newTab()} className="p-1.5 text-[var(--muted)] hover:text-[var(--text)]"><Plus size={14} /></button>
      </div>

      <div className="flex-1 relative bg-white">
        {tabs.map(t => (
          <webview
            key={t.id}
            ref={t.id === activeTabId ? webviewRef : undefined}
            src={t.url}
            partition={t.isPrivate ? 'tmp' : 'persist:yoozD'}
            style={{ position: 'absolute', inset: 0, display: t.id === activeTabId ? 'flex' : 'none', width: '100%', height: '100%' }}
            allowpopups
          />
        ))}
        {tabs.length === 0 && (
          <div className="flex items-center justify-center h-full text-[var(--muted)]">No tabs open</div>
        )}
      </div>
    </div>
  );
}
