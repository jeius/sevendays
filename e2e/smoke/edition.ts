// Edition split for the smoke route assertion. Development keeps the
// booking form; V1 Staging must neither serve the route nor render booking
// controls.
export type BookingExpectation = {
  edition: 'development' | 'v1-staging';
  expectedStatus: 200 | 404;
  expectsBookingForm: boolean;
  expectsBookingControlsAbsent: boolean;
};

export function bookingExpectation(edition: string): BookingExpectation {
  if (edition === 'development') {
    return {
      edition,
      expectedStatus: 200,
      expectsBookingForm: true,
      expectsBookingControlsAbsent: false,
    };
  }
  if (edition === 'v1-staging') {
    return {
      edition,
      expectedStatus: 404,
      expectsBookingForm: false,
      expectsBookingControlsAbsent: true,
    };
  }
  throw new Error('E2E_ENVIRONMENT must be exactly development or v1-staging.');
}
