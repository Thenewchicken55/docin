import { useId, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import type { FileMutationResult } from '../store/workspaceStore';

type FileNameFormProps = {
  initialName?: string;
  placeholder?: string;
  submitLabel: string;
  onSubmit: (name: string) => FileMutationResult;
  onSuccess: () => void;
};

export function FileNameForm({ initialName = '', placeholder = 'filename.md', submitLabel, onSubmit, onSuccess }: FileNameFormProps) {
  const [name, setName] = useState(initialName);
  const [error, setError] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const id = useId();

  return (
    <form onSubmit={(event) => {
      event.preventDefault();
      const result = onSubmit(name);
      if (!result.ok) {
        setError(result.error);
        inputRef.current?.focus();
        return;
      }
      onSuccess();
    }}>
      <label className="dialog-label" htmlFor={id}>File name (.md, .markdown or .txt)</label>
      <input
        ref={inputRef}
        id={id}
        name="filename"
        type="text"
        value={name}
        onChange={(event) => { setName(event.target.value); setError(''); }}
        placeholder={placeholder}
        className="dialog-input"
        autoFocus
        required
        autoCapitalize="none"
        spellCheck={false}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${id}-error` : undefined}
      />
      <p id={`${id}-error`} className="file-name-error" role="alert">{error}</p>
      <div className="dialog-actions">
        <Dialog.Close asChild>
          <button type="button" className="secondary-button">Cancel</button>
        </Dialog.Close>
        <button type="submit" className="primary-button">{submitLabel}</button>
      </div>
    </form>
  );
}
