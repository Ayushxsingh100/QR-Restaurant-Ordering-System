import { useState } from 'react';
import type { Body } from './api.ts';
import { Check, Field, Select, value } from './ui.tsx';

type Profile = Body<'updateRestaurant'>;
type Hour = Profile['hours'][number];
const weekdays = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

export function Hours({
  name,
  initial = [],
}: {
  name: string;
  initial?: Hour[];
}) {
  const [rows, setRows] = useState(() =>
    initial.map((hour, index) => ({ id: index, hour })),
  );
  const [sequence, setSequence] = useState(initial.length);
  function update(id: number, change: Partial<Hour>) {
    setRows((previous) =>
      previous.map((row) =>
        row.id === id ? { id, hour: { ...row.hour, ...change } } : row,
      ),
    );
  }
  return (
    <fieldset className="live-hours">
      <legend>{name}</legend>
      {rows.length === 0 && (
        <p className="live-muted">No time windows entered.</p>
      )}
      {rows.map(({ id, hour }, index) => (
        <div className="live-row" key={id}>
          <Select
            label="Day"
            value={hour.day}
            onChange={(e) => update(id, { day: Number(e.currentTarget.value) })}
          >
            {weekdays.map((day, position) => (
              <option value={position} key={day}>
                {day}
              </option>
            ))}
          </Select>
          <Field
            label="Opens"
            required
            type="time"
            value={hour.opens}
            onChange={(e) => update(id, { opens: e.currentTarget.value })}
          />
          <Field
            label="Closes"
            required
            type="time"
            value={hour.closes}
            onChange={(e) => update(id, { closes: e.currentTarget.value })}
          />
          <button
            type="button"
            aria-label={'Remove time window ' + (index + 1)}
            onClick={() =>
              setRows((previous) => previous.filter((row) => row.id !== id))
            }
          >
            Remove
          </button>
        </div>
      ))}
      <input
        type="hidden"
        name="hours"
        value={JSON.stringify(rows.map((row) => row.hour))}
      />
      <button
        type="button"
        disabled={rows.length >= 21}
        onClick={() => {
          setRows((previous) => [
            ...previous,
            { id: sequence, hour: { day: 1, opens: '09:00', closes: '21:00' } },
          ]);
          setSequence(sequence + 1);
        }}
      >
        Add time window
      </button>
    </fieldset>
  );
}

export function readHours(data: FormData): Hour[] {
  return JSON.parse(value(data, 'hours') || '[]') as Hour[];
}

export function ProfileFields({
  profile,
  lockCurrency = false,
}: {
  profile?: Profile;
  lockCurrency?: boolean;
}) {
  return (
    <div className="live-grid">
      <Field
        label="Restaurant name"
        name="name"
        required
        maxLength={100}
        defaultValue={profile?.name}
      />
      <Field
        label="Public slug"
        name="slug"
        required
        minLength={2}
        maxLength={63}
        pattern="[a-z0-9]+(-[a-z0-9]+)*"
        defaultValue={profile?.slug}
      />
      <Field
        label="Contact email"
        name="contactEmail"
        type="email"
        defaultValue={profile?.contactEmail ?? ''}
      />
      <Field
        label="Contact phone"
        name="contactPhone"
        type="tel"
        defaultValue={profile?.contactPhone ?? ''}
      />
      <Field
        label="Default time zone"
        name="timezone"
        required
        defaultValue={profile?.timezone ?? 'Asia/Kolkata'}
      />
      <Field
        label="Menu currency code"
        name="currency"
        required
        pattern="[A-Z]{3}"
        defaultValue={profile?.currency ?? 'INR'}
        readOnly={lockCurrency}
      />
      <Field
        label="Menu language code"
        name="language"
        required
        pattern="[a-z]{2,3}(-[A-Z]{2})?"
        defaultValue={profile?.language ?? 'en-IN'}
      />
    </div>
  );
}

export function BrandingFields({
  branding,
  readOnly = false,
  hideLogo = false,
  logoId,
  onLogoChange,
}: {
  branding?: Profile['branding'] | undefined;
  readOnly?: boolean;
  hideLogo?: boolean;
  logoId?: string;
  onLogoChange?: (id: string) => void;
}) {
  return (
    <fieldset>
      <legend>Restaurant branding</legend>
      <div className="live-grid">
        <Field
          label="Display name"
          name="displayName"
          required
          maxLength={100}
          defaultValue={branding?.displayName}
          readOnly={readOnly}
        />
        <Field
          label="Tagline"
          name="tagline"
          maxLength={240}
          defaultValue={branding?.tagline}
          readOnly={readOnly}
        />
      </div>
      {!hideLogo && (
        <details className="profile-advanced">
          <summary>Use a previously uploaded logo</summary>
          <Field
            label="Existing logo media ID"
            name="logoMediaId"
            {...(logoId === undefined
              ? { defaultValue: branding?.logoMediaId ?? '' }
              : {
                  value: logoId,
                  onChange: (event) =>
                    onLogoChange?.(event.currentTarget.value),
                })}
            readOnly={readOnly}
          />
        </details>
      )}
    </fieldset>
  );
}

export function readBranding(data: FormData): Profile['branding'] {
  return {
    displayName: value(data, 'displayName'),
    tagline: value(data, 'tagline'),
    logoMediaId: value(data, 'logoMediaId') || null,
  };
}

export function readProfile(data: FormData): Profile {
  return {
    name: value(data, 'name'),
    slug: value(data, 'slug'),
    contactEmail: value(data, 'contactEmail') || null,
    contactPhone: value(data, 'contactPhone') || null,
    timezone: value(data, 'timezone'),
    currency: value(data, 'currency'),
    language: value(data, 'language'),
    hours: readHours(data),
    branding: readBranding(data),
  };
}

export function BranchFields({
  branch,
}: {
  branch?: Body<'createBranch'> | undefined;
}) {
  return (
    <div className="live-grid">
      <Field
        label="Branch name"
        name="branchName"
        required
        maxLength={100}
        defaultValue={branch?.name}
      />
      <Field
        label="Branch time zone"
        name="branchTimezone"
        required
        defaultValue={branch?.timezone ?? 'Asia/Kolkata'}
      />
      <Check
        name="branchActive"
        label="Branch active"
        defaultChecked={branch?.active ?? true}
      />
    </div>
  );
}

export function readBranch(data: FormData): Body<'createBranch'> {
  return {
    name: value(data, 'branchName'),
    timezone: value(data, 'branchTimezone'),
    active: data.has('branchActive'),
  };
}
