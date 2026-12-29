export function shareWhatsApp(message: string, phone?: string | null) {
  return (
    'https://wa.me/' +
    (phone?.replace(/^\+/, '') ?? '') +
    '?' +
    new URLSearchParams({ text: message })
  );
}

export function invitationLink(
  token: string,
  role: 'owner' | 'manager' | 'kitchen' | 'waiter',
) {
  const link = new URL('/invite', window.location.origin);
  link.searchParams.set('role', role);
  link.hash = new URLSearchParams({ invite: token }).toString();
  return link.href;
}
