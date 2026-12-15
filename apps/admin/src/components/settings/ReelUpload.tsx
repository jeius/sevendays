// #394 Task 4: the Home Reel upload surface. Idle shows a visible drop
// affordance and real keyboard chooser; a valid single JPG becomes a local
// preview with alt text before any network call. Adding starts the one
// transfer; failure keeps the preview + alt for retry/cancel; the card owns
// the file, local URL, generation and draft transitions.
import { Button } from '@sevendays/ui/components/button';
import { Label } from '@sevendays/ui/components/label';
import { Textarea } from '@sevendays/ui/components/textarea';
import { CircleAlert, CloudUpload, Info } from 'lucide-react';
import {
  type ChangeEvent,
  type DragEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type { ReelUploadControls, ReelUploadPhase } from '#/lib/reel-upload';

const useFocusLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

export type ReelUploadProps = {
  phase: ReelUploadPhase;
  previewUrl: string | null;
  fileName: string | null;
  alt: string;
  feedback: string | null;
  feedbackIsError?: boolean;
  progress: number | null;
  saving: boolean;
  atCapacity: boolean;
  controls: ReelUploadControls;
  onFiles: (files: readonly File[]) => void;
  onAltChange: (alt: string) => void;
  onAdd: () => void;
  onCancel: () => void;
  onPreviewReady: (url: string) => void;
  onPreviewError: (url: string) => void;
};

export function ReelUpload({
  phase,
  previewUrl,
  fileName,
  alt,
  feedback,
  feedbackIsError = false,
  progress,
  saving,
  atCapacity,
  controls,
  onFiles,
  onAltChange,
  onAdd,
  onCancel,
  onPreviewReady,
  onPreviewError,
}: ReelUploadProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const chooseRef = useRef<HTMLButtonElement | null>(null);
  const altRef = useRef<HTMLTextAreaElement | null>(null);
  const cancelRef = useRef<HTMLButtonElement | null>(null);
  const previousPhaseRef = useRef<ReelUploadPhase>(phase);
  const [dragActive, setDragActive] = useState(false);
  const idle = phase === 'idle';
  const busy = phase === 'transferring';
  const chooseUnavailable = saving || atCapacity;

  // #394 final review I6: phase transitions deliberately transfer focus when
  // the focused control unmounts (chooser → preview alt; preview/transfer →
  // Cancel; bind/failure/cancel → chooser) instead of dropping to <body>.
  useFocusLayoutEffect(() => {
    const previous = previousPhaseRef.current;
    const phaseChanged = previous !== phase;
    if (phaseChanged) {
      previousPhaseRef.current = phase;
    }
    if (!phaseChanged && !(phase === 'idle' && feedbackIsError)) {
      return;
    }
    const root = rootRef.current;
    const active = document.activeElement;
    const focusWasInsideOrLost =
      active === null || active === document.body || Boolean(root?.contains(active));
    if (!focusWasInsideOrLost) {
      return;
    }
    if (phase === 'preview' && previous === 'idle') {
      altRef.current?.focus();
    } else if (phase === 'transferring') {
      cancelRef.current?.focus();
    } else if (phase === 'idle') {
      chooseRef.current?.focus();
    }
  }, [phase, feedbackIsError]);

  const handleInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    const files = event.currentTarget.files ? Array.from(event.currentTarget.files) : [];
    // Reset so choosing the same file again still fires a change event.
    event.currentTarget.value = '';
    if (!idle || chooseUnavailable) {
      return;
    }
    onFiles(files);
  };
  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragActive(false);
    if (!idle || chooseUnavailable) {
      return;
    }
    const files = event.dataTransfer?.files ? Array.from(event.dataTransfer.files) : [];
    onFiles(files);
  };
  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    if (!idle || !chooseUnavailable) {
      setDragActive(true);
    }
  };

  const feedbackIcon = feedbackIsError ? (
    <CircleAlert aria-hidden='true' className='mt-0.5 size-3.5 shrink-0' />
  ) : (
    <Info aria-hidden='true' className='mt-0.5 size-3.5 shrink-0' />
  );

  return (
    <div ref={rootRef} data-testid='reel-upload' className='min-w-0'>
      <h3 className='font-semibold text-[13px]'>Upload to Reel</h3>
      <p className='mt-1.5 max-w-xl text-[13px] text-muted-foreground'>
        One JPG, up to 10 MiB. This photo won’t appear in Gallery. Alt text is required, and only
        Save publishes it.
      </p>

      {idle ? (
        <>
          <div
            role='group'
            aria-label='Upload a JPG to the reel'
            aria-disabled={atCapacity ? 'true' : undefined}
            data-testid='reel-upload-drop'
            className={`mt-3 flex min-w-0 flex-col gap-3 rounded-[14px] border border-border border-dashed bg-background/65 p-4 transition-[color,box-shadow,outline] focus-within:[outline-offset:2px] focus-within:[outline:2px_solid_var(--ring)] sm:flex-row sm:items-center ${
              dragActive ? 'border-ring bg-muted' : ''
            } ${atCapacity ? 'opacity-70' : ''}`}
            onDragEnter={handleDragOver}
            onDragOver={handleDragOver}
            onDragLeave={() => setDragActive(false)}
            onDrop={handleDrop}
          >
            <CloudUpload
              aria-hidden='true'
              className='size-6 shrink-0 text-muted-foreground sm:size-6'
            />
            <div className='min-w-0 flex-1'>
              <p className='font-medium text-[14px]'>Drop one JPG here</p>
              <p className='text-muted-foreground text-xs'>
                {atCapacity
                  ? 'The reel is full. Remove a reel photo to upload another.'
                  : 'Up to 10 MiB. This photo won’t appear in Gallery.'}
              </p>
            </div>
            <Button
              ref={chooseRef}
              type='button'
              variant='outline'
              size='sm'
              className='w-full sm:ml-auto sm:w-auto'
              disabled={chooseUnavailable}
              onClick={() => inputRef.current?.click()}
            >
              Choose file
            </Button>
          </div>
          {feedback ? (
            <p
              role={feedbackIsError ? 'alert' : 'status'}
              className={`mt-2 flex items-start gap-1.5 text-xs ${
                feedbackIsError ? 'text-destructive' : 'text-muted-foreground'
              }`}
            >
              {feedbackIcon}
              <span>{feedback}</span>
            </p>
          ) : null}
        </>
      ) : (
        <div className='mt-3 grid min-w-0 grid-cols-1 gap-3 rounded-[14px] border border-border bg-card p-3 sm:grid-cols-[minmax(108px,22%)_minmax(0,1fr)] sm:gap-5 sm:p-4'>
          <figure className='grid min-w-0 content-start gap-1.5'>
            <div className='flex h-[132px] items-center justify-center overflow-hidden rounded-[10px] bg-muted sm:h-[164px]'>
              {previewUrl ? (
                <img
                  key={previewUrl}
                  src={previewUrl}
                  alt='Selected JPG preview'
                  className='max-h-full max-w-full object-contain'
                  onLoad={() => onPreviewReady(previewUrl)}
                  onError={() => onPreviewError(previewUrl)}
                />
              ) : (
                <CloudUpload aria-hidden='true' className='size-5 text-muted-foreground' />
              )}
            </div>
            <figcaption className='break-words text-muted-foreground text-xs'>
              {fileName ?? 'Selected photo'}
            </figcaption>
          </figure>
          <div className='min-w-0'>
            <Label htmlFor='reelUploadAlt' className='font-medium text-[13px]'>
              Alt text <span className='font-normal text-muted-foreground'>(required)</span>
            </Label>
            <p id='reelUploadAltHelp' className='mt-0.5 text-muted-foreground text-xs'>
              Briefly describe the photo for people who can’t see it.
            </p>
            <Textarea
              ref={altRef}
              id='reelUploadAlt'
              value={alt}
              disabled={busy || saving}
              aria-describedby='reelUploadAltHelp'
              placeholder='Describe this photo'
              className='mt-1.5 min-h-16 text-sm'
              onChange={(event) => onAltChange(event.target.value)}
            />
            {progress !== null ? (
              <progress
                value={progress}
                max={100}
                aria-label='Upload progress'
                className='mt-2 block h-1.5 w-full accent-primary'
              />
            ) : null}
            {feedback ? (
              <p
                role={feedbackIsError ? 'alert' : 'status'}
                className={`mt-2 flex items-start gap-1.5 text-xs ${
                  feedbackIsError ? 'text-destructive' : 'text-muted-foreground'
                }`}
              >
                {feedbackIcon}
                <span>{feedback}</span>
              </p>
            ) : null}
            <div className='mt-3 flex flex-wrap gap-2 [&>button]:flex-1 sm:[&>button]:flex-none'>
              <Button
                ref={cancelRef}
                type='button'
                variant='outline'
                size='sm'
                disabled={saving}
                onClick={onCancel}
              >
                Cancel
              </Button>
              {busy ? (
                <Button type='button' size='sm' disabled>
                  Uploading…
                </Button>
              ) : (
                <Button
                  type='button'
                  size='sm'
                  disabled={!controls.canAdd || saving}
                  onClick={onAdd}
                >
                  {phase === 'failed' ? 'Retry' : 'Add to reel'}
                </Button>
              )}
            </div>
          </div>
        </div>
      )}

      <input
        ref={inputRef}
        type='file'
        accept='image/jpeg'
        className='sr-only'
        aria-label='Choose a photo to upload to the reel'
        tabIndex={-1}
        disabled={!idle || saving || atCapacity}
        onChange={handleInputChange}
      />
    </div>
  );
}
