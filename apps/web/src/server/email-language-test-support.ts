const RE_HTML_TAG = /<html[^>]*>/;
const RE_BODY_TAG = /<body[^>]*>/;
// the first cell after the body tag is the one the library wraps the content in
const RE_BODY_CELL = /<body[\s\S]*?(<td[^>]*>)/;

export function languageTags(html: string) {
  return {
    body: RE_BODY_TAG.exec(html)?.[0] ?? "",
    cell: RE_BODY_CELL.exec(html)?.[1] ?? "",
    document: RE_HTML_TAG.exec(html)?.[0] ?? "",
  };
}
