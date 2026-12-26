import { useEffect, useRef, type ReactNode } from 'react';
import { Close } from './icons';

/** Details that would crowd the chat, pulled up from the bottom of the screen. */
export function Sheet({ title, close, onClose, children }: { title: string; close: string; onClose: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  return (
    <dialog
      ref={dialog}
      aria-label={title}
      onClose={onClose}
      // A tap that lands on the dialog itself, not its content, is on the backdrop.
      onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()}
      className="mx-auto mt-auto mb-0 max-h-[85dvh] w-full max-w-2xl overflow-y-auto overscroll-contain rounded-t-2xl bg-white text-ink backdrop:bg-ink/30 sm:mb-auto sm:rounded-2xl"
    >
      <div className="px-5 pt-3 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        <header className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">{title}</h2>
          <button aria-label={close} className="-mr-2.5 grid size-11 place-items-center" onClick={() => dialog.current?.close()}>
            <Close />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
}
