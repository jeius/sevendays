import type { BookingWizard } from '../../lib/booking';
import { labeledPrice, peso, phDateTime } from '../../lib/format';

export function SummaryRailFrame({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <aside
      data-summary-rail
      className='md:sticky md:top-6 h-fit rounded-xl border border-brand-gray-cool bg-card p-4 shadow-sm'
    >
      <p className='text-foreground font-semibold text-sm'>Your booking</p>
      {children}
    </aside>
  );
}

export function SummaryRail({ wizard }: { wizard: BookingWizard }) {
  return (
    <SummaryRailFrame>
      <dl className='mt-3 space-y-2 text-sm'>
        <div className='flex justify-between gap-3'>
          <dt className='text-muted-foreground'>Branch</dt>
          <dd className='text-right'>{wizard.branchName}</dd>
        </div>
        <div className='flex justify-between gap-3'>
          <dt className='text-muted-foreground'>Booking</dt>
          <dd className='text-right'>{wizard.offeringName}</dd>
        </div>
        {wizard.selectedAddons.map((a) => (
          <div key={a.id} className='flex justify-between gap-3'>
            <dt className='text-muted-foreground'>Add-on</dt>
            <dd className='text-right'>{labeledPrice(a.name, a.priceCents)}</dd>
          </div>
        ))}
        <div className='flex justify-between gap-3'>
          <dt className='text-muted-foreground'>Schedule</dt>
          <dd className='text-right'>
            {wizard.scheduledAt
              ? `${phDateTime(wizard.scheduledAt.toISOString())} (PHT)`
              : 'Not scheduled yet'}
          </dd>
        </div>
        {wizard.totalCents !== null && (
          <div className='flex justify-between gap-3 border-t pt-2 font-semibold'>
            <dt>Total</dt>
            <dd>{peso(wizard.totalCents)}</dd>
          </div>
        )}
      </dl>
    </SummaryRailFrame>
  );
}
