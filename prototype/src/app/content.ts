import { parseContent } from '@/core';

const files = import.meta.glob<string>('/content/**/*.json', {
  query: '?raw',
  import: 'default',
  eager: true,
});

/** The bundled content files, validated and cross-checked. */
export function loadContent(): ReturnType<typeof parseContent> {
  return parseContent(
    Object.fromEntries(Object.entries(files).map(([path, text]) => [path.replace(/^\//, ''), text])),
  );
}
