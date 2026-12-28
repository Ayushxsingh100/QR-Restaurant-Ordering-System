import { api, ApiError } from './api.ts';
import GuestApp from './GuestApp.tsx';
import { Panel, ReadStatus, useRead, Workspace } from './ui.tsx';

function MenuRequest({ qrToken }: { qrToken: string }) {
  const request = useRead(
    (signal) => api('publicMenu', { body: { qrToken }, signal }),
    'menu',
  );
  if (request.data)
    return (
      <GuestApp
        menu={request.data}
        qrToken={qrToken}
        reload={request.reload}
      />
    );
  const invalid =
    request.error instanceof ApiError && request.error.code === 'NOT_FOUND';
  return (
    <Panel
      title={invalid ? 'Table QR unavailable' : 'Restaurant menu'}
      intro={
        invalid
          ? 'This QR may be invalid, revoked or inactive. Ask the restaurant team for a current code.'
          : undefined
      }
    >
      {!invalid && <ReadStatus {...request} />}
    </Panel>
  );
}
export default function Customer({ qrToken }: { qrToken: string | null }) {
  return (
    <Workspace surface="customer">
      {qrToken && /^[A-Za-z0-9_-]{43}$/.test(qrToken) ? (
        <MenuRequest key={qrToken} qrToken={qrToken} />
      ) : (
        <Panel
          title={qrToken === null ? 'Scan a table QR' : 'Invalid table QR'}
          intro="Use your phone camera to scan the code at your table. Ask the restaurant team for help if you need another code."
        />
      )}
    </Workspace>
  );
}
