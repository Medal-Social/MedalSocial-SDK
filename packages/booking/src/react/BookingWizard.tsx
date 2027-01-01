/**
 * `<BookingWizard>` — the booking flow, from «who is it for?» to the
 * confirmation, drawn with the `@medalsocial/meda/booking` screens over
 * `useBooking()`.
 *
 * The hook owns the machine, the fetches and the stores; this file owns the
 * page: which step is on screen (ONE at a time — the details step's nonce and
 * the submit flag depend on it), focus and scroll on every move, the restore
 * gate's pre-hydration script and skeleton, the header, and what each screen
 * is handed (prices, the weekend note, ages, the possessive, the calendar
 * file) out of the site's config.
 */

import {
  BookingButton,
  BookingPanel,
  type BookingPanelNote,
  BookingRecap,
  Confirmation,
  DetailsScreen,
  LiveStatus,
  ServiceScreen,
  StylistScreen,
  SummaryBar,
  TakenToast,
  TimeScreen,
  TimeScreenSkeleton,
  WhoScreen,
} from '@medalsocial/meda/booking';
import { ArrowLeft, X } from 'lucide-react';
import {
  type ComponentProps,
  type ReactNode,
  Suspense,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { fill, fillParts, labelText } from '../core/labels';
import { SELF_KEY, type WizardPerson, type WizardState, type WizardStep } from '../core/machine';
import {
  RESTORE_GUESTS_MAX,
  type RestoreGuests,
  type RestoreTarget,
  type RestoreVisit,
} from '../core/restore-gate';
import type { BookingServiceDto } from '../core/types';
import { visitServicesOf } from '../core/visit';
import type { PortalActions } from './actions';
import type { BookingKit } from './kit';
import { LoginSheet } from './LoginSheet';
import type { BookingLabels } from './labels';
import type { BookingOverrides, ResolvedBooking } from './Provider';
import { useBookingKit } from './Provider';
import { screenLabels } from './screen-labels';
import {
  type BookingConfirmation,
  type BookingController,
  type BookingReadEndpoint,
  type BookingSeed,
  useBooking,
} from './useBooking';
import {
  addedChildEntries,
  confirmationProps,
  detailsLines,
  detailsScreenBase,
  familyEntries,
  GUEST_ADULT_SEAT,
  guestChoices,
  partyPeople,
  partySizeWord,
  recapProps,
  serviceFitsFor,
  serviceScreenBase,
  stylistFace,
  stylistSeats,
  weekendNoteFor,
} from './wizard/adapters';
import { calendarPlatform } from './wizard/calendar';
import {
  StampSlotsEmptyTestId,
  withDayTestId,
  withServiceOptionTestId,
  withSlotTestId,
  withStylistOptionTestId,
} from './wizard/test-id-components';
import { BOOKING_SLOTS_EMPTY_MARKER, BOOKING_TEST_IDS } from './wizard/test-ids';

export type { BookingTestId } from './wizard/test-ids';
export { BOOKING_TEST_IDS } from './wizard/test-ids';

import { useStepHistory } from './wizard/step-history';
import { useWallClock } from './wizard/wall-clock';
import { forMedaScreen, wizardErrorText } from './wizard-error';

export interface BookingWizardProps extends BookingOverrides {
  /** What the page prefetched (the `/next` loader's seed). */
  seed: BookingSeed;
  /** This request's phone and address, over `config.contact` (the loader's `contact`). */
  contact?: { phone?: string | null; address?: string | null };
  /** The parent the page found a portal session for; `null` for a guest. */
  guardian?: BookingGuardianProp;
  /**
   * The app's server actions for the login sheet (Decision 8). Without them —
   * or with `config.portal.enabled` off — no login is offered.
   */
  actions?: Pick<PortalActions, 'startLogin' | 'startVipps'>;
  /** How many days the window covers. Default `config.window.rangeDays`. */
  rangeDays?: number;
  /**
   * The site's origin (`https://…`), so the manage links inside the calendar
   * file are absolute. Absent, they stay root-relative.
   */
  siteUrl?: string;
  /** A monitoring tap: the step the visitor is on, and a submission's outcome. */
  onEvent?: (event: BookingWizardEvent) => void;
  /**
   * The site's own content on the confirmation, such as a link to an app:
   * right under the calendar buttons. Drawn also when the page is refreshed.
   */
  confirmationExtra?: (visit: ConfirmedVisitInfo) => ReactNode;
  /**
   * The Google Ads click this visitor arrived with (`gclid`, `gbraid` or
   * `wbraid`), asked for when the booking is sent. Answer `null` until the
   * visitor has agreed to marketing. Sent to Medal Social with the booking.
   */
  adClick?: Parameters<typeof useBooking>[0]['adClick'];
  /**
   * The ad this visitor came from, read by the site off its own landing link:
   * `{ network: 'google' | 'meta', campaign? }`, or `null`. No click id and no
   * cookie, so no consent is needed. Sent to Medal Social with the booking.
   */
  adSource?: Parameters<typeof useBooking>[0]['adSource'];
}

/** What `confirmationExtra` is told about the visit just booked. */
export interface ConfirmedVisitInfo {
  /**
   * The address the visit was booked with. `null` when none was given, and
   * after a refresh: the browser never keeps it.
   */
  email: string | null;
}

type BookingGuardianProp = Parameters<typeof useBooking>[0]['guardian'];

export type BookingWizardEvent =
  | { type: 'step'; step: WizardStep | 'confirmed' }
  | { type: 'submit_ok'; bookings: number }
  | { type: 'submit_error'; code: NonNullable<WizardState['error']> }
  /** A read the time step waits on failed: `status` is `null` when nothing answered. */
  | { type: 'read_error'; endpoint: BookingReadEndpoint; status: number | null };

/** The bundler's build mode, which it inlines; absent outside a bundler. */
declare const process: { env: { NODE_ENV?: string } } | undefined;

/** The wizard's root, for the inline restore gate to find before hydration. */
const WIZARD_ROOT_ID = 'booking-wizard';

/** The time step's heading, which a lost slot sends the visitor back to. */
const TIME_HEADING_ID = 'booking-time-heading';

/** meda's id for a service group's heading, `booking-services-<category>`. */
const SERVICE_GROUP_PREFIX = 'booking-services-';

/**
 * The `?kategori=` group's heading, the first time the service step shows —
 * consumed then, whatever the answer. `null` for no link, a group with nothing
 * on the page, or the group the list starts with (already in view).
 */
function linkedGroup(landing: { current: string | null }): HTMLElement | null {
  const category = landing.current;
  landing.current = null;
  if (category === null) return null;
  const target = document.getElementById(`${SERVICE_GROUP_PREFIX}${category}`);
  const first = document.querySelector<HTMLElement>(
    `[data-booking-step="service"] section > h3[id^="${SERVICE_GROUP_PREFIX}"]`
  );
  return target === first ? null : target;
}

/** The heading each screen focuses when the visitor arrives on it. */
const STEP_HEADINGS: Record<WizardStep | 'confirmed', string> = {
  who: 'booking-who-heading',
  service: 'booking-service-heading',
  when: 'booking-stylist-heading',
  details: 'booking-details-heading',
  confirmed: 'booking-confirmed-heading',
};

const STEPS: readonly WizardStep[] = ['who', 'service', 'when', 'details'];
/** The steps without «who» (`party.skipWhoStep`). */
const SERVICE_ONWARDS: readonly WizardStep[] = ['service', 'when', 'details'];

/** Smooth, or instant for a visitor who asked for reduced motion. */
function scrollToTop(target: HTMLElement | null, block: ScrollLogicalPosition = 'start'): void {
  if (!target || typeof target.scrollIntoView !== 'function') return;
  const reduced =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  target.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block });
}

/**
 * The wizard, behind its own Suspense boundary: `useSearchParams` throws to
 * the nearest one during a static prerender, and without ours that is the
 * root layout's — the whole page would ship empty until hydration.
 */
export function BookingWizard(props: BookingWizardProps) {
  return (
    <Suspense fallback={null}>
      <BookingWizardShell {...props} />
    </Suspense>
  );
}

function BookingWizardShell(props: BookingWizardProps) {
  const resolved = useBookingKit(props, props.contact);
  const loginOffered = props.actions !== undefined && resolved.kit.config.portal.enabled;
  const booking = useBooking({ ...props, loginOffered });
  const { kit } = booking;
  const { labels } = kit;

  // `account.required` with no way to log in: every «Bekreft» would be refused.
  const unreachableLogin = kit.config.account.required && !loginOffered;
  useEffect(() => {
    if (
      unreachableLogin &&
      typeof process !== 'undefined' &&
      process.env.NODE_ENV !== 'production'
    ) {
      console.warn('[booking] account.required without login actions: nobody can log in to book.');
    }
  }, [unreachableLogin]);
  const { state, restore, confirmed, onEvent } = { ...booking, onEvent: props.onEvent };

  /** `party.skipWhoStep`: no «who» step while there is nobody to choose. */
  const whoSkipped = booking.people.whoSkipped;
  const steps = whoSkipped && state.step !== 'who' ? SERVICE_ONWARDS : STEPS;

  /**
   * `?kategori=`: the first time the service step is shown it opens at that
   * group — whether the page lands on it or the visitor arrives from «who» —
   * and never again when they come back to the step.
   */
  const categoryLanding = useRef<string | null>(booking.catalogue.deepLinkCategory);

  /**
   * On every change of screen: the wizard's top into view and focus on the
   * new step's heading. Never on the first screen, and never for what the
   * restore gate reveals — that is the page arriving, not the visitor moving.
   */
  const rootRef = useRef<HTMLDivElement>(null);
  const screenKey: WizardStep | 'confirmed' = confirmed !== null ? 'confirmed' : state.step;
  const shownScreen = useRef<WizardStep | 'confirmed' | null>(null);
  const takenSlotTs = booking.slots.takenSlotTs;
  const timeStepReady = booking.slots.ready;
  const focusTimeWhenReady = useRef(false);
  useEffect(() => {
    if (restore.restoring) return;
    const previous = shownScreen.current;
    shownScreen.current = screenKey;
    if (previous === screenKey) return;
    onEvent?.({ type: 'step', step: screenKey });
    const group = screenKey === 'service' ? linkedGroup(categoryLanding) : null;
    if (previous === null) {
      scrollToTop(group);
      return;
    }
    // A lost slot sends the visitor back for the ALTERNATIVES, on the time half.
    const toTimes = screenKey === 'when' && takenSlotTs !== null;
    const headingId = toTimes ? TIME_HEADING_ID : STEP_HEADINGS[screenKey];
    const heading = document.getElementById(headingId);
    // The linked group in place of the wizard's top: one scroll, not two.
    scrollToTop(toTimes ? heading : (group ?? rootRef.current));
    heading?.focus({ preventScroll: true });
    // The heading focused now may be the skeleton's; focus follows the real one.
    focusTimeWhenReady.current = toTimes && !timeStepReady;
  }, [screenKey, restore.restoring, takenSlotTs, timeStepReady, onEvent]);

  /**
   * The notice that a visit may be booked stands above the step, and a reload
   * puts the page back where it was — on a phone, far below it. `nearest`
   * moves nothing when the notice is already on the screen.
   */
  const noticeRef = useRef<HTMLDivElement>(null);
  const noticeShown = restore.unanswered && !restore.restoring;
  useEffect(() => {
    if (noticeShown) scrollToTop(noticeRef.current, 'nearest');
  }, [noticeShown]);

  // Back and forward walk the steps (see `useStepHistory`).
  useStepHistory({
    screen: screenKey,
    restoring: restore.restoring,
    state,
    submitting: booking.submitting,
    canGoToStep: kit.wizard.canGoToStep,
    goToStep: (step) => booking.dispatch({ type: 'goToStep', step }),
  });

  /** After a login from the sheet the row that opened it is gone: focus the step's heading. */
  const focusAfterSignIn = useRef(false);
  const signedIn = booking.login.signedIn;
  useEffect(() => {
    if (signedIn === null || !focusAfterSignIn.current) return;
    focusAfterSignIn.current = false;
    document.getElementById(STEP_HEADINGS[state.step])?.focus({ preventScroll: true });
  }, [signedIn, state.step]);
  /**
   * A 401 put the gate back over the form: focus its heading (the details
   * step's id), where the notice beside it says why. Once per loss, and only
   * once the gate is actually on screen — a replay answers behind the skeleton.
   */
  const sessionLost = booking.login.sessionLost;
  const sessionLossFocused = useRef(false);
  useEffect(() => {
    if (!sessionLost) {
      sessionLossFocused.current = false;
      return;
    }
    if (sessionLossFocused.current || restore.restoring || state.step !== 'details') return;
    sessionLossFocused.current = true;
    const heading = document.getElementById(STEP_HEADINGS.details);
    scrollToTop(rootRef.current);
    heading?.focus({ preventScroll: true });
  }, [sessionLost, restore.restoring, state.step]);
  useEffect(() => {
    if (!timeStepReady || !focusTimeWhenReady.current) return;
    focusTimeWhenReady.current = false;
    const active = document.activeElement;
    if (active === null || active === document.body) {
      document.getElementById(TIME_HEADING_ID)?.focus({ preventScroll: true });
    }
  }, [timeStepReady]);

  // The monitoring tap for a submission's outcome.
  const lastError = useRef(state.error);
  useEffect(() => {
    if (state.error !== null && state.error !== lastError.current) {
      onEvent?.({ type: 'submit_error', code: state.error });
    }
    lastError.current = state.error;
  }, [state.error, onEvent]);
  // The monitoring tap for a failed read — what the visitor saw as «Vi får ikke
  // hentet ledige tider». Once per failure (`seq`), not per render.
  // Keyed on `seq` in a ref, like `lastError` above: the effect also re-runs when
  // an inline `onEvent` changes identity, which must not report the failure again.
  const { readErrors } = booking;
  const lastReadSeq = useRef(0);
  useEffect(() => {
    for (const failure of readErrors) {
      if (failure.seq <= lastReadSeq.current) continue;
      lastReadSeq.current = failure.seq;
      onEvent?.({ type: 'read_error', endpoint: failure.endpoint, status: failure.status });
    }
  }, [readErrors, onEvent]);
  const confirmedCount = confirmed?.bookings.length ?? 0;
  useEffect(() => {
    if (confirmedCount > 0) onEvent?.({ type: 'submit_ok', bookings: confirmedCount });
  }, [confirmedCount, onEvent]);

  // React owns the root from here on: drop the pre-hydration mark the inline
  // script may have set, and say so, so the script's fallback timer stands down.
  useLayoutEffect(() => {
    if (!restore.hydrated) return;
    rootRef.current?.removeAttribute('data-restoring');
    rootRef.current?.removeAttribute('data-restore-visit');
    rootRef.current?.removeAttribute('data-restore-guests');
    rootRef.current?.setAttribute('data-hydrated', '');
  }, [restore.hydrated]);

  // Steps animate in only once the visitor has moved between them.
  const [arrivalStep, setArrivalStep] = useState<WizardStep | null>(
    restore.restoring ? null : state.step
  );
  if (!restore.restoring && arrivalStep === null) setArrivalStep(state.step);
  const [stepsMovedOnce, setStepsMovedOnce] = useState(false);
  const movedNow = arrivalStep !== null && !restore.restoring && state.step !== arrivalStep;
  if (movedNow && !stepsMovedOnce) setStepsMovedOnce(true);
  const stepsMoved = stepsMovedOnce || movedNow;

  /**
   * The skeleton of the screen a restore lands on (see `RestoreTarget`). The
   * details step's shape is known before any storage is read: the account
   * gate in place of the form for a parent who must log in and is not, the
   * recap above the form, and the login row's line.
   */
  const accountGated = kit.config.account.required && loginOffered && !booking.login.loggedIn;
  const detailsShape: DetailsSkeletonShape = {
    gated: accountGated,
    recap: !accountGated && kit.config.screens.recap,
    loginRow: loginOffered && !kit.config.account.required && booking.login.arrivedAs === null,
    familyChips: (booking.login.guardian?.family.length ?? 0) > 0,
    maxPeople: kit.config.party.maxPeople,
  };
  const restoreSkeleton = (target: RestoreTarget) => (
    <RestoreSkeleton
      target={target}
      kit={kit}
      days={booking.slots.days.length}
      details={detailsShape}
      // Known in the browser; the server's copy draws every shape, for the
      // gate script's `data-restore-visit` to pick.
      visit={restore.hydrated ? restore.visit : null}
      // Likewise the details form's guest seats (`data-restore-guests`).
      guests={restore.hydrated ? (restore.guests ?? 0) : null}
      text={labelText(labels['wizard.restoring'])}
    />
  );
  /**
   * The root both screens share: the scroll target, and the element the
   * inline restore gate marks. The script and the hidden skeleton exist only
   * in the server's HTML and the hydration pass that adopts it.
   */
  const shell = (content: ReactNode) => (
    <div
      id={WIZARD_ROOT_ID}
      ref={rootRef}
      className={resolved.classNames.wizard?.root ?? 'group scroll-mt-28'}
      suppressHydrationWarning
    >
      {!restore.hydrated && (
        <>
          <script
            // A fixed script built from constants, run before hydration.
            // biome-ignore lint/security/noDangerouslySetInnerHtml: the restore gate must run before React does.
            dangerouslySetInnerHTML={{
              __html: kit.restoreGate.restoreGateScript(
                WIZARD_ROOT_ID,
                restore.linked,
                restore.resuming,
                restore.shape
              ),
            }}
          />
          {/* The server cannot see this tab's storage, so it ships each
              screen's skeleton, hidden; the inline script names the one to
              show (`data-restoring="<target>"`), so the skeleton has the shape
              of the screen that will replace it. */}
          <div className="hidden group-data-[restoring=confirmation]:block">
            {restoreSkeleton('confirmation')}
          </div>
          <div className="hidden group-data-[restoring=pending]:block">
            {restoreSkeleton('pending')}
          </div>
          <div className="hidden group-data-[restoring=details]:block">
            {restoreSkeleton('details')}
          </div>
          <div className="hidden group-data-[restoring=when]:block">{restoreSkeleton('when')}</div>
        </>
      )}
      {/* `target` is set whenever `restoring` is: it is what made it so. */}
      {restore.restoring && restore.hydrated && restore.target ? (
        restoreSkeleton(restore.target)
      ) : (
        <div className="group-data-[restoring]:hidden">{content}</div>
      )}
    </div>
  );

  if (confirmed !== null) {
    return shell(
      <ConfirmationStep
        booking={booking}
        resolved={resolved}
        siteUrl={props.siteUrl}
        extra={props.confirmationExtra?.({ email: state.contact.email.trim() || null })}
      />
    );
  }

  const onSignedIn = (who: Parameters<BookingController['login']['signIn']>[0]) => {
    focusAfterSignIn.current = true;
    booking.login.signIn(who);
  };
  // The multi-select service step carries its own total bar and refusal notice.
  const multiSelect = state.step === 'service' && kit.config.party.maxServicesPerPerson > 1;
  /**
   * `account.required`: every booking is a logged-in parent's. The login is
   * not offered along the way — it IS «Bekreft», for a parent not logged in.
   */
  const accountRequired = kit.config.account.required && loginOffered;
  const gated = accountRequired && state.step === 'details' && !booking.login.loggedIn;
  const loginRow =
    loginOffered && !accountRequired ? (
      <LoginRow
        booking={booking}
        actions={props.actions as NonNullable<BookingWizardProps['actions']>}
        overrides={props}
        onSignedIn={onSignedIn}
      />
    ) : null;

  const desktopPanel = kit.config.screens.desktopPanel;
  return shell(
    <div
      className={
        desktopPanel
          ? 'lg:grid lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start lg:gap-10'
          : undefined
      }
    >
      <div className="min-w-0 space-y-8">
        <WizardHeader
          kit={kit}
          state={state}
          steps={steps}
          submitting={booking.submitting}
          answers={booking.derived.panelParts}
          onGo={(step) => booking.dispatch({ type: 'goToStep', step })}
        />

        {restore.unanswered && (
          <div
            ref={noticeRef}
            role="alert"
            data-testid="wizard-unanswered"
            className="flex scroll-mt-28 items-start gap-1 rounded-lg border border-destructive/40 bg-destructive/10 text-sm"
          >
            <p className="flex-1 px-5 py-3">{labels['wizard.unanswered']}</p>
            <button
              type="button"
              aria-label={labelText(labels['wizard.alert.dismiss'])}
              className="shrink-0 rounded-md p-3 text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
              onClick={restore.dismissUnanswered}
            >
              <X aria-hidden="true" className="size-4" />
            </button>
          </div>
        )}

        {/* The machine's error, on the steps that have nowhere else to put it.
            Over the page, not in its flow: it arrives after a tap, and above
            the step it would push the step down under the finger. `bottom-24`
            clears the summary bar (`h-16` with or without `summaryDetail`),
            where the «just taken» toast also sits; `classNames.wizard.alertOverlay`
            moves it. «Lukk» clears the error (as any next tap does), so it
            never sits over the rows the visitor needs. */}
        {state.error !== null &&
          state.step !== 'details' &&
          state.step !== 'when' &&
          !multiSelect && (
            <div
              data-testid="wizard-alert"
              className={
                resolved.classNames.wizard?.alertOverlay ??
                'fixed inset-x-4 bottom-24 z-50 mx-auto flex max-w-md items-start gap-1 rounded-lg bg-background shadow-lg'
              }
            >
              <p
                role="alert"
                className={
                  resolved.classNames.wizard?.alert ??
                  'flex-1 rounded-lg border border-destructive/40 bg-destructive/10 px-5 py-3 text-sm'
                }
              >
                {wizardErrorText(labels, state.error, kit.config.party.maxServicesPerPerson)}
              </p>
              <button
                type="button"
                aria-label={labelText(labels['wizard.alert.dismiss'])}
                className="shrink-0 rounded-md p-3 text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                onClick={() => booking.dispatch({ type: 'dismissError' })}
              >
                <X aria-hidden="true" className="size-4" />
              </button>
            </div>
          )}

        {/* What is being booked, first: above the login offer and the form. */}
        {state.step === 'details' && !gated && kit.config.screens.recap && (
          <RecapStep booking={booking} resolved={resolved} />
        )}

        {state.step === 'details' && loginRow}

        {/* The gate takes a Vipps confirm code itself, in place of the form. */}
        {loginOffered && booking.login.vippsConfirm !== null && signedIn === null && !gated && (
          <LoginSheet
            {...overridesOf(props)}
            actions={props.actions as NonNullable<BookingWizardProps['actions']>}
            presentation="sheet"
            trigger={false}
            vippsConfirm={booking.login.vippsConfirm}
            resumePath={booking.login.resumePath}
            onSignedIn={onSignedIn}
          />
        )}

        {/* One box per step, keyed by it, so a step arriving is a mount. */}
        <div
          key={state.step}
          data-booking-step={state.step}
          data-animate={stepsMoved ? '' : undefined}
          className="space-y-8"
        >
          {state.step === 'who' && (
            <div data-testid={BOOKING_TEST_IDS.stepWho}>
              <WhoStep booking={booking} resolved={resolved} loginRow={loginRow} />
            </div>
          )}
          {state.step === 'service' && (
            <div data-testid={BOOKING_TEST_IDS.stepService}>
              <ServiceStep booking={booking} resolved={resolved} multiSelect={multiSelect} />
            </div>
          )}
          {state.step === 'when' && <WhenStep booking={booking} resolved={resolved} />}
          {state.step === 'details' &&
            (gated ? (
              <AccountGate
                booking={booking}
                resolved={resolved}
                actions={props.actions as NonNullable<BookingWizardProps['actions']>}
                overrides={props}
                onSignedIn={onSignedIn}
              />
            ) : (
              <DetailsStep booking={booking} resolved={resolved} />
            ))}
        </div>

        {!multiSelect && (
          // `contents`: the bar stays sticky to the page; from `lg` the panel says it.
          <div className={desktopPanel ? 'contents lg:hidden' : 'contents'}>
            <SummaryBar
              {...(kit.config.screens.summaryDetail
                ? booking.derived.summaryParts
                : { line: booking.derived.summary })}
              canAdvance={booking.derived.canAdvance}
              step={state.step}
              onNext={booking.next}
              hideNextWhenDisabled={kit.config.screens.hideDisabledNext}
              labels={screenLabels(labels)}
              classNames={resolved.classNames.summary}
            />
          </div>
        )}
      </div>
      {desktopPanel && (
        <div className="hidden lg:sticky lg:top-24 lg:block">
          <PanelStep booking={booking} multiSelect={multiSelect} whoSkipped={whoSkipped} />
        </div>
      )}
    </div>
  );
}

/** The overrides a nested booking component inherits from the wizard's props. */
function overridesOf(props: BookingOverrides): BookingOverrides {
  return {
    config: props.config,
    labels: props.labels,
    classNames: props.classNames,
    components: props.components,
  };
}

interface StepProps {
  booking: BookingController;
  resolved: ResolvedBooking;
}

function WhoStep({ booking, resolved, loginRow }: StepProps & { loginRow: ReactNode }) {
  const { kit, state, people } = booking;
  const guests = useMemo(() => guestChoices(kit), [kit]);
  return (
    <WhoScreen
      labels={screenLabels(countedLabels(kit.labels, state.people))}
      format={kit.format}
      people={state.people}
      family={people.family === null ? null : familyEntries(kit, people.family, people.ageDayKey)}
      guestChoices={guests}
      addedChildren={addedChildEntries(kit, state.people, people.ageDayKey)}
      maxPeople={kit.wizard.maxPeople}
      selfKey={SELF_KEY}
      isGuestSeat={kit.wizard.isGuestSeat}
      onChoose={people.choosePeople}
      onAddChild={people.addChild}
      guestParty={
        kit.config.screens.guestParty
          ? {
              child: kit.wizard.guestChild,
              adult: GUEST_ADULT_SEAT,
              startEmpty: kit.config.party.guestStartEmpty,
              ...(kit.config.screens.adultStepper ? { adults: kit.wizard.guestAdult } : {}),
            }
          : undefined
      }
      loginRow={loginRow}
      currentYear={Number(kit.clock.dayKey(booking.slots.fromTs).slice(0, 4))}
      classNames={resolved.classNames.who}
      components={
        resolved.components.PersonCard ? { PersonCard: resolved.components.PersonCard } : undefined
      }
    />
  );
}

/**
 * The pack with each «who» count read for the number it shows now: the
 * `.one` / `.other` form where the pack has one (`who.party.count.one`, …).
 * The screen fills `{count}` itself, from the same seats counted here: the
 * grown-ups, and everyone else.
 */
function countedLabels(
  labels: Readonly<BookingLabels>,
  people: readonly WizardPerson[]
): Readonly<BookingLabels> {
  const adults = people.filter((person) => person.adult).length;
  const counts = { 'who.party.count': people.length - adults, 'who.party.adultCount': adults };
  let counted: BookingLabels | null = null;
  for (const [key, count] of Object.entries(counts) as Array<[keyof typeof counts, number]>) {
    const form = labels[`${key}.${count === 1 ? 'one' : 'other'}`];
    if (form === undefined) continue;
    counted ??= { ...labels };
    counted[key] = form;
  }
  return counted ?? labels;
}

function ServiceStep({ booking, resolved, multiSelect }: StepProps & { multiSelect: boolean }) {
  const { kit, state, people, catalogue } = booking;
  const ageOf = (person: WizardPerson) => people.personAge(person, people.ageDayKey);
  const single = state.people.length === 1 ? state.people[0] : null;
  // «Samme som sist» stays a one-tap shortcut while the person's visit is
  // nothing, or just that service (a returning child is seated with it already
  // ticked). Once they have ticked something else, a one-tap pick would REPLACE
  // their visit — and, alone, jump to the time step — so the suggestion joins
  // the visit instead, and never unticks a service already in it.
  const pickFor = (index: number, service: BookingServiceDto, oneTap: () => void) => {
    const visit = state.choices[index] ? [state.choices[index], ...state.extras[index]] : [];
    if (!multiSelect || visit.length === 0 || (visit.length === 1 && visit[0].id === service.id)) {
      oneTap();
    } else if (!visit.some((ticked) => ticked.id === service.id)) {
      booking.toggleServiceFor(index, service);
    }
  };
  return (
    <ServiceScreen
      labels={screenLabels(kit.labels)}
      format={kit.format}
      services={catalogue.services}
      {...serviceScreenBase(kit)}
      serviceFits={serviceFitsFor(kit, state.people.map(ageOf), state.people)}
      searchFor={
        kit.config.screens.serviceSearch
          ? (index: number) => state.people[index]?.adult === true
          : undefined
      }
      initialCategory={catalogue.deepLinkCategory}
      onPick={(service) => pickFor(0, service, () => booking.pickService(service))}
      suggestion={single ? people.suggestionFor(single) : null}
      chosenId={state.choices[0]?.id ?? null}
      childName={single ? (single.name ?? null) : null}
      party={
        state.people.length > 1
          ? {
              people: partyPeople(kit, state.people, ageOf, people.suggestionFor),
              choices: state.choices,
              onPickFor: (index, service) =>
                pickFor(index, service, () => booking.pickServiceFor(index, service)),
              onRemove: (index) =>
                booking.dispatch({
                  type: 'choosePeople',
                  people: state.people.filter((_, position) => position !== index),
                }),
            }
          : undefined
      }
      selection={
        multiSelect
          ? {
              // Index = seated person; meda reads a missing list (nobody seated) as empty.
              lists: state.choices.map((first, index) =>
                first ? [first, ...state.extras[index]] : []
              ),
              onToggle: booking.toggleServiceFor,
              onContinue: booking.continueFromService,
              total:
                state.items.length === 0
                  ? null
                  : {
                      minutes: kit.wizard.visitMinutes(state.items, state.partyMode),
                      priceOre: booking.derived.total,
                    },
              canContinue: booking.derived.canAdvance,
              disableUntilReady: kit.config.screens.disabledNext,
              notice:
                state.error === null
                  ? null
                  : labelText(
                      wizardErrorText(
                        kit.labels,
                        state.error,
                        kit.config.party.maxServicesPerPerson
                      )
                    ),
              labels: kit.labels,
            }
          : undefined
      }
      classNames={resolved.classNames.service}
      components={{ ServiceCard: withServiceOptionTestId(resolved.components.ServiceCard) }}
    />
  );
}

function WhenStep({ booking, resolved }: StepProps) {
  const { kit, state, catalogue, slots, schedule } = booking;
  const { labels, format, wizard, config } = kit;
  const party = booking.derived.party;
  const items = state.items;
  const phone = config.contact.phone;
  const now = useWallClock(slots.fromTs);
  const timeClassNames = {
    ...resolved.classNames.time,
    empty: [resolved.classNames.time?.empty, BOOKING_SLOTS_EMPTY_MARKER].filter(Boolean).join(' '),
  };
  return (
    <>
      <div data-testid={BOOKING_TEST_IDS.stepStylist}>
        <StylistScreen
          labels={screenLabels(labels)}
          format={format}
          now={now}
          // Not deduplicated: a named stylist has to cover every service of every
          // line — a person's extras included, as their visit is one stylist's.
          serviceIds={items.flatMap((item) => visitServicesOf(item).map((service) => service.id))}
          resources={catalogue.resources}
          loading={!catalogue.resourcesKnown}
          nextAvailableLoading={slots.nextAvailableLoading}
          selectedResourceId={state.resourceId}
          nextAvailableTs={slots.nextAvailableTs}
          pendingName={catalogue.chosenStylistName}
          notice={catalogue.stylistNotice}
          onPick={booking.pickResource}
          firstAvailableFaces={config.screens.firstAvailableFaces}
          edgeFade={config.screens.stylistEdgeFade}
          row={config.screens.wideLayouts}
          party={
            party
              ? {
                  mode: state.partyMode,
                  size: items.length,
                  sizeWord: partySizeWord(labels, items.length),
                  minutes: {
                    sequential: wizard.visitMinutes(items, 'sequential'),
                    parallel: wizard.visitMinutes(items, 'parallel'),
                  },
                  onMode: (mode) => booking.dispatch({ type: 'setPartyMode', mode }),
                  ...stylistSeats(kit, state, (index, resourceId) =>
                    booking.dispatch({ type: 'pickSeatResource', index, resourceId })
                  ),
                }
              : undefined
          }
          classNames={resolved.classNames.stylist}
          components={{ StylistCard: withStylistOptionTestId(resolved.components.StylistCard) }}
        />
      </div>
      <div data-testid={BOOKING_TEST_IDS.stepCalendar}>
        {slots.ready ? (
          <StampSlotsEmptyTestId>
            <TimeScreen
              labels={screenLabels(labels)}
              format={format}
              dayparts={kit.dayparts}
              monthView
              slots={slots.single}
              days={slots.days}
              openDays={schedule.openDays}
              stylistName={catalogue.chosenStylistName}
              takenSlotTs={slots.takenSlotTs}
              now={now}
              phone={phone}
              weekendNote={(dayTs) => weekendNoteFor(kit, party ? items : items.slice(0, 1), dayTs)}
              onPick={booking.pickSlot}
              soonest={
                config.screens.soonest
                  ? {
                      resolveStylist: (resourceId) => stylistFace(catalogue.resources, resourceId),
                    }
                  : undefined
              }
              dayFullness={config.screens.dayFullness}
              layout={config.screens.wideLayouts ? 'adaptive' : 'stack'}
              party={
                party
                  ? {
                      items,
                      mode: state.partyMode,
                      slots: slots.party,
                      chipEndTs: (slot) => wizard.visitEndTs(items, slot.startTs, 'sequential'),
                      // Only a back-to-back family is offered the simultaneous rescue.
                      alternativeFor:
                        state.partyMode === 'sequential'
                          ? (dayTs) =>
                              kit.partySlots.partyAlternative({
                                sequential: slots.party,
                                parallel: slots.alternatives,
                                dayTs,
                              })
                          : undefined,
                      resolveStylistName: catalogue.resolveStylistName,
                      onPick: booking.pickPartySlot,
                    }
                  : undefined
              }
              classNames={timeClassNames}
              components={timeComponents(resolved)}
            />
          </StampSlotsEmptyTestId>
        ) : slots.failed ? (
          <SlotsUnavailable kit={kit} onRetry={booking.refresh} />
        ) : (
          // The step's own shape, so nothing below it moves when it fills in.
          <TimeScreenSkeleton
            {...timeSkeletonProps(kit, paysSurcharge(items), party, slots.days.length)}
          />
        )}
      </div>
      {slots.ready && slots.failed ? (
        <SlotsUnavailable kit={kit} onRetry={booking.refresh} />
      ) : null}
      {slots.ready && slots.loadingMore ? (
        <p role="status" className="text-sm text-muted-foreground">
          {screenLabels(labels)['time.loading']}
        </p>
      ) : null}
      {/* Once, outside the skeleton-or-step switch, so a re-read cannot remount it. */}
      <TakenToast labels={screenLabels(labels)} takenSlotTs={slots.takenSlotTs} />
    </>
  );
}

/**
 * The details step's recap (`config.screens.recap`): the day, hours, who and
 * total of the booking the form below submits, «edit» back to the time step,
 * and a swap to another stylist free at that minute.
 */
function RecapStep({ booking, resolved }: StepProps) {
  const { kit, state, catalogue, slots } = booking;
  const recap = useMemo(
    () => recapProps(kit, state, catalogue.resources, slots.single),
    [kit, state, catalogue.resources, slots.single]
  );
  return (
    <BookingRecap
      lines={recap.lines}
      totalOre={booking.derived.total}
      format={kit.format}
      labels={screenLabels(kit.labels)}
      onEdit={() => booking.dispatch({ type: 'goToStep', step: 'when' })}
      alternatives={recap.alternatives}
      onSwap={booking.swapStylist}
      classNames={resolved.classNames.recap}
    />
  );
}

function timeComponents({ components }: ResolvedBooking) {
  return {
    DayChip: withDayTestId(components.DayChip),
    TimeChip: withSlotTestId(components.TimeChip),
  };
}

function DetailsStep({ booking, resolved }: StepProps) {
  const { kit, state } = booking;
  const guardian = booking.login.guardian;
  const lines = useMemo(() => detailsLines(kit, state), [kit, state]);
  return (
    <DetailsScreen
      state={forMedaScreen(state)}
      onChange={booking.dispatch}
      onSubmit={booking.submit}
      lines={lines}
      totalOre={booking.derived.total}
      {...detailsScreenBase(kit)}
      submitting={booking.submitting}
      submissionNonce={booking.submissionNonce}
      family={guardian?.family}
      guardianPhone={guardian?.phone ?? null}
      // The address they logged in with: the booking is theirs, by that address.
      emailReadOnly={kit.config.account.required && guardian !== null}
      emailRequired={kit.config.details.emailRequired}
      format={kit.format}
      labels={screenLabels(kit.labels)}
      classNames={resolved.classNames.details}
      components={
        resolved.components.FamilyChip ? { FamilyChip: resolved.components.FamilyChip } : undefined
      }
    />
  );
}

/**
 * «Bekreft» under `account.required` for a parent not logged in: «Nesten
 * ferdig», a line, and the login — Vipps, or e-mail — in place of the form.
 * The heading carries the details step's id, so the focus a step change moves
 * lands here, and the form's heading takes it over once the parent is in.
 */
function AccountGate({
  booking,
  resolved,
  actions,
  overrides,
  onSignedIn,
}: StepProps & {
  actions: NonNullable<BookingWizardProps['actions']>;
  overrides: BookingOverrides;
  onSignedIn: (guardian: Parameters<BookingController['login']['signIn']>[0]) => void;
}) {
  const { labels } = booking.kit;
  const { classNames } = resolved;
  // The details screen's own root and heading slots, after the same defaults.
  const slot = (base: string, extra: string | undefined) => [base, extra].filter(Boolean).join(' ');
  return (
    <section
      aria-labelledby={STEP_HEADINGS.details}
      className={slot('space-y-6', classNames.details?.root)}
    >
      <h2
        id={STEP_HEADINGS.details}
        tabIndex={-1}
        className={slot(
          'font-sans text-2xl font-bold outline-none md:text-3xl',
          classNames.details?.heading
        )}
      >
        {labelText(labels['wizard.account.heading'])}
      </h2>
      <LiveStatus
        text={booking.login.sessionLost ? labelText(labels['wizard.account.sessionLost']) : null}
        className="text-sm font-medium empty:hidden"
      />
      <p className="text-muted-foreground">{labelText(labels['wizard.account.intro'])}</p>
      {/* What the login is for: the hour held, in the summary bar's own words and slot. */}
      <p
        className={slot(
          'rounded-lg border border-border bg-card px-4 py-3 text-sm font-medium',
          classNames.summary?.line
        )}
      >
        {booking.derived.summary}
      </p>
      <LoginSheet
        {...overridesOf(overrides)}
        actions={actions}
        presentation="gate"
        resumePath={booking.login.resumePath}
        vippsConfirm={booking.login.vippsConfirm}
        onSignedIn={onSignedIn}
      />
    </section>
  );
}

function ConfirmationStep({
  booking,
  resolved,
  siteUrl,
  extra,
}: StepProps & { siteUrl?: string; extra?: ReactNode }) {
  const { kit } = booking;
  // Read once, so «today» cannot become «tomorrow» halfway down the card.
  const [now] = useState(() => Date.now());
  const confirmation = booking.confirmed as BookingConfirmation;
  // Which calendar this device opens best; read once, in the browser.
  // A confirmation only ever renders in the browser (it comes back from the
  // create call or from session storage), so `navigator` is there.
  const [platform] = useState(() => calendarPlatform(globalThis.navigator));
  const props = confirmationProps(kit, confirmation, siteUrl, platform);
  const hero = kit.config.screens.bookedHero;
  const { address, mapsUrl } = kit.config.contact;
  const hours = kit.config.policy.freeChangeHours;
  const freeUntil = hours === null ? null : props.startTs - hours * 60 * 60_000;
  // By the id each line was booked with, never by name: a display name is
  // cleaned («Bjarne (Salong Demo)» → «Bjarne») and two stylists can share one.
  const photoOf = (bookingId: string) => {
    const index = confirmation.bookings.findIndex((booked) => booked.id === bookingId);
    // Every confirmed line was booked, so its index has a resource.
    const resourceId = confirmation.submitted.resourceIds[index] as string | null;
    return stylistFace(booking.catalogue.resources, resourceId)?.photoUrl ?? null;
  };
  return (
    <Confirmation
      {...props}
      {...(hero
        ? {
            layout: 'hero' as const,
            lines: props.lines.map((line) => ({
              ...line,
              stylistPhotoUrl: photoOf(line.bookingId),
            })),
            directionsHref:
              mapsUrl ??
              (address
                ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`
                : null),
            // A deadline already behind us is not a promise: a same-day booking
            // inside the window gets no «free until».
            freeChangeUntilTs: freeUntil !== null && freeUntil > now ? freeUntil : null,
          }
        : {})}
      afterActions={extra}
      onStartOver={booking.startOver}
      now={now}
      format={kit.format}
      labels={screenLabels(kit.labels)}
      classNames={resolved.classNames.confirmation}
      components={
        resolved.components.PartyLine ? { PartyLine: resolved.components.PartyLine } : undefined
      }
    />
  );
}

/**
 * «Have an account? Log in» — or, once the parent is known, nothing at all
 * for one who arrived logged in, and one line saying so for one who logged in
 * from the sheet.
 */
function LoginRow({
  booking,
  actions,
  overrides,
  onSignedIn,
}: {
  booking: BookingController;
  actions: NonNullable<BookingWizardProps['actions']>;
  overrides: BookingOverrides;
  onSignedIn: (guardian: Parameters<BookingController['login']['signIn']>[0]) => void;
}) {
  const { arrivedAs, signedIn, resumePath } = booking.login;
  const { labels } = booking.kit;
  if (signedIn === null && arrivedAs !== null) return null;
  // Named only by the login itself: an unreadable profile is «Logget inn»,
  // never the name of whoever the page arrived as.
  const who = signedIn?.guardian ?? null;
  const name =
    who === null
      ? null
      : [who.firstName, who.lastName].filter(Boolean).join(' ').trim() || who.email;
  const confirmation =
    signedIn === null
      ? null
      : name === null
        ? labelText(labels['wizard.signedIn'])
        : fill(labels['wizard.signedInAs'], { name });
  return (
    <div>
      {signedIn === null && (
        <LoginSheet
          {...overridesOf(overrides)}
          actions={actions}
          presentation="sheet"
          resumePath={resumePath}
          onSignedIn={onSignedIn}
        />
      )}
      <LiveStatus text={confirmation} className="text-sm text-muted-foreground empty:hidden" />
    </div>
  );
}

/**
 * The props the time step's skeleton needs to draw the step's own boxes: the
 * same `soonest`, `dayFullness` and `layout` the step gets (see `WhenStep`), a
 * group per daypart, and the weekend row when the basket pays a surcharge.
 *
 * `soonest`, `dayFullness`, `layout` and `dayparts` are drawn by meda's
 * `TimeScreenSkeleton` from 3.20.0; an older meda ignores them and draws its
 * stacked chip row, as before. They are typed here rather than through
 * meda's props so this builds against either.
 */
function timeSkeletonProps(
  kit: BookingKit,
  surcharge: boolean,
  party: boolean,
  days: number
): ComponentProps<typeof TimeScreenSkeleton> & TimeSkeletonShape {
  const { screens } = kit.config;
  return {
    labels: screenLabels(kit.labels),
    days,
    monthView: true,
    surchargeRow: surcharge,
    // As `WhenStep` passes it: never for a family, which gets no «free soon» row.
    soonest: screens.soonest && !party ? { resolveStylist: noStylistYet } : undefined,
    dayFullness: screens.dayFullness,
    layout: screens.wideLayouts ? 'adaptive' : 'stack',
    dayparts: kit.dayparts.length,
  };
}

/** Whether any service in the basket (extras included) has a weekend surcharge. */
function paysSurcharge(items: WizardState['items']): boolean {
  return items.some((item) =>
    visitServicesOf(item).some((service) => service.weekendSurchargePct > 0)
  );
}

/** The shape props of meda ≥ 3.20's `TimeScreenSkeleton` (see `timeSkeletonProps`). */
interface TimeSkeletonShape {
  soonest?: { resolveStylist?: (resourceId: string) => null };
  dayFullness?: boolean;
  layout?: 'stack' | 'adaptive';
  dayparts?: number;
}

/** Holds the stylist line on a skeleton «free soon» card; nobody is named before the openings land. */
const noStylistYet = (): null => null;

/** A grey bar of the given box classes. */
function Bar({ className, testId }: { className: string; testId?: string }) {
  return (
    <span data-testid={testId} className={`block animate-pulse rounded bg-muted ${className}`} />
  );
}

/** The wizard header's shape: the back button's room, the title and progress, the step bar. */
function HeaderSkeleton() {
  return (
    <div aria-hidden="true" className="space-y-3">
      <div className="flex items-center gap-3">
        <span className="size-9 shrink-0 animate-pulse rounded-full bg-muted" />
        <span className="flex flex-col gap-1.5">
          <span className="h-4 w-24 animate-pulse rounded bg-muted" />
          <span className="h-3 w-36 animate-pulse rounded bg-muted" />
        </span>
      </div>
      <span className="block h-1.5 w-full animate-pulse rounded-full bg-muted" />
    </div>
  );
}

/** A labelled input: the label's line, the 48 px box, and `slot` lines kept for its error. */
function FieldSkeleton({ box = 'h-12', slot = 0 }: { box?: string; slot?: number }) {
  return (
    <div className="grid gap-2">
      <Bar className="h-3.5 w-28" />
      <Bar className={box} />
      {slot > 0 && <span className="block" style={{ minHeight: `${slot * 1.25}rem` }} />}
    </div>
  );
}

/**
 * What the restore gate shows while a refreshed tab gets its booking back:
 * the shape of the screen it will land on (`target`), so that screen replaces
 * it without everything under it moving.
 */
/** What the details step draws around (or instead of) its form, for its restore skeleton. */
interface DetailsSkeletonShape {
  /** `account.required` and nobody logged in: the account gate in place of the form. */
  gated: boolean;
  /** `screens.recap`: the recap card above the form. */
  recap: boolean;
  /** The login row's line («Har du konto? Logg inn» or «Logget inn»). */
  loginRow: boolean;
  /** A logged-in parent with saved children: each guest seat's family chips. */
  familyChips: boolean;
  /** `party.maxPeople`: the most guest seats the server's copy may need. */
  maxPeople: number;
}

/** Every `RestoreVisit`, for the server's copy of the time skeleton. */
const RESTORE_VISITS: readonly RestoreVisit[] = [
  'one',
  'party',
  'one-surcharge',
  'party-surcharge',
];

/** The class that shows a visit's time skeleton when the gate script names it. */
const VISIT_SHOWN: Readonly<Record<RestoreVisit, string>> = {
  one: 'hidden group-data-[restore-visit=one]:block',
  party: 'hidden group-data-[restore-visit=party]:block',
  'one-surcharge': 'hidden group-data-[restore-visit=one-surcharge]:block',
  'party-surcharge': 'hidden group-data-[restore-visit=party-surcharge]:block',
};

/**
 * The class that shows guest seat `n`'s fieldset (1-based) when the gate
 * script's `data-restore-guests` lists `n` — literal, for Tailwind.
 */
const GUEST_SHOWN: readonly string[] = [
  'hidden group-data-[restore-guests~=1]:block',
  'hidden group-data-[restore-guests~=2]:block',
  'hidden group-data-[restore-guests~=3]:block',
  'hidden group-data-[restore-guests~=4]:block',
  'hidden group-data-[restore-guests~=5]:block',
  'hidden group-data-[restore-guests~=6]:block',
];
/** The class that shows the lone line's bare guest fields. */
const GUEST_SOLO_SHOWN = 'hidden group-data-[restore-guests=solo]:block';

/**
 * One guest seat's name and birth year as meda's `DetailsScreen` draws them:
 * the family chips' row for a parent with saved children, then the two
 * fields side by side — in a bordered fieldset with the line's legend when
 * the visit has more than one line.
 */
function GuestFieldsSkeleton({ fieldset, chips }: { fieldset: boolean; chips: boolean }) {
  const fields = (
    <div className="space-y-3">
      {chips && <Bar className="h-8 w-40 rounded-full" />}
      <div className="grid grid-cols-[1fr_7rem] gap-3">
        <FieldSkeleton />
        <FieldSkeleton />
      </div>
    </div>
  );
  return fieldset ? (
    <fieldset
      data-testid="restore-skeleton-guest"
      className="space-y-2 rounded-lg border border-border px-5 py-4"
    >
      <legend className="px-1">
        <Bar className="h-5 w-28" />
      </legend>
      {fields}
    </fieldset>
  ) : (
    <div data-testid="restore-skeleton-guest">{fields}</div>
  );
}

/**
 * The details form's guest seats: the known count's own (in the browser), or
 * the server's copy of every count it may be, each shown by the gate script's
 * `data-restore-guests`.
 */
function guestSeatsSkeleton(guests: RestoreGuests | null, details: DetailsSkeletonShape) {
  const chips = details.familyChips;
  if (guests === 'solo') return <GuestFieldsSkeleton fieldset={false} chips={chips} />;
  if (guests !== null) {
    return Array.from({ length: guests }, (_, index) => (
      // biome-ignore lint/suspicious/noArrayIndexKey: identical placeholders; the index is the identity
      <GuestFieldsSkeleton key={index} fieldset chips={chips} />
    ));
  }
  const seats = details.maxPeople > 1 ? Math.min(details.maxPeople, RESTORE_GUESTS_MAX) : 0;
  return (
    <>
      <div className={GUEST_SOLO_SHOWN}>
        <GuestFieldsSkeleton fieldset={false} chips={chips} />
      </div>
      {GUEST_SHOWN.slice(0, seats).map((shown) => (
        <div key={shown} className={shown}>
          <GuestFieldsSkeleton fieldset chips={chips} />
        </div>
      ))}
    </>
  );
}

/** The time step's skeleton for a restored visit of the given shape. */
function visitTimeSkeleton(kit: BookingKit, days: number, visit: RestoreVisit) {
  return (
    <TimeScreenSkeleton
      {...timeSkeletonProps(kit, visit.endsWith('surcharge'), visit.startsWith('party'), days)}
    />
  );
}

function RestoreSkeleton({
  target,
  kit,
  days,
  details,
  visit,
  guests,
  text,
}: {
  target: RestoreTarget;
  kit: BookingKit;
  days: number;
  details: DetailsSkeletonShape;
  /** The visit's shape when known (in the browser); `null` draws each, for the gate to pick. */
  visit: RestoreVisit | null;
  /** The details form's guest seats when known (in the browser); `null` draws each, for the gate to pick. */
  guests: RestoreGuests | null;
  text: string;
}) {
  let screen: ReactNode;
  if (target === 'pending') {
    // A replay still owed an answer may land on the confirmation or back on
    // the wizard. No header, no confident layout: one neutral block either
    // replaces, rather than a confirmation that may never come.
    screen = (
      <div aria-hidden="true" className="space-y-6">
        <Bar className="h-8 w-56 md:h-9" />
        <Bar className="h-64 rounded-lg" />
      </div>
    );
  } else if (target === 'confirmation') {
    // No wizard header over a confirmation.
    screen = kit.config.screens.bookedHero ? (
      <div aria-hidden="true" className="space-y-5">
        <div className="flex flex-col items-center gap-3 pt-2">
          <Bar className="h-[7.5rem] w-28 rounded-xl" />
          <Bar className="h-8 w-56 md:h-9" />
          <Bar className="h-4 w-40" />
        </div>
        <Bar className="h-40 rounded-lg" />
        <div className="grid grid-cols-2 gap-2">
          <Bar className="h-[54px] rounded-lg" />
          <Bar className="h-[54px] rounded-lg" />
        </div>
      </div>
    ) : (
      <div aria-hidden="true" className="space-y-6">
        <Bar className="h-8 w-64 md:h-9" />
        <Bar className="h-32 rounded-lg" />
        <Bar className="h-5 w-48" />
        <div className="flex flex-wrap gap-4">
          <Bar className="h-5 w-32" />
          <Bar className="h-5 w-32" />
        </div>
      </div>
    );
  } else if (target === 'details') {
    // The details step as the shell lays it out: the recap, the login row,
    // then the form field by field (with the room meda keeps for the phone's
    // two-line error) — or, for a parent who must log in first, the gate.
    screen = (
      <div className="space-y-8">
        <HeaderSkeleton />
        {details.recap && <Bar testId="restore-skeleton-recap" className="h-[6.5rem] rounded-lg" />}
        {details.loginRow && <Bar testId="restore-skeleton-login" className="h-5 w-64" />}
        {details.gated ? (
          <div aria-hidden="true" data-testid="restore-skeleton-gate" className="space-y-6">
            <Bar className="h-8 w-56 md:h-9" />
            <Bar className="h-5 w-72" />
            <Bar className="h-[2.875rem] rounded-lg" />
            {/* The login's two ways in, Vipps and e-mail. */}
            <Bar className="h-[54px] w-full rounded-[4px]" />
            <Bar className="h-[54px] w-full rounded-[4px]" />
          </div>
        ) : (
          <div aria-hidden="true" data-testid="restore-skeleton-form" className="space-y-6">
            <Bar className="h-8 w-56 md:h-9" />
            <FieldSkeleton slot={2} />
            <FieldSkeleton />
            {/* Each seat step 1 did not name: its name and birth year. */}
            {guestSeatsSkeleton(guests, details)}
            {/* The e-mail: its help line and the line kept for its error. */}
            <FieldSkeleton slot={2} />
            <FieldSkeleton box="h-[6.5rem]" />
            <div className="flex items-center gap-2">
              <Bar className="size-4" />
              <Bar className="h-4 w-56" />
            </div>
            <Bar className="h-[54px] w-full rounded-[4px]" />
          </div>
        )}
      </div>
    );
  } else {
    // `when`: the stylist row, then the time step's own skeleton, as `WhenStep` draws them.
    screen = (
      <div className="space-y-8">
        <HeaderSkeleton />
        <div aria-hidden="true" className="space-y-6">
          <Bar className="h-8 w-56 md:h-9" />
          <div className="flex gap-3 overflow-hidden">
            {['a', 'b', 'c', 'd'].map((key) => (
              <span
                key={key}
                className="block h-32 w-24 shrink-0 animate-pulse rounded-lg bg-muted"
              />
            ))}
          </div>
        </div>
        {visit !== null
          ? visitTimeSkeleton(kit, days, visit)
          : RESTORE_VISITS.map((shape) => (
              <div key={shape} className={VISIT_SHOWN[shape]}>
                {visitTimeSkeleton(kit, days, shape)}
              </div>
            ))}
      </div>
    );
  }
  return (
    <div data-testid="restore-skeleton" data-restore-target={target}>
      {/* Outside the busy subtree: assistive tech may hold back what is inside it. */}
      <LiveStatus text={text} />
      <div aria-busy="true">{screen}</div>
    </div>
  );
}

/**
 * Where the visitor is, the way back, and how much is left: a back arrow, the
 * title and «step N of 4», and one segment per step that IS the button to it —
 * tappable only where the machine's `canGoToStep` says so, and frozen while a
 * submission is in flight.
 */
function WizardHeader({
  kit,
  state,
  steps,
  submitting,
  answers,
  onGo,
}: {
  kit: BookingKit;
  state: WizardState;
  /** The steps on offer, in order: all four, or three without «who». */
  steps: readonly WizardStep[];
  submitting: boolean;
  answers: { who: string | null; services: string | null };
  onGo: (step: WizardStep) => void;
}) {
  const { labels, wizard } = kit;
  const stepLabel = (step: WizardStep) => labelText(labels[`wizard.step.${step}`]);
  const index = steps.indexOf(state.step);
  const previous = index > 0 ? steps[index - 1] : null;
  const canGoBack = previous !== null && !submitting && wizard.canGoToStep(state, previous);
  if (kit.config.screens.compactHeader) {
    return (
      <CompactHeader
        kit={kit}
        state={state}
        steps={steps}
        submitting={submitting}
        answers={answers}
        canGoBack={canGoBack}
        previous={previous}
        onGo={onGo}
      />
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3">
        {canGoBack ? (
          <button
            type="button"
            aria-label={fill(labels['wizard.back'], { label: stepLabel(previous) })}
            onClick={() => onGo(previous)}
            className="flex size-9 shrink-0 items-center justify-center rounded-full border border-border text-foreground transition-colors hover:bg-muted"
          >
            <ArrowLeft aria-hidden="true" className="size-4" />
          </button>
        ) : (
          // Held rather than dropped, so the title does not shuffle sideways.
          <span aria-hidden="true" className="size-9 shrink-0" />
        )}
        <p className="min-w-0">
          <span className="block font-sans text-sm font-bold">{labels['wizard.title']}</span>
          <span className="block truncate text-xs text-muted-foreground">
            {fillParts(labels['wizard.progress'], {
              step: index + 1,
              total: steps.length,
              label: stepLabel(state.step),
            })}
          </span>
        </p>
      </div>

      <ol
        aria-label={labelText(labels['wizard.progressLabel'])}
        className="flex items-center gap-1.5"
      >
        {steps.map((step, position) => {
          const isCurrent = step === state.step;
          const reachable = !submitting && !isCurrent && wizard.canGoToStep(state, step);
          return (
            <li key={step} className="flex-1">
              <button
                type="button"
                disabled={!reachable}
                aria-current={isCurrent ? 'step' : undefined}
                onClick={() => onGo(step)}
                className={`block h-1.5 w-full rounded-full transition-colors ${
                  position <= index ? 'bg-primary' : 'bg-border'
                } ${reachable ? 'cursor-pointer' : 'cursor-default'}`}
              >
                <span className="sr-only">{stepLabel(step)}</span>
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/**
 * `screens.compactHeader`: one line under the site's own header — the way
 * back, the steps as crumbs that carry the answers so far («1 barn · Hva»),
 * and four small marks for how much is left. No title over the step's own
 * question, so the first choice sits higher on a phone.
 */
function CompactHeader({
  kit,
  state,
  steps,
  submitting,
  answers,
  canGoBack,
  previous,
  onGo,
}: {
  kit: BookingKit;
  state: WizardState;
  steps: readonly WizardStep[];
  submitting: boolean;
  answers: { who: string | null; services: string | null };
  canGoBack: boolean;
  previous: WizardStep | null;
  onGo: (step: WizardStep) => void;
}) {
  const { labels, wizard, format } = kit;
  const stepLabel = (step: WizardStep) => labelText(labels[`wizard.step.${step}`]);
  const index = steps.indexOf(state.step);
  // Only a crumb behind the current step is asked, so never «details», and
  // past the time step there is a time.
  const answerOf = (step: WizardStep): string | null => {
    if (step === 'who') return answers.who;
    if (step === 'service') return answers.services;
    return format.clock.when(state.startTs as number);
  };
  return (
    <div className="flex items-center gap-3">
      {canGoBack ? (
        <button
          type="button"
          // `canGoBack` is only true with a step before this one.
          aria-label={fill(labels['wizard.back'], { label: stepLabel(previous as WizardStep) })}
          onClick={() => onGo(previous as WizardStep)}
          className="flex size-9 shrink-0 items-center justify-center rounded-full border border-border text-foreground transition-colors hover:bg-muted"
        >
          <ArrowLeft aria-hidden="true" className="size-4" />
        </button>
      ) : null}
      <ol
        aria-label={labelText(labels['wizard.progressLabel'])}
        className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5 text-sm"
      >
        {steps.map((step, position) => {
          const isCurrent = step === state.step;
          const answer = position < index ? answerOf(step) : null;
          const reachable = !submitting && !isCurrent && wizard.canGoToStep(state, step);
          const text = answer ?? stepLabel(step);
          return (
            <li key={step} className="flex min-w-0 items-center gap-x-1.5">
              {position > 0 && (
                <span aria-hidden="true" className="text-muted-foreground">
                  ·
                </span>
              )}
              {isCurrent ? (
                <span aria-current="step" className="font-bold">
                  {text}
                </span>
              ) : reachable ? (
                <button
                  type="button"
                  onClick={() => onGo(step)}
                  className="truncate text-muted-foreground underline-offset-4 hover:underline"
                >
                  {answer !== null && <span className="sr-only">{stepLabel(step)}: </span>}
                  {text}
                </button>
              ) : (
                <span className="truncate text-muted-foreground">{text}</span>
              )}
            </li>
          );
        })}
      </ol>
      <span aria-hidden="true" className="flex shrink-0 items-center gap-1">
        {steps.map((step, position) => (
          <i
            key={step}
            className={`block h-1.5 w-4 rounded-full ${position <= index ? 'bg-primary' : 'bg-border'}`}
          />
        ))}
      </span>
    </div>
  );
}

/**
 * `screens.desktopPanel`: «Din time» beside the step from `lg` up — the same
 * answers the summary bar holds, the total, and «continue» where the step
 * moves on by a button (the details form has its own).
 */
function PanelStep({
  booking,
  multiSelect,
  whoSkipped,
}: {
  booking: BookingController;
  multiSelect: boolean;
  whoSkipped: boolean;
}) {
  const { kit, state, catalogue, slots } = booking;
  const { labels, config } = kit;
  const recap = useMemo(
    () => recapProps(kit, state, catalogue.resources, slots.single),
    [kit, state, catalogue.resources, slots.single]
  );
  // Who, not what: on the service step a family has people before it has items.
  const party = state.people.length > 1 || state.items.length > 1;
  const chosen = state.resolvedResourceId ?? state.resourceId;
  const face = stylistFace(catalogue.resources, chosen);
  const notes: BookingPanelNote[] = [];
  if (config.policy.freeChangeHours !== null) {
    notes.push({
      kind: 'change',
      text: fill(labels['wizard.panel.freeChange'], { hours: config.policy.freeChangeHours }),
    });
  }
  const payment = labelText(labels['wizard.panel.payment']);
  if (payment) notes.push({ kind: 'payment', text: payment });
  if (config.contact.address) notes.push({ kind: 'place', text: config.contact.address });
  const moves = state.step !== 'details' && !multiSelect;
  const panel = (
    <BookingPanel
      labels={screenLabels(labels)}
      format={kit.format}
      who={booking.derived.panelParts.who}
      services={booking.derived.panelParts.services}
      startTs={state.startTs}
      stylist={
        party
          ? undefined
          : face && {
              ...face,
              firstAvailable: state.resourceId === null && state.resolvedResourceId !== null,
            }
      }
      alternatives={recap.alternatives.map(({ resourceId, name, photoUrl }) => ({
        resourceId,
        name,
        photoUrl,
      }))}
      onSwap={booking.swapStylist}
      totalOre={state.items.length > 0 ? booking.derived.total : null}
      {...(moves ? { onContinue: booking.next, canContinue: booking.derived.canAdvance } : {})}
      notes={notes}
    />
  );
  // meda draws «who» as the list's first row whatever it is handed; with no
  // «who» step there is no answer to show there.
  return whoSkipped ? <div className="contents [&_dl>div:first-child]:hidden">{panel}</div> : panel;
}

/**
 * The openings could not be read — this site's failure, not a full day —
 * with the telephone as the rescue and a retry as the cheaper first try.
 */
function SlotsUnavailable({ kit, onRetry }: { kit: BookingKit; onRetry: () => void }) {
  const { labels, config, format } = kit;
  const phone = config.contact.phone;
  return (
    <div data-testid={BOOKING_TEST_IDS.slotsError} className="space-y-3">
      <p role="alert" className="rounded-lg border border-border bg-card px-5 py-4 text-sm">
        {labels['wizard.slotsUnavailable.lead']}
        {phone ? (
          <a
            href={format.telHref(phone)}
            aria-label={fill(labels['wizard.slotsUnavailable.callAria'], { phone })}
            className="font-semibold text-primary underline underline-offset-4"
          >
            {fillParts(labels['wizard.slotsUnavailable.call'], { phone })}
          </a>
        ) : (
          labels['wizard.slotsUnavailable.callPlain']
        )}
        {labels['wizard.slotsUnavailable.suffix']}
      </p>
      <BookingButtonOutline onClick={onRetry}>{labels['wizard.retry']}</BookingButtonOutline>
    </div>
  );
}

function BookingButtonOutline({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <BookingButton variant="outline" onClick={onClick}>
      {children}
    </BookingButton>
  );
}
