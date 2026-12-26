import { useRef, useState } from 'react';
import qrcode from 'qrcode-generator';
import { api, mediaUrl } from './api.ts';
import type { Output, Scope } from './api.ts';
import { usePolling } from './poll.ts';
import { Check, Panel, TaskStatus, useTask } from './ui.tsx';

type Table = Output<'listTables'>['items'][number];
type Access = { token: string; scope: Scope };
type Point = { x: number; y: number };
const coordinate = (number: number) =>
  Math.max(2, Math.min(98, Math.round(number * 10) / 10));

export function FloorEditor({
  tables,
  token,
  scope,
  cursor,
  reload,
  open,
}: Access & {
  tables: Table[];
  cursor: string | undefined;
  reload: () => void;
  open: (id: string) => void;
}) {
  const task = useTask();
  const map = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: string; x: number; y: number; moved: boolean }>(
    undefined,
  );
  const [preview, setPreview] = useState<{ id: string; point: Point }>();
  const occupancy = usePolling(
    (signal) =>
      api('roomTables', {
        token,
        params: scope,
        query: cursor ? { cursor } : {},
        signal,
      }),
    scope.branchId + ':' + cursor,
    12000,
  );
  function save(id: string, point: Point) {
    void task.run(async () => {
      await api('floorLayout', {
        token,
        params: scope,
        body: { id, ...point },
      });
      reload();
    }, 'Table position saved.');
  }
  if (!tables.length) return null;
  return (
    <section className="live-floor" aria-label="Branch floor plan">
      <h3>Floor plan</h3>
      <p>Drag a table to move it. Arrow keys also adjust its position.</p>
      <div className="live-map business-floor" ref={map}>
        {tables.map((table, index) => {
          const point = (preview?.id === table.id
            ? preview.point
            : table.floor) ?? {
            x: 15 + (index % 5) * 17,
            y: 15 + Math.floor(index / 5) * 15,
          };
          const occupied = occupancy.data?.items.find(
            (item) => item.id === table.id,
          )?.session;
          return (
            <button
              key={table.id}
              type="button"
              className={occupied ? 'occupied' : ''}
              style={{
                left: `clamp(3rem,${point.x}%,calc(100% - 3rem))`,
                top: `clamp(1.5rem,${point.y}%,calc(100% - 1.5rem))`,
              }}
              aria-label={
                table.label +
                ' · ' +
                table.seats +
                ' seats · ' +
                (occupied
                  ? 'Occupied'
                  : table.active
                    ? 'Available'
                    : 'Inactive')
              }
              onClick={() => {
                if (!drag.current?.moved) open(table.id);
              }}
              onPointerDown={(e) => {
                drag.current = {
                  id: table.id,
                  x: e.clientX,
                  y: e.clientY,
                  moved: false,
                };
                e.currentTarget.setPointerCapture(e.pointerId);
              }}
              onPointerMove={(e) => {
                const current = drag.current;
                const rect = map.current?.getBoundingClientRect();
                if (!current || current.id !== table.id || !rect) return;
                if (
                  Math.hypot(e.clientX - current.x, e.clientY - current.y) <
                    5 &&
                  !current.moved
                )
                  return;
                current.moved = true;
                setPreview({
                  id: table.id,
                  point: {
                    x: coordinate(((e.clientX - rect.left) * 100) / rect.width),
                    y: coordinate(((e.clientY - rect.top) * 100) / rect.height),
                  },
                });
              }}
              onPointerUp={(e) => {
                const rect = map.current?.getBoundingClientRect();
                if (drag.current?.moved && rect)
                  save(table.id, {
                    x: coordinate(((e.clientX - rect.left) * 100) / rect.width),
                    y: coordinate(((e.clientY - rect.top) * 100) / rect.height),
                  });
                else drag.current = undefined;
                setPreview(undefined);
              }}
              onPointerCancel={() => {
                drag.current = undefined;
                setPreview(undefined);
              }}
              onKeyDown={(e) => {
                const moves: Record<string, [number, number]> = {
                  ArrowLeft: [-3, 0],
                  ArrowRight: [3, 0],
                  ArrowUp: [0, -3],
                  ArrowDown: [0, 3],
                };
                const movement = moves[e.key];
                if (movement) {
                  e.preventDefault();
                  if (!task.busy)
                    save(table.id, {
                      x: coordinate(point.x + movement[0]),
                      y: coordinate(point.y + movement[1]),
                    });
                } else drag.current = undefined;
              }}
            >
              {table.label}
              <small>
                {table.seats} seats ·{' '}
                {occupied ? 'Occupied' : table.active ? 'Free' : 'Inactive'}
              </small>
            </button>
          );
        })}
      </div>
      <TaskStatus task={task} />
    </section>
  );
}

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
