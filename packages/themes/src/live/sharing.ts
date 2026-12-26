export function shareWhatsApp(message: string, phone?: string | null) {
  return (
    'https://wa.me/' +
    (phone?.replace(/^\+/, '') ?? '') +
    '?' +
    new URLSearchParams({ text: message })
  );
}
