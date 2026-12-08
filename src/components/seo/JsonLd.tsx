/**
 * Renders schema.org JSON-LD. `<` is escaped so user text (titles, bios) can't
 * close the script tag. Undefined fields are dropped by JSON.stringify.
 */
export function JsonLd({ data }: { data: Record<string, unknown> | Record<string, unknown>[] }) {
  return (
    <script
      type="application/ld+json"
      // eslint-disable-next-line react/no-danger
      dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }}
    />
  );
}
