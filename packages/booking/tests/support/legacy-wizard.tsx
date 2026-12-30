/**
 * The wizard under the props the moved suites were written against — the
 * source app's `<BookingWizard services phone address initialSlots …>` — so
 * their render calls stay as they were. It maps them onto the package's
 * `config` / `seed` / `labels` / `actions` and changes nothing else.
 *
 * `phone` and `address` default to `null`, as the source's did; the parity
 * config is rebuilt with them as its contact (one config per pair, so a
 * re-render keeps the same kit).
 */

import type { ComponentProps } from 'react';
import { resolveBookingConfig } from '../../src/core/config';
import type {
  BookingDayDto,
  BookingGuardian,
  BookingResourceDto,
  BookingServiceDto,
  BookingSlotDto,
} from '../../src/core/types';
import type { PortalActions } from '../../src/react/actions';
import { BookingWizard as PackageWizard } from '../../src/react/BookingWizard';
import { TEST_LABELS } from './labels';
import { PARITY_CONFIG } from './parity-config';

export interface LegacyWizardProps {
  services: BookingServiceDto[];
  phone?: string | null;
  address?: string | null;
  initialSlots?: Record<string, BookingSlotDto[]>;
  initialResources?: BookingResourceDto[] | null;
  initialNextAvailable?: Record<string, Record<string, number>>;
  initialSchedule?: Record<string, BookingDayDto[]>;
  rangeStart?: number;
  rangeDays?: number;
  guardian?: BookingGuardian | null;
  /** `config.account.required` — a booking only for a logged-in parent. */
  accountRequired?: boolean;
  /** `config.details.emailRequired` — no booking without an e-mail address. */
  emailRequired?: boolean;
  /** Render without the login actions — a site that wired none. */
  noActions?: boolean;
  /** The monitoring tap. */
  onEvent?: ComponentProps<typeof PackageWizard>['onEvent'];
  /** The site's own content under the confirmation. */
  renderAfterConfirmation?: ComponentProps<typeof PackageWizard>['renderAfterConfirmation'];
  /** The site's Google Ads click, asked for when the booking is sent. */
  adClick?: ComponentProps<typeof PackageWizard>['adClick'];
  /** The site's ad source, asked for when a booking is built. */
  adSource?: ComponentProps<typeof PackageWizard>['adSource'];
}

const CONFIGS = new Map<string, ReturnType<typeof resolveBookingConfig>>();

/** The parity config with this contact. */
export function parityConfigWith(
  phone: string | null,
  address: string | null,
  accountRequired = false,
  emailRequired = false
) {
  const key = JSON.stringify([phone, address, accountRequired, emailRequired]);
  let config = CONFIGS.get(key);
  if (config === undefined) {
    config = resolveBookingConfig({
      ...PARITY_CONFIG,
      contact: { ...PARITY_CONFIG.contact, phone, address },
      account: { required: accountRequired },
      details: { emailRequired },
    });
    CONFIGS.set(key, config);
  }
  return config;
}

let ACTIONS: Pick<PortalActions, 'startLogin' | 'startVipps'> = {
  startLogin: async () => ({ status: 'sent' }),
};

/** The login actions every legacy render hands the wizard (the suites mock them). */
export function setLegacyWizardActions(actions: Pick<PortalActions, 'startLogin' | 'startVipps'>) {
  ACTIONS = actions;
}

export function BookingWizard({
  services,
  phone = null,
  address = null,
  initialSlots,
  initialResources,
  initialNextAvailable,
  initialSchedule,
  rangeStart,
  rangeDays,
  guardian,
  accountRequired = false,
  emailRequired = false,
  noActions = false,
  onEvent,
  renderAfterConfirmation,
  adClick,
  adSource,
}: LegacyWizardProps) {
  return (
    <PackageWizard
      config={parityConfigWith(phone, address, accountRequired, emailRequired)}
      labels={TEST_LABELS}
      actions={noActions ? undefined : ACTIONS}
      seed={{
        services,
        resources: initialResources,
        slots: initialSlots,
        nextAvailable: initialNextAvailable,
        schedules: initialSchedule,
        fromTs: rangeStart,
      }}
      rangeDays={rangeDays}
      guardian={guardian}
      onEvent={onEvent}
      renderAfterConfirmation={renderAfterConfirmation}
      adClick={adClick}
      adSource={adSource}
    />
  );
}
