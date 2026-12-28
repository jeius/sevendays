import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { ConfirmationCard, ConfirmationFrame } from '../components/booking/confirmation-card';
import { PendingRegion, Placeholder } from '../components/skeletons';
import { toNotFoundError } from '../lib/api-404';
import { branchNameFor, getBookingMailDisabled, offeringNameFor } from '../lib/booking-read';
import {
  appointmentQueries,
  branchQueries,
  servicePackageQueries,
  studioServiceQueries,
} from '../lib/queries';

export const Route = createFileRoute('/booking/$id')({
  loader: async ({ params, context: { queryClient } }) => {
    // The appointment read gates the 404; the catalog reads feed the name
    // joins. Only the appointment's 404 maps to not-found, the catalog
    // reads are lists with no 404 path, so their failures pass through to
    // the error boundary untouched.
    const [record, mailDisabled] = await Promise.all([
      queryClient.ensureQueryData(appointmentQueries.byId(params.id)).catch((err) => {
        throw toNotFoundError(err);
      }),
      getBookingMailDisabled(),
      queryClient.ensureQueryData(branchQueries.all()),
      queryClient.ensureQueryData(servicePackageQueries.all()),
      queryClient.ensureQueryData(studioServiceQueries.all()),
    ]);
    return { record, mailDisabled };
  },
  component: BookingConfirmation,
  pendingComponent: BookingDetailsPending,
});

function BookingDetailsFrame({ children }: { children: React.ReactNode }): React.JSX.Element {
  return <div className='mx-auto max-w-5xl px-6 py-12'>{children}</div>;
}

function BookingDetailsPending(): React.JSX.Element {
  return (
    <PendingRegion label='Booking details' reserve={false}>
      <BookingDetailsFrame>
        <ConfirmationFrame>
          <Placeholder className='h-7 w-2/5 rounded-md' />
          <div className='mt-4 space-y-2'>
            <Placeholder className='h-10 rounded-md sm:h-5' />
            <Placeholder className='h-5 w-2/3 rounded-md' />
            <Placeholder className='h-5 w-4/5 rounded-md' />
            <Placeholder className='h-5 w-3/4 rounded-md' />
            <Placeholder className='h-5 rounded-md' />
            <div className='border-t pt-2'>
              <Placeholder className='h-5 w-1/2 rounded-md' />
            </div>
          </div>
          <Placeholder className='mt-4 h-10 rounded-md sm:h-5' />
          <Placeholder className='mt-1 h-5 w-3/4 rounded-md' />
        </ConfirmationFrame>
      </BookingDetailsFrame>
    </PendingRegion>
  );
}

function BookingConfirmation() {
  const { record, mailDisabled } = Route.useLoaderData();
  const { data: branches } = useSuspenseQuery(branchQueries.all());
  const { data: packages } = useSuspenseQuery(servicePackageQueries.all());
  const { data: services } = useSuspenseQuery(studioServiceQueries.all());

  return (
    <BookingDetailsFrame>
      <ConfirmationCard
        record={record}
        mailDisabled={mailDisabled}
        branchName={branchNameFor(record, branches)}
        offeringName={offeringNameFor(record, { packages, services })}
      />
    </BookingDetailsFrame>
  );
}
