import { useEffect, useId, useState } from 'react';

const MAX_SOURCE_LENGTH = 20_000;
const MAX_EDGES = 400;
const MAX_CACHE_ENTRIES = 20;
const RENDER_DEBOUNCE_MS = 140;
const FORBIDDEN_SVG_TAGS = ['a', 'animate', 'animatemotion', 'animatetransform', 'embed', 'foreignobject', 'iframe', 'object', 'script', 'set'];

type Theme = 'dark' | 'light';
type MermaidModule = typeof import('mermaid')['default'];
type DOMPurifyModule = typeof import('dompurify')['default'];
type RenderState = {
  key: string;
  status: 'loading' | 'ready' | 'error';
  svg?: string;
  message?: string;
};

let mermaidPromise: Promise<MermaidModule> | undefined;
let domPurifyPromise: Promise<DOMPurifyModule> | undefined;
let renderQueue: Promise<void> = Promise.resolve();
let renderSequence = 0;
const renderCache = new Map<string, Promise<string>>();
let svgHooksInstalled = false;

function isExternalReference(value: string): boolean {
  return [...value.matchAll(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)/gi)]
    .some(match => !(match[1] ?? match[2] ?? match[3] ?? '').trim().startsWith('#'));
}

function installSvgHooks(DOMPurify: DOMPurifyModule): void {
  if (svgHooksInstalled) return;
  svgHooksInstalled = true;

  DOMPurify.addHook('uponSanitizeAttribute', (_node, data) => {
    const name = data.attrName.toLowerCase();
    const value = data.attrValue.trim();
    if ((name === 'href' || name === 'xlink:href') && !/^#[\w:.-]+$/.test(value)) {
      data.keepAttr = false;
    }
    if (name === 'style' && (/@import/i.test(value) || isExternalReference(value))) {
      data.keepAttr = false;
    }
  });

  DOMPurify.addHook('uponSanitizeElement', (node, data) => {
    if (data.tagName.toLowerCase() === 'style') {
      const css = node.textContent ?? '';
      if (/@import/i.test(css) || isExternalReference(css)) data.allowedTags[data.tagName] = false;
    }
  });
}

function loadDOMPurify(): Promise<DOMPurifyModule> {
  if (!domPurifyPromise) {
    domPurifyPromise = import('dompurify').then(module => module.default);
  }
  return domPurifyPromise;
}

async function sanitizeSvg(svg: string): Promise<string> {
  const DOMPurify = await loadDOMPurify();
  installSvgHooks(DOMPurify);
  return DOMPurify.sanitize(svg, {
    USE_PROFILES: { svg: true, svgFilters: false },
    ADD_TAGS: ['use'],
    FORBID_TAGS: FORBIDDEN_SVG_TAGS,
    FORBID_ATTR: ['onbegin', 'onend', 'onload'],
    ALLOW_DATA_ATTR: false,
  }) as string;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function rebaseSvgIds(svg: string, instanceId: string): string {
  const document = new DOMParser().parseFromString(svg, 'image/svg+xml');
  const root = document.documentElement;
  if (root.localName !== 'svg') throw new Error('The diagram renderer returned invalid SVG.');

  const elements = [root, ...Array.from(root.querySelectorAll('*'))];
  const ids = new Map<string, string>();
  for (const element of elements) {
    const id = element.getAttribute('id');
    if (id) ids.set(id, `docin-${instanceId}-${id}`);
  }

  const updateReferences = (value: string): string => {
    let updated = value.replace(/url\(#([^)]+)\)/g, (match, id: string) => {
      const replacement = ids.get(id);
      return replacement ? `url(#${replacement})` : match;
    });
    for (const [oldId, newId] of ids) {
      const idReference = new RegExp(`(^|[^\\w-])#${escapeRegExp(oldId)}(?![\\w-])`, 'g');
      updated = updated.replace(idReference, (_match, prefix: string) => `${prefix}#${newId}`);
    }
    return updated;
  };

  for (const element of elements) {
    for (const attribute of Array.from(element.attributes)) {
      if (attribute.name === 'id') {
        const replacement = ids.get(attribute.value);
        if (replacement) element.setAttribute('id', replacement);
      } else if (attribute.name === 'href' || attribute.name === 'xlink:href') {
        const replacement = ids.get(attribute.value.slice(1));
        if (attribute.value.startsWith('#') && replacement) element.setAttribute(attribute.name, `#${replacement}`);
      } else if (attribute.name === 'aria-labelledby' || attribute.name === 'aria-describedby') {
        element.setAttribute(attribute.name, attribute.value.split(/\s+/).map(id => ids.get(id) ?? id).join(' '));
      } else if (attribute.value.includes('url(')) {
        element.setAttribute(attribute.name, updateReferences(attribute.value));
      }
    }

    if (element.localName === 'style' && element.textContent) {
      element.textContent = updateReferences(element.textContent);
    }
  }

  return new XMLSerializer().serializeToString(root);
}

function loadMermaid(): Promise<MermaidModule> {
  if (!mermaidPromise) {
    mermaidPromise = import('mermaid').then(module => module.default).catch(() => {
      throw new Error('The local Mermaid renderer could not be loaded. The source remains available below.');
    });
  }
  return mermaidPromise;
}

function validateSource(source: string): string | undefined {
  if (source.length > MAX_SOURCE_LENGTH) {
    return `This diagram is too large to render (maximum ${MAX_SOURCE_LENGTH.toLocaleString()} characters).`;
  }
  const edges = source.match(/-->>|->>|-->|-.->|==>|---|--x|--o|<--|<->|-\)|--\)/g)?.length ?? 0;
  if (edges > MAX_EDGES) {
    return `This diagram has too many edges to render (maximum ${MAX_EDGES}).`;
  }
  if (/%%\s*\{/i.test(source)) {
    return 'Mermaid configuration directives are disabled in preview. Remove the directive to render this diagram.';
  }
  return undefined;
}

function renderOnce(source: string, theme: Theme, renderId: string): Promise<string> {
  const pending = renderQueue.then(async () => {
    const mermaid = await loadMermaid();
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      htmlLabels: false,
      theme: theme === 'dark' ? 'dark' : 'default',
      secure: ['securityLevel', 'startOnLoad', 'htmlLabels', 'flowchart.htmlLabels'],
      flowchart: { htmlLabels: false },
    });
    try {
      const { svg } = await mermaid.render(renderId, source);
      return await sanitizeSvg(svg);
    } finally {
      document.getElementById(renderId)?.remove();
    }
  });
  renderQueue = pending.then(() => undefined, () => undefined);
  return pending;
}

function renderDiagram(source: string, theme: Theme, instanceId: string): Promise<string> {
  const key = JSON.stringify([theme, source]);
  let svg = renderCache.get(key);
  if (!svg) {
    const renderId = `docin-mermaid-render-${++renderSequence}`;
    svg = renderOnce(source, theme, renderId);
    renderCache.set(key, svg);
    if (renderCache.size > MAX_CACHE_ENTRIES) {
      const oldest = renderCache.keys().next().value;
      if (oldest) renderCache.delete(oldest);
    }
  }
  return svg.then(result => rebaseSvgIds(result, instanceId));
}

function currentTheme(): Theme {
  return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
}

export function MermaidDiagram({ source }: { source: string }) {
  const reactId = useId();
  const instanceId = `diagram-${reactId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const [theme, setTheme] = useState<Theme>(currentTheme);
  const key = JSON.stringify([theme, source]);
  const [state, setState] = useState<RenderState>({ key: '', status: 'loading' });
  const validationMessage = validateSource(source);

  useEffect(() => {
    const observer = new MutationObserver(() => setTheme(currentTheme()));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    let cancelled = false;
    if (validationMessage) return;
    const timer = window.setTimeout(() => {
      void renderDiagram(source, theme, instanceId).then(svg => {
        if (!cancelled) setState({ key, status: 'ready', svg });
      }).catch(error => {
        if (!cancelled) {
          setState({
            key,
            status: 'error',
            message: error instanceof Error && error.message.startsWith('The local Mermaid renderer')
              ? error.message
              : 'Mermaid could not render this diagram. Its source is preserved below.',
          });
        }
      });
    }, RENDER_DEBOUNCE_MS);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [instanceId, key, source, theme, validationMessage]);

  const activeState = validationMessage
    ? { key, status: 'error' as const, message: validationMessage }
    : state.key === key ? state : { key, status: 'loading' as const };

  return (
    <figure className="md-mermaid" contentEditable={false}>
      {activeState.status === 'ready' && activeState.svg && (
        <div
          className="md-mermaid-svg"
          role="group"
          aria-label="Rendered Mermaid diagram"
          dangerouslySetInnerHTML={{ __html: activeState.svg }}
        />
      )}
      {activeState.status === 'loading' && <p className="md-mermaid-status" role="status">Rendering Mermaid diagram…</p>}
      {activeState.status === 'error' && <p className="md-mermaid-status" role="status">{activeState.message}</p>}
      <details className="md-mermaid-source">
        <summary>View Mermaid source</summary>
        <pre><code>{source}</code></pre>
      </details>
    </figure>
  );
}
