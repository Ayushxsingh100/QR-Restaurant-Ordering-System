import { useEffect, useMemo, useState } from 'react';
import qrcode from 'qrcode-generator';
import { api, ApiError, mediaUrl } from './api.ts';
import type { Output, Scope } from './api.ts';
import { Confirm, TaskStatus, useTask } from './ui.tsx';
import { shareWhatsApp } from './sharing.ts';

type Card = { qr: Output<'getQr'>; logo?: string; brand?: string };
const filename = (label: string) =>
  'dineflow-' +
  (label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'table') +
  '-qr.gif';

function Printable({
  card,
  label,
  brand,
}: {
  card: Card;
  label: string;
  brand: string;
}) {
  const source = useMemo(() => {
    const generator = qrcode(0, 'M');
    generator.addData(card.qr.url);
    generator.make();
    return generator.createDataURL(8, 32);
  }, [card.qr.url]);
  return (
    <>
      <figure className="live-qr-print">
        {card.logo && (
          <img
            src={card.logo}
            alt=""
            width={52}
            height={52}
            referrerPolicy="no-referrer"
          />
        )}
        <figcaption>
          <strong>{card.brand ?? brand}</strong>
          <span>{label}</span>
        </figcaption>
        <img
          className="live-qr"
          src={source}
          alt={'Scannable QR for ' + label}
          width={224}
          height={224}
        />
        <p>Scan with your phone camera to view the menu.</p>
      </figure>
      <div className="live-actions">
        <a className="live-button" href={source} download={filename(label)}>
          Download QR image
        </a>
        <button type="button" onClick={() => window.print()}>
          Print table card
        </button>
        <a href={shareWhatsApp(card.qr.url)} target="_blank" rel="noreferrer">
          Share table QR link on WhatsApp
        </a>
        <a href={card.qr.url} target="_blank" rel="noreferrer">
          Open table menu for staff-assisted ordering
        </a>
      </div>
    </>
  );
}

export default function QrCard({
  token,
  scope,
  table,
  brand,
  owner,
}: {
  token: string;
  scope: Scope;
  table: Output<'createTable'>;
  brand: Output<'getRestaurant'>['branding'] | undefined;
  owner: boolean;
}) {
  const [card, setCard] = useState<Card>();
  const [status, setStatus] = useState('Status unchecked');
  const task = useTask();
  const params = { ...scope, tableId: table.id };

  async function receive(qr: Output<'getQr'>) {
    const url = new URL(qr.url);
    const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
    if (
      url.username ||
      url.password ||
      !(url.protocol === 'https:' || (loopback && url.protocol === 'http:')) ||
      new URLSearchParams(url.hash.slice(1)).get('qr') !== qr.token
    ) {
      throw new ApiError(
        'UNAVAILABLE',
        'The API returned an invalid table QR URL.',
      );
    }
    const identity = await api('publicMenu', {
      body: { qrToken: qr.token, limit: 1 },
    }).catch(() => undefined);
    const logo = mediaUrl(identity?.restaurant.branding.logoUrl ?? null);
    setCard({
      qr,
      ...(logo ? { logo } : {}),
      ...(identity ? { brand: identity.restaurant.branding.displayName } : {}),
    });
    setStatus('Active QR');
  }

  function preview() {
    void task.run(async () => {
      setCard(undefined);
      setStatus('Status unchecked');
      try {
        await receive(await api('getQr', { token, params }));
      } catch (error) {
        if (error instanceof ApiError && error.code === 'NOT_FOUND')
          setStatus('No retrievable active QR');
        else throw error;
      }
    });
  }
  useEffect(() => {
    if (table.active) preview();
    // The preview is read once per table; reading never changes the QR.
  }, [table.id, table.active]);

  return (
    <section
      className="live-qr-tools"
      aria-label={'QR tools for ' + table.label}
    >
      <h3>Permanent table QR</h3>
      <p role="status">{table.active ? status : 'Table inactive'}</p>
      <TaskStatus task={task} />
      {card && table.active ? (
        <Printable
          card={card}
          label={table.label}
          brand={brand?.displayName ?? 'DineFlow QR'}
        />
      ) : (
        <button
          type="button"
          disabled={!table.active || task.busy}
          onClick={preview}
        >
          Show QR
        </button>
      )}
      {owner && (
        <details>
          <summary>QR security (only if compromised)</summary>
          <p>
            Keep the printed QR for every visit. Replacing or revoking it will
            invalidate the old card.
          </p>
          <div className="live-actions">
            <Confirm
              text="Regenerate QR and invalidate previous cards"
              disabled={!table.active || task.busy}
              action={() =>
                void task.run(async () => {
                  const qr = await api('rotateQr', { token, params });
                  setCard(undefined);
                  await receive(qr);
                }, 'QR regenerated. Replace the previous printed cards.')
              }
            />
            <Confirm
              text="Revoke QR"
              disabled={task.busy}
              action={() =>
                void task.run(async () => {
                  await api('revokeQr', { token, params });
                  setCard(undefined);
                  setStatus('QR revoked');
                }, 'QR revoked.')
              }
            />
          </div>
        </details>
      )}
    </section>
  );
}
