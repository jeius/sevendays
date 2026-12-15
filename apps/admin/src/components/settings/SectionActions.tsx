// #394: one sticky action header per Settings editor. It owns the Discard
// confirmation only; each editor owns its own values, readiness and
// mutation. The header stays inside its section, below the h-14 admin bar,
// so the outgoing section's actions leave with it instead of stacking over
// the next editor.
import { Button } from '@sevendays/ui/components/button';
import { toast } from '@sevendays/ui/components/sonner';
import { useEffect, useRef, useState } from 'react';
import { GuardedConfirm, PendingSpinner } from '#/components/cms/shared';
import { SAVING_LABEL } from '#/lib/save-contract';

// One feedback toast slot per section so opening that section's destructive
// confirmation can dismiss its outstanding error/success toast instead of
// letting the mobile toast dock cover the confirmation controls.
export const SECTION_FEEDBACK_ID = {
  Site: 'section-site-feedback',
  'Homepage Reel': 'section-homepage-reel-feedback',
} as const;

const DISCARD_COPY: Record<'Site' | 'Homepage Reel', { title: string; description: string }> = {
  Site: {
    title: 'Discard Site changes?',
    description:
      'This restores the last saved Site settings. Your Homepage Reel changes will stay as they are.',
  },
  'Homepage Reel': {
    title: 'Discard Homepage Reel changes?',
    description:
      'This restores the last saved photos, order and framing, and cancels any upload. Gallery photos and Site edits stay unchanged.',
  },
};

const HEADING_ID: Record<'Site' | 'Homepage Reel', string> = {
  Site: 'site-section-heading',
  'Homepage Reel': 'homepage-reel-section-heading',
};

export function SectionActions({
  title,
  dirty,
  canSave,
  saving,
  onSave,
  onDiscard,
}: {
  title: 'Site' | 'Homepage Reel';
  dirty: boolean;
  canSave: boolean;
  saving: boolean;
  onSave: () => void;
  onDiscard: () => void;
}) {
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [dialogCloseTick, setDialogCloseTick] = useState(0);
  const discardButtonRef = useRef<HTMLButtonElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const restoreFocusRef = useRef(false);

  // biome-ignore lint/correctness/useExhaustiveDependencies: the close tick reruns this after the dialog finishes exiting
  useEffect(() => {
    if (!restoreFocusRef.current) {
      return;
    }
    restoreFocusRef.current = false;
    const trigger = discardButtonRef.current;
    if (trigger && !trigger.disabled) {
      trigger.focus();
    } else {
      headingRef.current?.focus();
    }
  }, [dialogCloseTick]);

  return (
    <header
      data-section-actions=''
      data-section-title={title}
      className='sticky top-14 z-[5] -mx-1 mb-0 flex flex-wrap items-center justify-between gap-2.5 bg-background py-[13px] md:mx-0 md:py-4'
    >
      <div className='flex w-full min-w-0 flex-wrap items-center justify-between gap-x-1.5 gap-y-1 md:w-auto md:flex-col md:items-start'>
        <h2
          ref={headingRef}
          id={HEADING_ID[title]}
          tabIndex={-1}
          className='font-semibold text-base leading-[1.35] tracking-tight outline-none min-[370px]:text-lg'
        >
          {title}
        </h2>
        <span
          role='status'
          className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-border px-2 py-0.5 font-medium text-xs max-[370px]:gap-1 max-[370px]:px-1.5 ${
            dirty ? 'text-foreground' : 'text-muted-foreground'
          }`}
        >
          <span
            aria-hidden='true'
            className={`size-1.5 rounded-full ${dirty ? 'bg-primary' : 'bg-muted-foreground'}`}
          />
          {dirty ? 'Unsaved changes' : 'Saved'}
        </span>
      </div>
      <div className='ml-auto flex w-full items-center gap-2 max-[370px]:gap-1.5 md:w-auto [&>button]:min-h-11 [&>button]:min-w-[94px] [&>button]:flex-1 md:[&>button]:min-h-10 md:[&>button]:flex-none'>
        <Button
          ref={discardButtonRef}
          type='button'
          variant='outline'
          size='sm'
          disabled={!dirty || saving}
          aria-haspopup='dialog'
          onClick={() => {
            // A toast on the mobile bottom dock (from either section) must
            // never cover this confirmation's Keep editing / Discard controls.
            toast.dismiss();
            setConfirmDiscard(true);
          }}
        >
          Discard
        </Button>
        <Button
          type='button'
          size='sm'
          disabled={!dirty || saving || !canSave}
          aria-busy={saving}
          onClick={onSave}
        >
          {saving ? <PendingSpinner /> : null}
          {saving ? SAVING_LABEL : 'Save'}
        </Button>
      </div>
      <GuardedConfirm
        title={DISCARD_COPY[title].title}
        description={DISCARD_COPY[title].description}
        confirmLabel='Discard changes'
        cancelLabel='Keep editing'
        busyLabel='Discarding…'
        pending={false}
        blockers={[]}
        open={confirmDiscard}
        onOpenChange={(open) => {
          if (!open) {
            restoreFocusRef.current = true;
            setDialogCloseTick((tick) => tick + 1);
          }
          setConfirmDiscard(open);
        }}
        onConfirm={() => {
          setConfirmDiscard(false);
          onDiscard();
        }}
      />
    </header>
  );
}
