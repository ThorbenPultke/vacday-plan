import type { ComponentChildren } from 'preact';
import { useId, useLayoutEffect, useRef } from 'preact/hooks';
import { t } from './i18n.ts';

const paths = {
  plus: 'M12 5v14M5 12h14',
  close: 'M6 6l12 12M18 6L6 18',
  left: 'M15 5l-7 7 7 7',
  right: 'M9 5l7 7-7 7',
  edit: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4',
  calendar: 'M4 6h16v14H4zM4 10.500h16M8 3v4M16 3v4',
  list: 'M9 6h11M9 12h11M9 18h11M4.500 6h.01M4.500 12h.01M4.500 18h.01',
  export: 'M12 15V4M8 8l4-4 4 4M5 12v7h14v-7',
};

export const Icon = ({ name }: { name: keyof typeof paths }) => (
  <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
    <path d={paths[name]} />
  </svg>
);

interface DialogProps {
  title: string;
  onClose: () => void;
  children: ComponentChildren;
}

/** A modal dialog that is open for as long as it is rendered. */
export function Dialog({ title, onClose, children }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  // Before the next frame, so that nothing typed right after a click gets lost.
  useLayoutEffect(() => ref.current?.showModal(), []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={id}
      onCancel={(event) => {
        // Also sent by file inputs and the like inside of the dialog.
        if (event.target !== ref.current) return;
        event.preventDefault();
        onClose();
      }}
    >
      <header>
        <h2 id={id}>{title}</h2>
        <button type="button" class="round" aria-label={t.close} onClick={onClose}>
          <Icon name="close" />
        </button>
      </header>
      {children}
    </dialog>
  );
}

interface PillProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  color?: number;
  /** For an option of something else, less prominent than that. */
  small?: boolean;
  children: ComponentChildren;
}

/** A checkbox in the shape of a pill, for picking some of a few things with one click each. */
export const Pill = ({ checked, onChange, color, small, children }: PillProps) => (
  <label class={small ? 'pill small' : 'pill'} data-color={color}>
    <input type="checkbox" checked={checked} onChange={() => onChange(!checked)} />
    {children}
  </label>
);

export const toggle = <T,>(list: T[], item: T) =>
  list.includes(item) ? list.filter((other) => other !== item) : [...list, item];
