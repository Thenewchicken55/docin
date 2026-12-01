import { isApplePlatform } from './platform';

type Binding = { key: string; shift?: boolean; alt?: boolean };

const bindings = {
  newFile: { key: 'n' },
  save: { key: 's' },
  palette: { key: 'p', shift: true },
  sidebar: { key: 'b' },
  edit: { key: '1' },
  preview: { key: '2' },
  split: { key: '3' },
  undo: { key: 'z' },
  redo: { key: 'y' },
  find: { key: 'f' },
  replace: { key: 'h' },
  increaseFont: { key: '=' },
  decreaseFont: { key: '-' },
  help: { key: '/', shift: true },
} satisfies Record<string, Binding>;

export type Shortcut = keyof typeof bindings;

function bindingFor(command: Shortcut, apple: boolean): Binding {
  if (apple && command === 'replace') return { key: 'f', alt: true };
  if (apple && command === 'redo') return { key: 'z', shift: true };
  return bindings[command];
}

export function shortcutLabel(command: Shortcut, apple = isApplePlatform()) {
  const binding = bindingFor(command, apple);
  const modifiers = apple
    ? ['⌘', ...(binding.alt ? ['⌥'] : []), ...(binding.shift ? ['⇧'] : [])]
    : ['Ctrl', ...(binding.alt ? ['Alt'] : []), ...(binding.shift ? ['Shift'] : [])];
  return [...modifiers, binding.key.toUpperCase()].join(apple ? '' : '+');
}

export function codeMirrorShortcut(command: Shortcut, apple = isApplePlatform()) {
  const binding = bindingFor(command, apple);
  return ['Mod', ...(binding.alt ? ['Alt'] : []), ...(binding.shift ? ['Shift'] : []), binding.key].join('-');
}

export function matchesShortcut(event: KeyboardEvent, command: Shortcut, apple = isApplePlatform()) {
  const binding = bindingFor(command, apple);
  let key = event.key.toLowerCase();
  if (command === 'increaseFont' && key === '+') key = '=';
  if (command === 'help' && key === '?') key = '/';
  return (event.metaKey || event.ctrlKey) && key === binding.key
    && event.altKey === Boolean(binding.alt)
    && (command === 'increaseFont' || event.shiftKey === Boolean(binding.shift));
}
