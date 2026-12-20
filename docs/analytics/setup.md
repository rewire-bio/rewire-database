# Benchmark site analytics

The benchmark site uses the existing Rewire GA4 measurement ID, `G-P0CLMZMKF8`, also present on the main blog. In Analytics, use the **Hostname** dimension to distinguish `benchmarks.rewirebio.io` from the blog. This change does not create a property or change its retention, sharing or administrator settings.

## Deployment

Set the non-secret GitHub repository variable `NEXT_PUBLIC_GA_ID` to that measurement ID. The Firebase workflow validates it before building, includes it in the Next.js client bundle, and checks the exported bundle. Changing it requires a rebuild. Local development, Firebase preview hostnames and builds without a measurement ID do not collect analytics. Production tracking is restricted to `https://benchmarks.rewirebio.io`.

It measures page views, engagement time, scrolls, outbound clicks, file downloads and site search through GA's enhanced measurement, plus the `ui_click` and `ui_change` events below. It does not record text typed into fields or contribution forms.

## Always-on analytics and private workflows

- Google's tag runs directly on the benchmark pages (18 December 2026, Tim: "lots of info on what is working on the benchmarks pages"). It used to run in a hidden frame on `rewire-it.web.app`, a Firebase Hosting copy that CI never redeployed, so the frame there was stale. Running it on the page also gives GA's own scroll, outbound-click, file-download, site-search and engagement-time measurement, which the frame could not see.
- Bot screening: GA loads only after the page has been visible for 0.5 s in one stretch, so bots that load a page and leave are never counted. It sends one `human_visit` event (a GA key event) on the first mouse move, click, scroll or key press, and never without one. Crawlers that run a real browser wait out the 0.5 s but do not move; the 2 s fallback added on 18 December 2026 let them send it (418 of 494 users on 19 December), so it was dropped on 20 December. The blog and landing page do the same.
- Interaction events: `ui_click` (buttons, tabs, disclosures and links within the site, with `ui_label`, `ui_type`, `ui_section` and `link_path`) and `ui_change` (selects, checkboxes and radio buttons, with `ui_label`, `ui_value`, `ui_type` and `ui_section`). Text typed into fields is never sent. Register these parameters as event-scoped custom dimensions in GA to report on them.
- Analytics is always on, with no notice and no opt-out control (Tim's decision, 16 December 2026). Before December 2026 the site was strict opt-in and most visits were never counted.
- Legal position, recorded so it is not lost: the PECR statistical-purposes exception added by the Data (Use and Access) Act 2025 (in force since 5 February 2026) requires clear information and a simple, free opt-out. Without them that exception does not apply, so these cookies need consent under PECR. EU visitors are covered by their own ePrivacy rules. Adding the notice back is the change in rewire-database PR #293's first commit.
- Do Not Track and Global Privacy Control still prevent loading, and so does a **No thanks** saved under the old opt-in banner until it expires (180 days). Google signals and ad personalisation are disabled.
- Every page is measured, with its full URL (search terms and filters included), except contribution, sign-in callback, API, MCP and download routes (`isPublicAnalyticsPath`). GA never loads on those, and if a visitor moves to one after it has loaded, collection is paused there. Links into `/contribute/` perform document navigation. Contribution responses retain `no-store`, `no-referrer` and `noindex` headers.

## Verification and limits

Automated tests cover the private-route list, browser privacy signals, production-origin gating, the visibility delay, tag loading, interaction events and pausing on private routes. Export checks verify the contribution page's lack of tracking markup.

Before reporting real traffic as verified, complete a browser and GA property check:

1. Open a clean browser session on the live benchmark site and confirm analytics loads with no notice after 0.5 s. With Global Privacy Control on, confirm no requests to Google Analytics or Tag Manager.
2. Confirm a `page_view` and a `human_visit` for the first page, a `page_view` for a different model or benchmark page, and `ui_click` or `ui_change` events when using filters and tabs.
3. Enter `/contribute/`, including an email-link callback, and confirm no Google Analytics requests.
4. In the existing GA property, check Realtime or DebugView for the public visit and hostname. Do not send fabricated Measurement Protocol hits to stand in for this check.
6. Stay on a public page for at least 30 seconds in the foreground, then close the tab. Confirm a `user_engagement` event with `engagement_time_msec` in DebugView, and that a day later the hostname's average engagement time is no longer 0s. If DebugView shows the event but reports still show 0s, rename the event (for example `page_engagement`): GA adds up `engagement_time_msec` on any event, and `user_engagement` sent from the data layer may be handled differently from the tag's own.

### Engagement check, 2 November 2026

Run in headless Chromium 156 (Playwright) against the live site with consent stored, GA requests intercepted and answered locally:

- Live site, 25 s on `/evidence/` then 15 s on `/audits/`: `page_view` and `scroll` for each page; no hit carried `_et` and no `user_engagement` was sent.
- Same tag and ID on a test page, top level against a hidden frame, 20 s dwell then a probe event: top level `_et=20035`; in the frame, no `_et` and `document.hasFocus()` false, plus a `scroll` at 5 s.
- Live site with the patched `frame.js` and a parent reporting foreground state: after 24 s on `/evidence/` and an in-app navigation, `user_engagement` with `_et=24277` for `/evidence/`, then the next `page_view` marked `seg=1` (engaged session).

The harness could not observe hits sent while a page unloads, for the original top-level tag as well, so the tab-close and leave-the-site path still needs the real browser check in step 6 below.

At implementation time the Mac was locked, so browser network verification and GA Realtime were not available. Unit and export checks are not evidence of events appearing in the property's reports. Record the real browser/GA check when access is available.

## Rollback

Revert the analytics PR and redeploy the last working site. Keep the repository variable until the revert removes the configuration guard; merely deleting it will deliberately fail a build. Existing contributions, scientific releases and the API are unaffected by analytics changes.

## Sources

- [Google: manually measure page views](https://developers.google.com/analytics/devguides/collection/ga4/views)
- [Google: enhanced measurement and history events](https://support.google.com/analytics/answer/9216061?hl=en)
- [Google: basic and advanced consent mode](https://developers.google.com/tag-platform/security/concepts/consent-mode)
- [Google: single-page application measurement and validation](https://developers.google.com/analytics/devguides/collection/ga4/single-page-applications)
