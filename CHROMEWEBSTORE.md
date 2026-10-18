# Chrome Web Store listing — STRONGROOM — Study Lockdown

> Draft prepared 18 October 2026. Do not submit without the owner's approval.

## Store listing

**Extension name:** STRONGROOM — Study Lockdown

**Short description:** Block selected websites, Shorts, and Reels during a Strongroom study seal. Browser activity stays on your PC.

**Detailed description:**

STRONGROOM closes distracting websites while you study with the Strongroom Windows app.

Choose website categories and custom domains in Strongroom. During a sealed session, Chrome blocks matching sites. Optional controls hide YouTube Shorts, Instagram Reels, and YouTube recommendations. A local activity readout helps you understand where browser time went.

Install the extension, open the Strongroom Windows app, enter the six-digit code shown on its Browser screen, and press Connect. Use Test Blocking to check the Chrome guard. The extension reconnects when the Windows app restarts.

Browser history samples, block rules, and the pairing token stay in Chrome's local storage and the local Windows app. The extension does not send these to the community website. A separate, optional cloud profile in the Windows app can upload completed focus totals, without site names.

**Category:** Productivity

**Single purpose:** Enforce the user's Strongroom website restrictions during local study sessions.

**Primary language:** English

## Graphics and assets

| Asset | Status | File |
|---|---|---|
| 128×128 store icon | Ready | `public/icons/128.png` |
| 1280×800 or 640×400 screenshot | Pending live Chrome capture | — |
| Optional promo tile | Pending | — |

## Permissions justification

| Permission | Why it is needed |
|---|---|
| `storage` | Saves pairing, active session rules, settings, and the 30-day local browser usage summary. |
| `declarativeNetRequest` | Blocks selected sites during an active study seal. |
| `alarms` | Updates expired rules, samples use once a minute, and clears the temporary test rule. |
| `tabs` | Reads the active tab domain for local usage totals and moves already-open blocked tabs to the blocked page. |
| `idle` | Excludes idle computer time from browser usage estimates. |
| YouTube and Instagram hosts | Removes distracting feeds and handles in-site navigation for Shorts and Reels. |
| `http://127.0.0.1/*` | Connects only to the Strongroom Windows app on this computer for pairing and live rules. |

## Privacy and data use

The extension processes browser hostnames and activity minutes, settings, a local pairing token, and session status. It stores these in `chrome.storage.local` and sends them only to the Strongroom Windows app on `127.0.0.1:35327`. It does not transmit browsing history or the token to the community site, sell data, or use data for advertising or lending. The user's optional Windows cloud profile sends completed focus totals separately; it does not send app names or visited sites.

**Privacy policy URL:** Pending publication of a public policy page.

**Publisher name:** Strongroom (confirm legal publisher name before submission)

**Contact email:** Pending owner-provided address.

**Homepage:** https://strongroom-community.mr-sharmaji-personal.workers.dev/

**Visibility:** Pending owner decision.

## Version history

| Version | Date | Changes | Status |
|---|---|---|---|
| 0.2.0 | 18 Oct 2026 | Local connection diagnostics, verified pairing, guided setup, test block | Draft |

## Review notes

Chrome on Windows requires user confirmation for extension installation. The bundled fallback is installed through Chrome's Load unpacked flow. The Web Store listing needs a live screenshot, published privacy policy, developer account, contact email, registration fee, and review before the in-app Install Extension button can point to it.
