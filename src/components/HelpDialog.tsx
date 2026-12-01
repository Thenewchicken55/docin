import * as Dialog from '@radix-ui/react-dialog';
import { version } from '../../package.json';
import { shortcutLabel, type Shortcut } from '../lib/shortcuts';

export type HelpSection = 'shortcuts' | 'about';

const shortcutActions: [Shortcut, string][] = [
  ['newFile', 'New file'], ['save', 'Save project'], ['palette', 'Command palette'],
  ['undo', 'Undo'], ['redo', 'Redo'], ['find', 'Find'], ['replace', 'Replace'],
  ['edit', 'Edit mode'], ['preview', 'Preview mode'], ['split', 'Split mode'],
  ['sidebar', 'Toggle sidebar'], ['increaseFont', 'Increase font size'],
  ['decreaseFont', 'Decrease font size'], ['help', 'Keyboard shortcuts'],
];

export function HelpDialog({ section, onClose }: { section: HelpSection | null; onClose: () => void }) {
  return (
    <Dialog.Root open={section !== null} onOpenChange={open => { if (!open) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-backdrop" />
        <Dialog.Content className="dialog-content">
          <Dialog.Title>{section === 'shortcuts' ? 'Keyboard Shortcuts' : 'About Docin'}</Dialog.Title>
          <Dialog.Description className="dialog-description">
            {section === 'shortcuts' ? 'Application shortcuts apply outside dialogs and form fields.' : `Docin version ${version}`}
          </Dialog.Description>
          {section === 'shortcuts' ? (
            <table className="shortcut-table">
              <thead><tr><th>Action</th><th>Shortcut</th></tr></thead>
              <tbody>{shortcutActions.map(([command, label]) => (
                <tr key={command}><td>{label}</td><td><kbd>{shortcutLabel(command)}</kbd></td></tr>
              ))}</tbody>
            </table>
          ) : (
            <p>
              A local-first documentation workspace. MIT License. Copyright Elia Albaba.
              {' '}<a href="https://github.com/Thenewchicken55/docin" target="_blank" rel="noopener noreferrer">Source code</a>
            </p>
          )}
          <div className="dialog-actions">
            <Dialog.Close asChild><button type="button" className="secondary-button">Close</button></Dialog.Close>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
