# Local HTML to PDF

A small desktop app that renders a live HTTP or HTTPS webpage to PDF on your
computer. Pages are loaded in the app's own browser session; they are not sent to
a PDF conversion service.

## Run

1. Install [Node.js](https://nodejs.org/).
2. In this folder, run `npm install`.
3. Run `npm start`.
4. Enter a website address and select **Open website**.
5. If the site requires an account, sign in in the browser window that opens.
6. Return to the app and select **Save current page as PDF**.

The browser session is kept locally between app launches so you can reuse your
sign-in. Some sites may restrict printing or require additional authentication
steps. By default, the PDF uses the page's print layout and keeps text selectable.
Enable **Match the screen exactly** to export a full-page image instead; that
option preserves the on-screen appearance but its text is not selectable.
