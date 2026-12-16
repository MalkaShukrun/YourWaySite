// "דילוג לתוכן הראשי": the first stop for the keyboard on every page, straight
// past the header and menus (IS 5568 / WCAG 2.4.1). Hidden until focused
// (.skip-link in app/globals.css). The page's main content carries
// id={MAIN_CONTENT_ID} and tabIndex={-1}, so focus can land on it.
export const MAIN_CONTENT_ID = "main-content";

export function SkipLink() {
  return <a className="skip-link" href={`#${MAIN_CONTENT_ID}`}>דילוג לתוכן הראשי</a>;
}
