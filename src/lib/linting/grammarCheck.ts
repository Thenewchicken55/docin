import type { LintError } from './referenceParser';
import { stripFencedCodeBlocks } from '../images/imageSupport';

type Rule = {
  pattern: RegExp;
  message: (match: RegExpExecArray) => string;
  ignore?: (match: RegExpExecArray, line: string) => boolean;
};

const VOWEL_SOUND_EXCEPTIONS = /^(?:uni|use|usu|uti|eu|one|once|ubiq|ukr)/i;
const SILENT_H_EXCEPTIONS = /^(?:hour|honest|honor|honour|heir)/i;
const NUMBER_COMMA = /\d,\d/;

const rules: Rule[] = [
  {
    pattern: /\b([A-Za-z][A-Za-z']*)\s+\1\b/gi,
    message: match => `Repeated word "${match[1]}". Remove the duplicate.`,
  },
  {
    pattern: /\b(could|would|should|must|might)\s+of\b/gi,
    message: match => `Use "${match[1]} have" instead of "${match[1]} of".`,
  },
  {
    pattern: /\balot\b/gi,
    message: () => 'Use "a lot" instead of "alot".',
  },
  {
    pattern: /\b(a)\s+([aeiou][a-z]*)\b/gi,
    message: match => `Use "an" before "${match[2]}".`,
    ignore: match => VOWEL_SOUND_EXCEPTIONS.test(match[2]),
  },
  {
    pattern: /\b(an)\s+([bcdfghjklmnpqrstvwxyz][a-z]*)\b/gi,
    message: match => `Use "a" before "${match[2]}".`,
    // Keep acronyms such as "an HTML file" and silent-h words such as "an hour".
    ignore: match => SILENT_H_EXCEPTIONS.test(match[2]) || /^[A-Z]{2,}/.test(match[2]) || /^[A-Z][a-z]*[A-Z]/.test(match[2]),
  },
  {
    pattern: /\b(an)\s+((?:uni|use|usu|uti|eu|one|once|ubiq|ukr)[a-z]*)\b/gi,
    message: match => `Use "a" before "${match[2]}".`,
  },
  {
    pattern: /\b(could|can|would|should|might)\s+care\s+less\b/gi,
    message: match => `Use "${match[1]}n't care less" (or "could care less" only when you mean it).`,
    ignore: match => match[1].toLowerCase() === 'could' ? false : true,
  },
  {
    pattern: /\b(more|less|better|worse|rather|other|greater|fewer|larger|smaller|faster|slower|older|younger|higher|lower|sooner|longer|shorter)\s+then\b/gi,
    message: match => `Use "than" instead of "then" after "${match[1]}".`,
  },
  {
    pattern: /\b(he|she|it)\s+don't\b/gi,
    message: match => `Use "doesn't" with "${match[1]}".`,
  },
  {
    pattern: /\b(we|you|they)\s+was\b/gi,
    message: match => `Use "were" with "${match[1]}".`,
  },
  {
    pattern: /\bI\s+is\b/g,
    message: () => 'Use "I am" instead of "I is".',
  },
  {
    pattern: /\bits\s+(a|an|not|been)\b/gi,
    message: match => `Use "it's" (it is / it has) instead of "its ${match[1]}".`,
  },
  {
    pattern: /\bit's\s+own\b/gi,
    message: () => 'Use "its own" (possessive) instead of "it\'s own".',
  },
  {
    pattern: /\byour\s+(welcome|not)\b/gi,
    message: match => `Use "you're" instead of "your ${match[1]}".`,
  },
  {
    pattern: /\byou're\s+(own|name|file|project|document|workspace)\b/gi,
    message: match => `Use "your" (possessive) instead of "you're ${match[1]}".`,
  },
  {
    pattern: /\bloose\s+(the|a|an|your|my|its|control|weight)\b/gi,
    message: () => 'Use "lose" for the verb; "loose" means not tight.',
  },
  {
    pattern: /\s+([,;:!?])(?=\s|$)/g,
    message: match => `Remove the space before "${match[1]}".`,
  },
  {
    pattern: /,([A-Za-z])/g,
    message: () => 'Add a space after ",".',
    ignore: match => NUMBER_COMMA.test(match[0]),
  },
];

/** Masks inline code, link destinations and URLs while keeping column positions stable. */
function maskIgnoredSpans(line: string): string {
  const mask = (text: string) => text.replace(/[^\n]/g, ' ');
  return line
    .replace(/`[^`]*`/g, mask)
    .replace(/\]\([^)]*\)/g, match => `]${mask(match.slice(1))}`)
    .replace(/\bhttps?:\/\/\S+/gi, mask)
    .replace(/<[^>]+>/g, mask);
}

/** Local, deterministic grammar/style checks for Markdown prose. */
export function checkGrammar(markdown: string): LintError[] {
  const errors: LintError[] = [];
  const lines = stripFencedCodeBlocks(markdown).split(/\r?\n/);

  lines.forEach((rawLine, index) => {
    // Skip table delimiter rows and bare HTML/markdown link definitions.
    if (/^\s*\|?[\s:|-]+\|[\s:|-]*$/.test(rawLine) && rawLine.includes('-')) return;
    if (/^\s*\[[^\]]+\]:\s*\S+/.test(rawLine)) return;
    const line = maskIgnoredSpans(rawLine);
    if (!line.trim()) return;

    for (const rule of rules) {
      rule.pattern.lastIndex = 0;
      let match = rule.pattern.exec(line);
      while (match) {
        if (!rule.ignore?.(match, line)) {
          errors.push({
            type: 'grammar',
            reference: match[0].trim(),
            line: index + 1,
            message: rule.message(match),
          });
        }
        if (match[0].length === 0) rule.pattern.lastIndex += 1;
        match = rule.pattern.exec(line);
      }
    }
  });

  return errors;
}
