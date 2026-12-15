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
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type { ReelUploadControls, ReelUploadPhase } from '#/lib/reel-upload';

const useFocusLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

export type ReelUploadProps = {
  boundFramingRef: RefObject<HTMLButtonElement | null>;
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
  boundFramingRef,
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
  const capacityRef = useRef<HTMLParagraphElement>(null);
  const ownedFocus = useRef(false);
  const altRef = useRef<HTMLTextAreaElement | null>(null);
  const cancelRef = useRef<HTMLButtonElement | null>(null);
  const previousPhaseRef = useRef<ReelUploadPhase>(phase);
  const [dragActive, setDragActive] = useState(false);
  const idle = phase === 'idle';
  const busy = phase === 'transferring';
  const chooseUnavailable = saving || atCapacity;

  // A removed control can leave focus on body. Only restore it if the
  // upload still owned focus, not if the user tabbed away during a PUT.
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
      root?.contains(active) || (ownedFocus.current && (!active || active === document.body));
    if (!focusWasInsideOrLost) {
      return;
    }
    if (phase === 'preview' && previous === 'idle') {
      altRef.current?.focus();
    } else if (phase === 'transferring') {
      cancelRef.current?.focus();
    } else if (phase === 'idle' && atCapacity) {
      // The exact newly bound row, not the last row by position. Cancel
      // has no such row if Gallery used the last slot during preview.
      (boundFramingRef.current ?? capacityRef.current)?.focus();
    } else if (phase === 'idle') {
      chooseRef.current?.focus();
    }
  }, [phase, feedbackIsError, atCapacity, boundFramingRef]);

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
    <div
      ref={rootRef}
      data-testid='reel-upload'
      className='min-w-0'
      onFocusCapture={() => {
        ownedFocus.current = true;
      }}
      onBlurCapture={(event) => {
        if (!event.target.matches(':disabled')) ownedFocus.current = false;
      }}
    >
      <h3 className='font-semibold text-sm'>Upload to Reel</h3>

      {idle ? (
        <>
          <div
            role='group'
            aria-label='Upload a JPG to the reel'
            aria-disabled={atCapacity ? 'true' : undefined}
            data-testid='reel-upload-drop'
            className={`mt-3.5 flex min-w-0 flex-col items-center gap-2.5 rounded-[14px] border border-border border-dashed px-[18px] py-[22px] text-center transition-[color,box-shadow,outline] md:mt-4 focus-within:[outline-offset:2px] focus-within:[outline:2px_solid_var(--ring)] ${
              dragActive ? 'border-ring bg-muted' : ''
            } ${atCapacity ? 'text-muted-foreground' : 'bg-background/65'}`}
            onDragEnter={handleDragOver}
            onDragOver={handleDragOver}
            onDragLeave={() => setDragActive(false)}
            onDrop={handleDrop}
          >
            <CloudUpload aria-hidden='true' className='size-7 shrink-0 text-muted-foreground' />
            <div className='min-w-0 text-pretty'>
              <p className='font-medium text-sm'>Drop one JPG here</p>
              <p
                ref={capacityRef}
                tabIndex={atCapacity ? -1 : undefined}
                className='scroll-mt-44 rounded-sm text-[13px] text-muted-foreground focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2'
              >
                {atCapacity
                  ? 'The reel is full. Remove a reel photo to upload another.'
                  : 'One JPG, up to 10 MiB. This photo won’t appear in Gallery.'}
              </p>
              {!atCapacity && (
                <p className='text-[13px] text-muted-foreground'>
                  Alt text is required, and only Save publishes it.
                </p>
              )}
            </div>
            <Button
              ref={chooseRef}
              type='button'
              variant='outline'
              size='sm'
              className='min-h-11 md:min-h-10'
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
        <>
          <p className='mt-1 text-pretty text-[13px] text-muted-foreground'>
            One JPG, up to 10 MiB. This photo won’t appear in Gallery, and only Save publishes it.
          </p>
          <div className='mt-3.5 grid min-w-0 grid-cols-1 gap-3 rounded-[14px] border border-border p-3 md:mt-4 md:grid-cols-[29%_minmax(0,1fr)] md:gap-5 md:p-4'>
            <figure className='grid min-w-0 grid-cols-1 content-start gap-1.5'>
              <div className='flex h-44 items-center justify-center overflow-hidden rounded-[10px] bg-muted md:h-[210px]'>
                {previewUrl ? (
                  <img
                    key={previewUrl}
                    src={previewUrl}
                    alt='Selected JPG preview'
                    className='size-full object-contain'
                    onLoad={() => onPreviewReady(previewUrl)}
                    onError={() => onPreviewError(previewUrl)}
                  />
                ) : (
                  <CloudUpload aria-hidden='true' className='size-5 text-muted-foreground' />
                )}
              </div>
              <figcaption className='text-[13px] [overflow-wrap:anywhere]'>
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
                className='mt-1.5 min-h-16 rounded-xl text-base md:text-sm'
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
              <div className='mt-3 flex flex-wrap justify-end gap-2 max-[370px]:gap-1 [&>button]:min-h-11 [&>button]:flex-1 max-[370px]:[&>button]:px-1.5 max-[370px]:[&>button]:text-[13px] md:[&>button]:min-h-10 md:[&>button]:flex-none'>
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
        </>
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
