export type ImageEntry = {
  src: string;
  alt: string;
  caption: string;
  figureNumber: number;
};

export type FigureCaption = {
  figureNumber: number;
  caption: string;
};

export function isSafeImageSource(source: string): boolean {
  const value = source.trim();
  if (!value || /[\r\n\\]/.test(value) || value.startsWith('//')) {
    return false;
  }

  const scheme = value.match(/^([a-z][a-z\d+.-]*):/i)?.[1]?.toLowerCase();
  if (!scheme) {
    return !value.startsWith('#');
  }
  if (scheme !== 'http' && scheme !== 'https') {
    return false;
  }

  try {
    const url = new URL(value);
    return url.protocol === `${scheme}:` && Boolean(url.hostname);
  } catch {
    return false;
  }
}

export function stripFencedCodeBlocks(markdown: string): string {
  let fence: { character: string; length: number } | null = null;

  return markdown
    .split(/\r?\n/)
    .map(line => {
      const marker = line.match(/^ {0,3}(`{3,}|~{3,})/);
      if (!fence && marker) {
        fence = { character: marker[1][0], length: marker[1].length };
        return '';
      }

      if (fence) {
        const closingFence = new RegExp(`^ {0,3}${fence.character}{${fence.length},}\\s*$`);
        if (closingFence.test(line)) {
          fence = null;
        }
        return '';
      }

      return line;
    })
    .join('\n');
}

export function extractFigureCaptions(markdown: string): FigureCaption[] {
  const captions: FigureCaption[] = [];

  stripFencedCodeBlocks(markdown).split(/\r?\n/).forEach(line => {
    // Markdig figure caption: the closing ^^^ marker owns the caption line.
    const markdig = /^\^{3,}\s+Figure\s+(\d+):\s*(.*?)\s*$/.exec(line);
    if (markdig) {
      captions.push({
        figureNumber: Number.parseInt(markdig[1], 10),
        caption: markdig[2].replace(/\\([\\`*_{}[\]()#+\-.!>|~])/g, '$1').trim(),
      });
      return;
    }

    const captionPattern = /\*Figure\s+(\d+):\s*((?:\\.|[^*\\])*)(?:\*|$)/g;
    let match = captionPattern.exec(line);
    while (match) {
      captions.push({
        figureNumber: Number.parseInt(match[1], 10),
        caption: match[2].replace(/\\([\\`*_{}[\]()#+\-.!>|~])/g, '$1').trim(),
      });
      match = captionPattern.exec(line);
    }
  });

  return captions;
}

export function createImageEntry(src: string, alt: string, markdown = '', caption = alt): ImageEntry {
  const lastFigureNumber = extractFigureCaptions(markdown)
    .reduce((max, item) => Math.max(max, item.figureNumber), 0);
  const figureNumber = lastFigureNumber + 1;

  return {
    src,
    alt,
    caption: `Figure ${figureNumber}: ${caption}`,
    figureNumber,
  };
}

function escapeMarkdownText(value: string): string {
  return value
    .replace(/([\\[\]])/g, '\\$1')
    .replace(/([`*_{}()#+\-.!>|~])/g, '\\$1')
    .replace(/[\r\n]+/g, ' ');
}

export function renderImageEntry(entry: ImageEntry): string {
  const alt = escapeMarkdownText(entry.alt);
  const src = entry.src.trim().replace(/\\/g, '%5C').replace(/</g, '%3C').replace(/>/g, '%3E').replace(/\s/g, '%20');
  const caption = escapeMarkdownText(entry.caption);
  // Markdig Figures extension: fenced ^^^ block with the caption after the closing marker.
  return `^^^\n![${alt}](<${src}>)\n^^^ ${caption}`;
}
