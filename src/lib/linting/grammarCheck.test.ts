import { describe, expect, it } from 'vitest';
import { checkGrammar } from './grammarCheck';

describe('checkGrammar', () => {
  it('reports common grammar mistakes with their line numbers', () => {
    const markdown = [
      'This is is a repeated word.',
      'We could of shipped it.',
      'There are alot of files.',
      'That is a apple and an banana.',
      'This is more then enough.',
      'Its a problem and it\'s own fault.',
      'Your welcome to bring you\'re own laptop.',
      'He don\'t know and we was late.',
      'We should loose control.',
      'Hello ,world; this is wrong , too.',
    ].join('\n');

    const errors = checkGrammar(markdown);
    const messages = errors.map(error => error.message);

    expect(errors.every(error => error.type === 'grammar')).toBe(true);
    expect(messages).toEqual(expect.arrayContaining([
      'Repeated word "is". Remove the duplicate.',
      'Use "could have" instead of "could of".',
      'Use "a lot" instead of "alot".',
      'Use "an" before "apple".',
      'Use "a" before "banana".',
      'Use "than" instead of "then" after "more".',
      'Use "it\'s" (it is / it has) instead of "its a".',
      'Use "its own" (possessive) instead of "it\'s own".',
      'Use "you\'re" instead of "your welcome".',
      'Use "your" (possessive) instead of "you\'re own".',
      'Use "doesn\'t" with "He".',
      'Use "were" with "we".',
      'Use "lose" for the verb; "loose" means not tight.',
      'Add a space after ",".',
    ]));
    expect(errors.find(error => error.message.includes('Repeated word'))?.line).toBe(1);
    expect(errors.find(error => error.message.includes('could have'))?.line).toBe(2);
  });

  it('does not flag correct phrases or acronyms', () => {
    const markdown = [
      'An hour passed; a university course starts in an hour.',
      'Use an HTML file and a user with an API key.',
      'It is a unique idea that runs fast.',
      'These loose files are fine.',
      'Lose the key, then save it.',
    ].join('\n');

    expect(checkGrammar(markdown)).toEqual([]);
  });

  it('ignores fenced code, inline code, links, URLs and table separators', () => {
    const markdown = [
      '```md',
      'This is is wrong and we could of done it.',
      '```',
      '',
      'Use `the the` and [a link](https://example.com/a,b) safely.',
      '',
      'Visit https://example.com/alot and keep it as is.',
      '',
      '| Column | Value |',
      '| --- | --- |',
      '| ```text``` | ok |',
    ].join('\n');

    expect(checkGrammar(markdown)).toEqual([]);
  });
});
