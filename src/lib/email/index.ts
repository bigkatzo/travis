export {
  EMAIL_BRAND,
  DEFAULT_TRAVIS_EMAIL_FROM,
  TRAVIS_EMAIL_REPLY_TO,
  TRAVIS_EMAIL_MARK_URL,
  TRAVIS_SITE_URL,
  escapeHtml,
  resolveTravisEmailFrom,
  greetingFor,
  type TravisEmailContent,
} from "./brand";

export {
  renderEmailShell,
  renderCtaButton,
  renderMintPanel,
} from "./shell";

export {
  renderOtpSignInEmail,
  renderMagicLinkEmail,
  renderPasswordResetEmail,
  renderTripInviteEmail,
  renderBookingConfirmationEmail,
  renderTripUpdateEmail,
} from "./templates";
