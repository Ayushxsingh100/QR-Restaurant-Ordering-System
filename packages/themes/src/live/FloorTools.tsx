import { useState } from 'react';
import qrcode from 'qrcode-generator';
import { api, mediaUrl } from './api.ts';
import type { Output, Scope } from './api.ts';
import { Check, Panel, TaskStatus, useTask } from './ui.tsx';

type Table = Output<'listTables'>['items'][number];
type Access = { token: string; scope: Scope };
export function BulkQr({
  token,
  scope,
  tables,
  brand,
}: Access & { tables: Table[]; brand: string }) {
  const [ids, setIds] = useState<string[]>([]);
  const [cards, setCards] = useState<
    { id: string; label: string; source: string | null }[]
  >([]);
  const [logo, setLogo] = useState<string>();
  const task = useTask();
  const current = ids.filter((id) => tables.some((table) => table.id === id));
  function prepare() {
    void task.run(async () => {
      const result = await api('bulkQr', {
        token,
        params: scope,
        body: { ids: current },
      });
      const good = result.cards.find((card) => card.url);
      const qrToken = good?.url
        ? new URLSearchParams(new URL(good.url).hash.slice(1)).get('qr')
        : null;
      if (qrToken) {
        const menu = await api('publicMenu', {
          body: { qrToken, limit: 1 },
        }).catch(() => undefined);
        setLogo(mediaUrl(menu?.restaurant.branding.logoUrl ?? null));
      }
      setCards(
        result.cards.map((card) => {
          if (!card.url)
            return { id: card.id, label: card.label, source: null };
          const code = qrcode(0, 'M');
          code.addData(card.url);
          code.make();
          return {
            id: card.id,
            label: card.label,
            source: code.createDataURL(8, 32),
          };
        }),
      );
    }, 'QR cards prepared.');
  }
  const valid = cards.filter((card): card is typeof card & { source: string } =>
    Boolean(card.source),
  );
  function download() {
    void task.run(async () => {
      const canvas = document.createElement('canvas');
      canvas.width = 640;
      canvas.height = Math.ceil(valid.length / 2) * 330;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Canvas unavailable');
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      const images = await Promise.all(
        valid.map(async (card) => {
          const img = new Image();
          img.src = card.source;
          await img.decode();
          return img;
        }),
      );
      context.fillStyle = '#121a14';
      context.textAlign = 'center';
      context.font = 'bold 17px sans-serif';
      context.imageSmoothingEnabled = false;
      valid.forEach((card, index) => {
        const x = (index % 2) * 320,
          y = Math.floor(index / 2) * 330;
        context.fillText(brand, x + 160, y + 30, 285);
        context.fillText(card.label, x + 160, y + 55, 285);
        const img = images[index];
        if (img) context.drawImage(img, x + 46, y + 74, 228, 228);
      });
      const link = document.createElement('a');
      link.href = canvas.toDataURL('image/png');
      link.download = 'dineflow-table-qr-cards.png';
      link.click();
    }, 'QR sheet downloaded.');
  }
  return (
    <details>
      <summary>Bulk QR cards</summary>
      <Panel title="Prepare printable cards">
        <div className="live-actions">
          <button
            type="button"
            onClick={() =>
              setIds(
                tables
                  .filter((table) => table.active)
                  .slice(0, 25)
                  .map((table) => table.id),
              )
            }
          >
            Select active tables on this page
          </button>
          <button
            type="button"
            onClick={() => {
              setIds([]);
              setCards([]);
            }}
          >
            Clear selection
          </button>
        </div>
        <div className="live-grid">
          {tables.map((table) => (
            <Check
              key={table.id}
              label={table.label}
              disabled={
                !table.active ||
                (!ids.includes(table.id) && current.length >= 25)
              }
              checked={ids.includes(table.id)}
              onChange={(e) => {
                const checked = e.currentTarget.checked;
                setIds((previous) =>
                  checked
                    ? [...previous, table.id]
                    : previous.filter((id) => id !== table.id),
                );
              }}
            />
          ))}
        </div>
        <button disabled={!current.length || task.busy} onClick={prepare}>
          Generate QR cards
        </button>
        <TaskStatus task={task} />
        {cards.some((card) => !card.source) && (
          <p>
            Inactive or revoked QR codes are omitted. Regenerate an individual
            QR to restore it.
          </p>
        )}
        {valid.length > 0 && (
          <>
            <div className="live-actions">
              <button onClick={() => window.print()}>Print QR cards</button>
              <button disabled={task.busy} onClick={download}>
                Download QR sheet
              </button>
            </div>
            <div className="business-print-set">
              {valid.map((card) => (
                <figure key={card.id} className="live-qr-print">
                  {logo && (
                    <img
                      src={logo}
                      alt=""
                      width={40}
                      height={40}
                      referrerPolicy="no-referrer"
                    />
                  )}
                  <figcaption>
                    <strong>{brand}</strong>
                    <span>{card.label}</span>
                  </figcaption>
                  <img
                    className="live-qr"
                    src={card.source}
                    alt={'Table QR for ' + card.label}
                  />
                  <p>Scan to open the menu.</p>
                </figure>
              ))}
            </div>
          </>
        )}
      </Panel>
    </details>
  );
}
