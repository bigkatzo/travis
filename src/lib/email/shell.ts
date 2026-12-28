/**
 * Email-client-safe Travis shell: alabaster canvas, white card, green mark header.
 */
import {
  EMAIL_BRAND,
  TRAVIS_EMAIL_MARK_URL,
  TRAVIS_SITE_URL,
  TRAVIS_EMAIL_REPLY_TO,
  escapeHtml,
} from "./brand";

export type EmailShellInput = {
  /** Hidden preview text (preheader). */
  preheader: string;
  /** Inner HTML for the card body (already escaped where needed). */
  bodyHtml: string;
};

const FONT_STACK =
  "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

function preheaderBlock(preheader: string): string {
  const safe = escapeHtml(preheader);
  return `<div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;color:transparent;">${safe}</div>`;
}

/**
 * Wrap body content in the Travis branded table layout.
 * Returns full HTML document string.
 */
export function renderEmailShell(input: EmailShellInput): string {
  const { canvas, card, cardBorder, ink, muted, accent, radiusPx } = EMAIL_BRAND;
  const preheader = preheaderBlock(input.preheader);

  return `<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
<meta http-equiv="Content-Type" content="text/html; charset=UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<meta name="color-scheme" content="light only" />
<meta name="supported-color-schemes" content="light only" />
<title>Travis</title>
<!--[if mso]>
<noscript>
<xml>
<o:OfficeDocumentSettings>
<o:PixelsPerInch>96</o:PixelsPerInch>
</o:OfficeDocumentSettings>
</xml>
</noscript>
<![endif]-->
<style type="text/css">
  body, table, td, a { -webkit-text-size-adjust: 100%; -ms-text-size-adjust: 100%; }
  table, td { mso-table-lspace: 0pt; mso-table-rspace: 0pt; }
  img { -ms-interpolation-mode: bicubic; border: 0; outline: none; text-decoration: none; }
  body { margin: 0 !important; padding: 0 !important; width: 100% !important; background-color: ${canvas}; }
  a { color: ${accent}; }
  @media only screen and (max-width: 620px) {
    .travis-card { width: 100% !important; }
    .travis-pad { padding-left: 20px !important; padding-right: 20px !important; }
  }
</style>
</head>
<body style="margin:0;padding:0;background-color:${canvas};">
${preheader}
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="background-color:${canvas};">
  <tr>
    <td align="center" style="padding:32px 16px;">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="560" class="travis-card" style="width:560px;max-width:560px;background-color:${card};border:1px solid ${cardBorder};border-radius:${radiusPx}px;">
        <tr>
          <td class="travis-pad" style="padding:28px 32px 12px 32px;">
            <table role="presentation" cellpadding="0" cellspacing="0" border="0">
              <tr>
                <td valign="middle" style="padding-right:10px;">
                  <img src="${TRAVIS_EMAIL_MARK_URL}" width="36" height="36" alt="Travis" style="display:block;width:36px;height:36px;border-radius:10px;" />
                </td>
                <td valign="middle" style="font-family:${FONT_STACK};font-size:22px;font-weight:800;letter-spacing:-0.03em;color:${ink};line-height:1;">
                  travis
                </td>
              </tr>
            </table>
          </td>
        </tr>
        <tr>
          <td class="travis-pad" style="padding:8px 32px 28px 32px;font-family:${FONT_STACK};font-size:16px;line-height:1.55;color:${ink};">
            ${input.bodyHtml}
          </td>
        </tr>
        <tr>
          <td class="travis-pad" style="padding:0 32px 28px 32px;">
            <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%">
              <tr>
                <td style="border-top:1px solid ${cardBorder};padding-top:20px;font-family:${FONT_STACK};font-size:13px;line-height:1.5;color:${muted};">
                  <a href="${TRAVIS_SITE_URL}" style="color:${muted};text-decoration:none;font-weight:600;">travis.run</a>
                  &nbsp;&middot;&nbsp;
                  <a href="mailto:${TRAVIS_EMAIL_REPLY_TO}" style="color:${muted};text-decoration:none;">${TRAVIS_EMAIL_REPLY_TO}</a>
                </td>
              </tr>
            </table>
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>
</body>
</html>`;
}

/** Primary pill CTA button (Travis green + Deep Forest text for AA contrast). */
export function renderCtaButton(label: string, href: string): string {
  const { accent, ctaText } = EMAIL_BRAND;
  const safeLabel = escapeHtml(label);
  const safeHref = escapeHtml(href);
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:24px 0 8px 0;">
  <tr>
    <td align="center" bgcolor="${accent}" style="border-radius:999px;background-color:${accent};">
      <!--[if mso]>
      <v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="urn:schemas-microsoft-com:office:word" href="${safeHref}" style="height:48px;v-text-anchor:middle;width:220px;" arcsize="50%" stroke="f" fillcolor="${accent}">
        <w:anchorlock/>
        <center style="color:${ctaText};font-family:${FONT_STACK};font-size:15px;font-weight:700;">${safeLabel}</center>
      </v:roundrect>
      <![endif]-->
      <!--[if !mso]><!-- -->
      <a href="${safeHref}" style="display:inline-block;padding:14px 28px;font-family:${FONT_STACK};font-size:15px;font-weight:700;line-height:1;color:${ctaText};text-decoration:none;border-radius:999px;background-color:${accent};">${safeLabel}</a>
      <!--<![endif]-->
    </td>
  </tr>
</table>`;
}

/** Soft mint highlight panel. */
export function renderMintPanel(innerHtml: string): string {
  const { mint, ink, cardBorder } = EMAIL_BRAND;
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:20px 0;">
  <tr>
    <td style="background-color:${mint};border:1px solid ${cardBorder};border-radius:14px;padding:18px 20px;font-family:${FONT_STACK};color:${ink};">
      ${innerHtml}
    </td>
  </tr>
</table>`;
}

export function paragraph(html: string, muted = false): string {
  const color = muted ? EMAIL_BRAND.muted : EMAIL_BRAND.ink;
  return `<p style="margin:0 0 14px 0;font-family:${FONT_STACK};font-size:16px;line-height:1.55;color:${color};">${html}</p>`;
}

export function heading(html: string): string {
  return `<h1 style="margin:0 0 12px 0;font-family:${FONT_STACK};font-size:22px;font-weight:800;letter-spacing:-0.02em;line-height:1.25;color:${EMAIL_BRAND.ink};">${html}</h1>`;
}

export function mutedNote(html: string): string {
  return `<p style="margin:16px 0 0 0;font-family:${FONT_STACK};font-size:13px;line-height:1.5;color:${EMAIL_BRAND.muted};">${html}</p>`;
}

export function fallbackLink(url: string, label = "Or paste this link into your browser:"): string {
  const safeUrl = escapeHtml(url);
  return `${mutedNote(escapeHtml(label))}<p style="margin:6px 0 0 0;font-family:${FONT_STACK};font-size:13px;line-height:1.45;word-break:break-all;"><a href="${safeUrl}" style="color:${EMAIL_BRAND.accent};text-decoration:underline;">${safeUrl}</a></p>`;
}
